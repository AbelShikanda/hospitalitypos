import {
  bookingPaymentSchema,
  cancelBookingSchema,
  checkInBookingSchema,
  createBookingSchema,
  createRoomSchema,
  createRoomTypeSchema,
  updateBookingSchema,
  updateRoomSchema,
  updateRoomTypeSchema,
} from "@hpos/contracts";
import type { Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";
import { notifyRoles } from "./notifications.js";
import { getVenueSettings } from "./settings.js";

const BOOKING_ROLES = ["owner", "manager", "cashier"] as const;
const ROOM_VIEW_ROLES = [
  "owner",
  "manager",
  "cashier",
  "housekeeping",
] as const;
const ACTIVE_BOOKING_STATUSES = ["booked", "checked_in"];

function nightsBetween(checkIn: string, checkOut: string): number {
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  return Math.max(1, Math.round((end - start) / 86_400_000));
}

async function bookingTotals(
  db: Db,
  tenantId: string,
  booking: { id: string; rate_minor: number; check_in_date: string; check_out_date: string; deposit_minor: number },
) {
  const [charges, payments] = await Promise.all([
    db
      .selectFrom("orders")
      .select(["id", "number", "total_minor", "status", "created_at"])
      .where("tenant_id", "=", tenantId)
      .where("booking_id", "=", booking.id)
      .where("status", "!=", "voided")
      .orderBy("created_at")
      .execute(),
    db
      .selectFrom("booking_payments")
      .leftJoin("users", "users.id", "booking_payments.created_by")
      .select([
        "booking_payments.id",
        "booking_payments.kind",
        "booking_payments.method",
        "booking_payments.amount_minor",
        "booking_payments.reference",
        "booking_payments.proof",
        "booking_payments.notes",
        "booking_payments.created_at",
        "users.name as created_by_name",
      ])
      .where("booking_payments.tenant_id", "=", tenantId)
      .where("booking_payments.booking_id", "=", booking.id)
      .orderBy("booking_payments.created_at")
      .execute(),
  ]);

  const nights = nightsBetween(booking.check_in_date, booking.check_out_date);
  const roomTotalMinor = nights * booking.rate_minor;
  const chargesMinor = charges.reduce(
    (sum, charge) => sum + charge.total_minor,
    0,
  );
  const paymentsMinor = payments.reduce(
    (sum, payment) =>
      payment.kind === "penalty" ? sum : sum + payment.amount_minor,
    0,
  );
  const paidMinor = paymentsMinor;
  const totalMinor = roomTotalMinor + chargesMinor;

  return {
    nights,
    room_total_minor: roomTotalMinor,
    charges_minor: chargesMinor,
    total_minor: totalMinor,
    paid_minor: paidMinor,
    balance_minor: totalMinor - paidMinor,
    charges,
    payments,
  };
}

export async function hasRoomConflict(
  db: Db,
  tenantId: string,
  roomId: string,
  checkIn: string,
  checkOut: string,
  excludeBookingId?: string,
): Promise<boolean> {
  let query = db
    .selectFrom("bookings")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .where("room_id", "=", roomId)
    .where("status", "in", ACTIVE_BOOKING_STATUSES)
    .where("check_in_date", "<", checkOut)
    .where("check_out_date", ">", checkIn);
  if (excludeBookingId) {
    query = query.where("id", "!=", excludeBookingId);
  }
  return Boolean(await query.executeTakeFirst());
}

export async function findAvailableRooms(
  db: Db,
  tenantId: string,
  venueId: string,
  checkIn: string,
  checkOut: string,
  roomTypeId?: string,
) {
  let query = db
    .selectFrom("rooms")
    .innerJoin("room_types", "room_types.id", "rooms.room_type_id")
    .select([
      "rooms.id",
      "rooms.room_type_id",
      "rooms.number",
      "rooms.floor",
      "rooms.status",
      "room_types.name as room_type_name",
      "room_types.base_rate_minor",
      "room_types.capacity",
      "room_types.beds",
    ])
    .where("rooms.tenant_id", "=", tenantId)
    .where("rooms.venue_id", "=", venueId)
    .where("rooms.status", "=", "available")
    .orderBy("rooms.number");
  if (roomTypeId) query = query.where("rooms.room_type_id", "=", roomTypeId);
  const rooms = await query.execute();
  const available = [];
  for (const room of rooms) {
    if (
      !(await hasRoomConflict(
        db,
        tenantId,
        room.id,
        checkIn,
        checkOut,
      ))
    ) {
      available.push(room);
    }
  }
  return available;
}

export async function loadBooking(db: Db, tenantId: string, bookingId: string) {
  const row = await db
    .selectFrom("bookings")
    .innerJoin("rooms", "rooms.id", "bookings.room_id")
    .innerJoin("room_types", "room_types.id", "rooms.room_type_id")
    .selectAll("bookings")
    .select([
      "rooms.number as room_number",
      "rooms.status as room_status",
      "room_types.name as room_type_name",
    ])
    .where("bookings.id", "=", bookingId)
    .where("bookings.tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!row) return null;
  const totals = await bookingTotals(db, tenantId, row);
  return {
    ...row,
    ...totals,
    check_in_date: row.check_in_date.slice(0, 10),
    check_out_date: row.check_out_date.slice(0, 10),
  };
}

export function registerRoomRoutes(app: Hono<AppEnv>, db: Db) {
  app.get("/api/room-types", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venue = await resolveVenue(
      db,
      auth.tenantId,
      context.req.query("venue_id"),
    );
    if (!venue) return context.json({ error: "venue_not_found" }, 404);
    const rows = await db
      .selectFrom("room_types")
      .selectAll()
      .where("tenant_id", "=", auth.tenantId)
      .where("venue_id", "=", venue.id)
      .orderBy("name")
      .execute();
    return context.json(
      rows.map((row) => ({
        ...row,
        has_kitchen: row.has_kitchen === 1,
        has_bathroom: row.has_bathroom === 1,
        has_wifi: row.has_wifi === 1,
        has_tv: row.has_tv === 1,
      })),
    );
  });

  app.post(
    "/api/room-types",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = createRoomTypeSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        parsed.data.venue_id,
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: venue.id,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        base_rate_minor: parsed.data.base_rate_minor,
        capacity: parsed.data.capacity,
        beds: parsed.data.beds,
        has_kitchen: parsed.data.has_kitchen ? 1 : 0,
        has_bathroom: parsed.data.has_bathroom ? 1 : 0,
        has_wifi: parsed.data.has_wifi ? 1 : 0,
        has_tv: parsed.data.has_tv ? 1 : 0,
        created_at: new Date().toISOString(),
      };
      await db.insertInto("room_types").values(row).execute();
      return context.json(row, 201);
    },
  );

  app.patch(
    "/api/room-types/:id",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = updateRoomTypeSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const type = await db
        .selectFrom("room_types")
        .select("id")
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!type) return context.json({ error: "room_type_not_found" }, 404);
      await db
        .updateTable("room_types")
        .set({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined
            ? { description: parsed.data.description }
            : {}),
          ...(parsed.data.base_rate_minor !== undefined
            ? { base_rate_minor: parsed.data.base_rate_minor }
            : {}),
          ...(parsed.data.capacity !== undefined
            ? { capacity: parsed.data.capacity }
            : {}),
          ...(parsed.data.beds !== undefined ? { beds: parsed.data.beds } : {}),
          ...(parsed.data.has_kitchen !== undefined
            ? { has_kitchen: parsed.data.has_kitchen ? 1 : 0 }
            : {}),
          ...(parsed.data.has_bathroom !== undefined
            ? { has_bathroom: parsed.data.has_bathroom ? 1 : 0 }
            : {}),
          ...(parsed.data.has_wifi !== undefined
            ? { has_wifi: parsed.data.has_wifi ? 1 : 0 }
            : {}),
          ...(parsed.data.has_tv !== undefined
            ? { has_tv: parsed.data.has_tv ? 1 : 0 }
            : {}),
        })
        .where("id", "=", type.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      return context.json({ updated: true });
    },
  );

  app.delete(
    "/api/room-types/:id",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const type = await db
        .selectFrom("room_types")
        .select("id")
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!type) return context.json({ error: "room_type_not_found" }, 404);
      const room = await db
        .selectFrom("rooms")
        .select("id")
        .where("tenant_id", "=", auth.tenantId)
        .where("room_type_id", "=", type.id)
        .executeTakeFirst();
      if (room) return context.json({ error: "room_type_in_use" }, 409);
      await db
        .deleteFrom("room_types")
        .where("id", "=", type.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      return context.json({ deleted: true });
    },
  );

  app.get(
    "/api/rooms",
    requireAuth(db),
    requireRole(...ROOM_VIEW_ROLES),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const rows = await db
        .selectFrom("rooms")
        .innerJoin("room_types", "room_types.id", "rooms.room_type_id")
        .selectAll("rooms")
        .select([
          "room_types.name as room_type_name",
          "room_types.description",
          "room_types.base_rate_minor",
          "room_types.capacity",
          "room_types.beds",
          "room_types.has_kitchen",
          "room_types.has_bathroom",
          "room_types.has_wifi",
          "room_types.has_tv",
        ])
        .where("rooms.tenant_id", "=", auth.tenantId)
        .where("rooms.venue_id", "=", venue.id)
        .orderBy("rooms.number")
        .execute();
      return context.json(
        rows.map((row) => ({
          ...row,
          has_kitchen: row.has_kitchen === 1,
          has_bathroom: row.has_bathroom === 1,
          has_wifi: row.has_wifi === 1,
          has_tv: row.has_tv === 1,
        })),
      );
    },
  );

  app.get(
    "/api/rooms/availability",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const checkIn = context.req.query("check_in_date") ?? "";
      const checkOut = context.req.query("check_out_date") ?? "";
      if (!checkIn || !checkOut || checkOut <= checkIn) {
        return context.json({ error: "invalid_dates" }, 400);
      }
      return context.json(
        await findAvailableRooms(
          db,
          auth.tenantId,
          venue.id,
          checkIn,
          checkOut,
          context.req.query("room_type_id") ?? undefined,
        ),
      );
    },
  );

  app.post(
    "/api/rooms",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = createRoomSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        parsed.data.venue_id,
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const type = await db
        .selectFrom("room_types")
        .select("id")
        .where("id", "=", parsed.data.room_type_id)
        .where("tenant_id", "=", auth.tenantId)
        .where("venue_id", "=", venue.id)
        .executeTakeFirst();
      if (!type) return context.json({ error: "room_type_not_found" }, 404);
      const existing = await db
        .selectFrom("rooms")
        .select("id")
        .where("tenant_id", "=", auth.tenantId)
        .where("venue_id", "=", venue.id)
        .where("number", "=", parsed.data.number)
        .executeTakeFirst();
      if (existing) return context.json({ error: "room_number_taken" }, 409);
      const now = new Date().toISOString();
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: venue.id,
        room_type_id: type.id,
        number: parsed.data.number,
        floor: parsed.data.floor ?? null,
        status: "available",
        notes: parsed.data.notes ?? null,
        created_at: now,
        updated_at: now,
      };
      await db.insertInto("rooms").values(row).execute();
      return context.json(row, 201);
    },
  );

  app.patch(
    "/api/rooms/:id",
    requireAuth(db),
    requireRole("owner", "manager", "housekeeping"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = updateRoomSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      if (
        auth.role === "housekeeping" &&
        parsed.data.status &&
        !["available", "cleaning", "maintenance"].includes(parsed.data.status)
      ) {
        return context.json({ error: "forbidden" }, 403);
      }
      const room = await db
        .selectFrom("rooms")
        .select(["id", "number", "status", "venue_id"])
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!room) return context.json({ error: "room_not_found" }, 404);
      const nextStatus = parsed.data.status;
      if (nextStatus && nextStatus !== room.status) {
        if (nextStatus === "occupied") {
          return context.json({ error: "invalid_room_transition" }, 409);
        }
        const allowed: Record<string, string[]> = {
          available: ["cleaning", "maintenance"],
          cleaning: ["available", "maintenance"],
          maintenance: ["available"],
          occupied: [],
        };
        if (!(allowed[room.status] ?? []).includes(nextStatus)) {
          return context.json({ error: "invalid_room_transition" }, 409);
        }
        if (nextStatus === "available") {
          const active = await db
            .selectFrom("bookings")
            .select("id")
            .where("tenant_id", "=", auth.tenantId)
            .where("room_id", "=", room.id)
            .where("status", "=", "checked_in")
            .executeTakeFirst();
          if (active) return context.json({ error: "room_occupied" }, 409);
        }
      }
      if (parsed.data.room_type_id) {
        const type = await db
          .selectFrom("room_types")
          .select("id")
          .where("id", "=", parsed.data.room_type_id)
          .where("tenant_id", "=", auth.tenantId)
          .executeTakeFirst();
        if (!type) return context.json({ error: "room_type_not_found" }, 404);
      }
      await db
        .updateTable("rooms")
        .set({
          ...(parsed.data.room_type_id !== undefined
            ? { room_type_id: parsed.data.room_type_id }
            : {}),
          ...(parsed.data.number !== undefined
            ? { number: parsed.data.number }
            : {}),
          ...(parsed.data.floor !== undefined
            ? { floor: parsed.data.floor }
            : {}),
          ...(parsed.data.status !== undefined
            ? { status: parsed.data.status }
            : {}),
          ...(parsed.data.notes !== undefined
            ? { notes: parsed.data.notes }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .where("id", "=", room.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();

      if (nextStatus && nextStatus !== room.status) {
        const label =
          nextStatus === "cleaning"
            ? "needs cleaning"
            : nextStatus === "maintenance"
              ? "is under maintenance"
              : "is available";
        await notifyRoles(db, {
          tenantId: auth.tenantId,
          venueId: room.venue_id,
          roles:
            nextStatus === "maintenance"
              ? ["owner", "manager", "housekeeping"]
              : ["owner", "manager", "cashier", "housekeeping"],
          type:
            nextStatus === "cleaning"
              ? "room_cleaning_required"
              : nextStatus === "maintenance"
                ? "room_maintenance"
                : "room_ready",
          title: `Room ${room.number} ${label}`,
          body:
            nextStatus === "available" && room.status === "cleaning"
              ? `Room ${room.number} cleaning is complete and the room is ready.`
              : nextStatus === "available" && room.status === "maintenance"
                ? `Room ${room.number} maintenance is complete and the room is ready.`
                : `Room ${room.number} status changed from ${room.status} to ${nextStatus}.`,
          entityType: "room",
          entityId: room.id,
          view: "Rooms",
        });
      }
      return context.json({ updated: true, status: nextStatus ?? room.status });
    },
  );

  app.delete(
    "/api/rooms/:id",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const room = await db
        .selectFrom("rooms")
        .select("id")
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!room) return context.json({ error: "room_not_found" }, 404);
      const booking = await db
        .selectFrom("bookings")
        .select("id")
        .where("tenant_id", "=", auth.tenantId)
        .where("room_id", "=", room.id)
        .executeTakeFirst();
      if (booking) return context.json({ error: "room_has_bookings" }, 409);
      await db
        .deleteFrom("rooms")
        .where("id", "=", room.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      return context.json({ deleted: true });
    },
  );

  app.get(
    "/api/bookings",
    requireAuth(db),
    requireRole(...ROOM_VIEW_ROLES),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const rows = await db
        .selectFrom("bookings")
        .innerJoin("rooms", "rooms.id", "bookings.room_id")
        .innerJoin("room_types", "room_types.id", "rooms.room_type_id")
        .selectAll("bookings")
        .select([
          "rooms.number as room_number",
          "rooms.status as room_status",
          "room_types.name as room_type_name",
        ])
        .where("bookings.tenant_id", "=", auth.tenantId)
        .where("bookings.venue_id", "=", venue.id)
        .orderBy("bookings.check_in_date", "desc")
        .execute();
      const bookings = await Promise.all(
        rows.map(async (row) => ({
          ...row,
          ...(await bookingTotals(db, auth.tenantId, row)),
        })),
      );
      return context.json(bookings);
    },
  );

  app.get(
    "/api/bookings/outstanding-summary",
    requireAuth(db),
    requireRole("owner", "manager"),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const rows = await db
        .selectFrom("bookings")
        .innerJoin("rooms", "rooms.id", "bookings.room_id")
        .selectAll("bookings")
        .select(["rooms.number as room_number"])
        .where("bookings.tenant_id", "=", auth.tenantId)
        .where("bookings.venue_id", "=", venue.id)
        .where("bookings.status", "in", ACTIVE_BOOKING_STATUSES)
        .orderBy("bookings.check_in_date")
        .execute();
      const outstanding = [];
      for (const row of rows) {
        const totals = await bookingTotals(db, auth.tenantId, row);
        if (totals.balance_minor <= 0) continue;
        outstanding.push({
          booking_id: row.id,
          guest_name: row.guest_name,
          room_number: row.room_number,
          status: row.status,
          balance_minor: totals.balance_minor,
          paid_minor: totals.paid_minor,
          total_minor: totals.total_minor,
        });
      }
      return context.json({
        count: outstanding.length,
        total_minor: outstanding.reduce(
          (sum, row) => sum + row.balance_minor,
          0,
        ),
        bookings: outstanding,
      });
    },
  );

  app.post(
    "/api/bookings",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = createBookingSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        parsed.data.venue_id,
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      if (parsed.data.check_out_date <= parsed.data.check_in_date) {
        return context.json({ error: "invalid_dates" }, 400);
      }
      const room = await db
        .selectFrom("rooms")
        .select(["id", "status"])
        .where("id", "=", parsed.data.room_id)
        .where("tenant_id", "=", auth.tenantId)
        .where("venue_id", "=", venue.id)
        .executeTakeFirst();
      if (!room) return context.json({ error: "room_not_found" }, 404);
      if (room.status !== "available") {
        return context.json({ error: "room_unavailable" }, 409);
      }
      if (
        await hasRoomConflict(
          db,
          auth.tenantId,
          room.id,
          parsed.data.check_in_date,
          parsed.data.check_out_date,
        )
      ) {
        return context.json({ error: "room_booked" }, 409);
      }
      const settings = await getVenueSettings(db, auth.tenantId, venue.id);
      if (parsed.data.deposit_minor < settings.booking_min_deposit_minor) {
        return context.json(
          {
            error: "deposit_required",
            minimum_deposit_minor: settings.booking_min_deposit_minor,
          },
          409,
        );
      }
      const now = new Date().toISOString();
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: venue.id,
        room_id: room.id,
        guest_name: parsed.data.guest_name,
        guest_phone: parsed.data.guest_phone ?? null,
        guest_email: parsed.data.guest_email ?? null,
        adults: parsed.data.adults,
        children: parsed.data.children,
        check_in_date: parsed.data.check_in_date,
        check_out_date: parsed.data.check_out_date,
        status: "booked",
        rate_minor: parsed.data.rate_minor,
        deposit_minor: parsed.data.deposit_minor,
        deposit_method:
          parsed.data.deposit_minor > 0
            ? (parsed.data.deposit_method ?? "cash")
            : null,
        deposit_reference: parsed.data.deposit_reference?.trim() || null,
        cancellation_penalty_minor: 0,
        cancellation_reason: null,
        check_in_exception: null,
        check_out_exception: null,
        notes: parsed.data.notes ?? null,
        source: parsed.data.source,
        created_by: auth.userId,
        checked_in_at: null,
        checked_out_at: null,
        created_at: now,
        updated_at: now,
      };
      await db.transaction().execute(async (trx) => {
        await trx.insertInto("bookings").values(row).execute();
        if (row.deposit_minor > 0) {
          await trx
            .insertInto("booking_payments")
            .values({
              id: newId(),
              tenant_id: auth.tenantId,
              venue_id: venue.id,
              booking_id: row.id,
              kind: "deposit",
              method: row.deposit_method ?? "cash",
              amount_minor: row.deposit_minor,
              reference: row.deposit_reference,
              proof: row.deposit_reference,
              notes: "Booking deposit",
              idempotency_key: null,
              created_by: auth.userId,
              created_at: now,
            })
            .execute();
        }
      });
      return context.json(await loadBooking(db, auth.tenantId, row.id), 201);
    },
  );

  app.patch(
    "/api/bookings/:id",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = updateBookingSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const booking = await db
        .selectFrom("bookings")
        .selectAll()
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!booking) return context.json({ error: "booking_not_found" }, 404);
      if (booking.status !== "booked") {
        return context.json({ error: "booking_not_editable" }, 409);
      }
      const checkIn = parsed.data.check_in_date ?? booking.check_in_date;
      const checkOut = parsed.data.check_out_date ?? booking.check_out_date;
      if (checkOut <= checkIn) {
        return context.json({ error: "invalid_dates" }, 400);
      }
      if (
        await hasRoomConflict(
          db,
          auth.tenantId,
          booking.room_id,
          checkIn,
          checkOut,
          booking.id,
        )
      ) {
        return context.json({ error: "room_booked" }, 409);
      }
      const venueSettings = await getVenueSettings(
        db,
        auth.tenantId,
        booking.venue_id,
      );
      if (
        parsed.data.deposit_minor !== undefined &&
        parsed.data.deposit_minor < venueSettings.booking_min_deposit_minor
      ) {
        return context.json(
          {
            error: "deposit_required",
            minimum_deposit_minor: venueSettings.booking_min_deposit_minor,
          },
          409,
        );
      }
      const depositDelta =
        parsed.data.deposit_minor === undefined
          ? 0
          : parsed.data.deposit_minor - booking.deposit_minor;
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            ...(parsed.data.guest_name !== undefined
              ? { guest_name: parsed.data.guest_name }
              : {}),
            ...(parsed.data.guest_phone !== undefined
              ? { guest_phone: parsed.data.guest_phone }
              : {}),
            ...(parsed.data.guest_email !== undefined
              ? { guest_email: parsed.data.guest_email }
              : {}),
            ...(parsed.data.adults !== undefined
              ? { adults: parsed.data.adults }
              : {}),
            ...(parsed.data.children !== undefined
              ? { children: parsed.data.children }
              : {}),
            ...(parsed.data.source !== undefined
              ? { source: parsed.data.source }
              : {}),
            ...(parsed.data.check_in_date !== undefined
              ? { check_in_date: parsed.data.check_in_date }
              : {}),
            ...(parsed.data.check_out_date !== undefined
              ? { check_out_date: parsed.data.check_out_date }
              : {}),
            ...(parsed.data.rate_minor !== undefined
              ? { rate_minor: parsed.data.rate_minor }
              : {}),
            ...(parsed.data.deposit_minor !== undefined
              ? {
                  deposit_minor: parsed.data.deposit_minor,
                  deposit_method:
                    parsed.data.deposit_method ??
                    booking.deposit_method ??
                    "cash",
                  deposit_reference:
                    parsed.data.deposit_reference === undefined
                      ? booking.deposit_reference
                      : parsed.data.deposit_reference?.trim() || null,
                }
              : {}),
            ...(parsed.data.notes !== undefined
              ? { notes: parsed.data.notes }
              : {}),
            updated_at: now,
          })
          .where("id", "=", booking.id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
        if (depositDelta !== 0) {
          await trx
            .insertInto("booking_payments")
            .values({
              id: newId(),
              tenant_id: auth.tenantId,
              venue_id: booking.venue_id,
              booking_id: booking.id,
              kind: depositDelta > 0 ? "deposit" : "deposit_adjustment",
              method:
                parsed.data.deposit_method ?? booking.deposit_method ?? "cash",
              amount_minor: Math.abs(depositDelta),
              reference:
                parsed.data.deposit_reference === undefined
                  ? booking.deposit_reference
                  : parsed.data.deposit_reference?.trim() || null,
              proof: null,
              notes: "Booking deposit adjusted",
              idempotency_key: null,
              created_by: auth.userId,
              created_at: now,
            })
            .execute();
        }
      });
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/check-in",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = checkInBookingSchema.safeParse(body ?? {});
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const booking = await db
        .selectFrom("bookings")
        .selectAll()
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!booking) return context.json({ error: "booking_not_found" }, 404);
      if (booking.status !== "booked") {
        return context.json({ error: "booking_not_open" }, 409);
      }
      const room = await db
        .selectFrom("rooms")
        .select(["number", "status"])
        .where("id", "=", booking.room_id)
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!room) return context.json({ error: "room_not_found" }, 404);
      if (room.status === "maintenance" || room.status === "cleaning") {
        return context.json({ error: "room_unavailable" }, 409);
      }
      if (room.status === "occupied") {
        return context.json({ error: "room_occupied" }, 409);
      }
      const settings = await getVenueSettings(
        db,
        auth.tenantId,
        booking.venue_id,
      );
      const totals = await bookingTotals(db, auth.tenantId, booking);
      const requiredMinimum = Math.ceil(
        (totals.room_total_minor * settings.check_in_minimum_percent) / 100,
      );
      let exceptionNotes: string | null = null;
      if (totals.paid_minor < requiredMinimum) {
        if (
          !parsed.data.exception_notes ||
          !["owner", "manager"].includes(auth.role)
        ) {
          return context.json(
            {
              error: "check_in_payment_required",
              required_minimum_minor: requiredMinimum,
              paid_minor: totals.paid_minor,
              shortfall_minor: requiredMinimum - totals.paid_minor,
            },
            409,
          );
        }
        exceptionNotes = parsed.data.exception_notes.trim();
      }
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            status: "checked_in",
            checked_in_at: now,
            check_in_exception: exceptionNotes,
            updated_at: now,
          })
          .where("id", "=", booking.id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
        await trx
          .updateTable("rooms")
          .set({ status: "occupied", updated_at: now })
          .where("id", "=", booking.room_id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
      });
      await notifyRoles(db, {
        tenantId: auth.tenantId,
        venueId: booking.venue_id,
        roles: ["owner", "manager", "cashier", "housekeeping"],
        type: "guest_checked_in",
        title: `Guest checked in to Room ${room.number}`,
        body: `${booking.guest_name} checked in to Room ${room.number}.`,
        entityType: "booking",
        entityId: booking.id,
        view: "Rooms",
      });
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/check-out",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = checkInBookingSchema.safeParse(body ?? {});
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const booking = await db
        .selectFrom("bookings")
        .selectAll()
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!booking) return context.json({ error: "booking_not_found" }, 404);
      if (booking.status !== "checked_in") {
        return context.json({ error: "booking_not_checked_in" }, 409);
      }
      const totals = await bookingTotals(db, auth.tenantId, booking);
      let exceptionNotes: string | null = null;
      if (totals.balance_minor > 0) {
        if (
          !parsed.data.exception_notes ||
          !["owner", "manager"].includes(auth.role)
        ) {
          return context.json(
            {
              error: "balance_outstanding",
              balance_minor: totals.balance_minor,
            },
            409,
          );
        }
        exceptionNotes = parsed.data.exception_notes.trim();
      }
      const room = await db
        .selectFrom("rooms")
        .select("number")
        .where("id", "=", booking.room_id)
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            status: "checked_out",
            checked_out_at: now,
            check_out_exception: exceptionNotes,
            updated_at: now,
          })
          .where("id", "=", booking.id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
        await trx
          .updateTable("rooms")
          .set({ status: "cleaning", updated_at: now })
          .where("id", "=", booking.room_id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
      });
      await notifyRoles(db, {
        tenantId: auth.tenantId,
        venueId: booking.venue_id,
        roles: ["owner", "manager", "cashier", "housekeeping"],
        type: "guest_checked_out",
        title: `Room ${room?.number ?? ""} needs cleaning`,
        body: `${booking.guest_name} checked out. Room ${room?.number ?? ""} is now waiting for housekeeping.`,
        entityType: "booking",
        entityId: booking.id,
        view: "Rooms",
      });
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/cancel",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = cancelBookingSchema.safeParse(body ?? {});
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const booking = await db
        .selectFrom("bookings")
        .selectAll()
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!booking) return context.json({ error: "booking_not_found" }, 404);
      if (booking.status !== "booked") {
        return context.json({ error: "booking_not_cancellable" }, 409);
      }
      const settings = await getVenueSettings(
        db,
        auth.tenantId,
        booking.venue_id,
      );
      const totals = await bookingTotals(db, auth.tenantId, booking);
      const penalty = Math.min(
        totals.paid_minor,
        Math.round(
          (settings.booking_min_deposit_minor *
            settings.booking_cancellation_percent) /
            100,
        ),
      );
      const now = new Date().toISOString();
      const reason = parsed.data.reason?.trim() || "Booking cancelled.";
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            status: "cancelled",
            cancellation_penalty_minor: penalty,
            cancellation_reason: reason,
            updated_at: now,
          })
          .where("id", "=", booking.id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
        if (penalty > 0) {
          await trx
            .insertInto("booking_payments")
            .values({
              id: newId(),
              tenant_id: auth.tenantId,
              venue_id: booking.venue_id,
              booking_id: booking.id,
              kind: "penalty",
              method: booking.deposit_method ?? "cash",
              amount_minor: penalty,
              reference: booking.deposit_reference,
              proof: null,
              notes: reason,
              idempotency_key: null,
              created_by: auth.userId,
              created_at: now,
            })
            .execute();
        }
      });
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/payments",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = bookingPaymentSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const booking = await db
        .selectFrom("bookings")
        .selectAll()
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!booking) return context.json({ error: "booking_not_found" }, 404);
      if (!["booked", "checked_in"].includes(booking.status)) {
        return context.json({ error: "booking_closed" }, 409);
      }
      if (parsed.data.idempotency_key) {
        const existing = await db
          .selectFrom("booking_payments")
          .select("booking_id")
          .where("tenant_id", "=", auth.tenantId)
          .where("idempotency_key", "=", parsed.data.idempotency_key)
          .executeTakeFirst();
        if (existing) {
          if (existing.booking_id !== booking.id) {
            return context.json({ error: "idempotency_conflict" }, 409);
          }
          return context.json(
            await loadBooking(db, auth.tenantId, booking.id),
            200,
          );
        }
      }
      const totals = await bookingTotals(db, auth.tenantId, booking);
      if (parsed.data.amount_minor > Math.max(0, totals.balance_minor)) {
        return context.json({ error: "amount_exceeds_balance" }, 400);
      }
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: booking.venue_id,
        booking_id: booking.id,
        kind: "payment",
        method: parsed.data.method,
        amount_minor: parsed.data.amount_minor,
        reference: parsed.data.reference ?? null,
        proof: null,
        notes: parsed.data.notes ?? null,
        idempotency_key: parsed.data.idempotency_key ?? null,
        created_by: auth.userId,
        created_at: new Date().toISOString(),
      };
      await db.insertInto("booking_payments").values(row).execute();
      const room = await db
        .selectFrom("rooms")
        .select("number")
        .where("id", "=", booking.room_id)
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      await notifyRoles(db, {
        tenantId: auth.tenantId,
        venueId: booking.venue_id,
        roles: ["owner", "manager", "cashier"],
        type: "booking_payment_recorded",
        title: `Payment recorded for Room ${room?.number ?? ""}`,
        body: `KES ${(parsed.data.amount_minor / 100).toFixed(2)} recorded for ${booking.guest_name}.`,
        entityType: "booking",
        entityId: booking.id,
        view: "Rooms",
      });
      return context.json(await loadBooking(db, auth.tenantId, booking.id), 201);
    },
  );
}
