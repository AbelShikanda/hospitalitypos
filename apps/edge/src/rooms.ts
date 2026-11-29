import {
  bookingPaymentSchema,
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
      .select(["id", "method", "amount_minor", "reference", "created_at"])
      .where("tenant_id", "=", tenantId)
      .where("booking_id", "=", booking.id)
      .orderBy("created_at")
      .execute(),
  ]);

  const nights = nightsBetween(booking.check_in_date, booking.check_out_date);
  const roomTotalMinor = nights * booking.rate_minor;
  const chargesMinor = charges.reduce(
    (sum, charge) => sum + charge.total_minor,
    0,
  );
  const paymentsMinor = payments.reduce(
    (sum, payment) => sum + payment.amount_minor,
    0,
  );
  const paidMinor = booking.deposit_minor + paymentsMinor;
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
          "room_types.base_rate_minor",
          "room_types.capacity",
          "room_types.beds",
        ])
        .where("rooms.tenant_id", "=", auth.tenantId)
        .where("rooms.venue_id", "=", venue.id)
        .orderBy("rooms.number")
        .execute();
      return context.json(rows);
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
    requireRole("owner", "manager", "cashier", "housekeeping"),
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
        .select("id")
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!room) return context.json({ error: "room_not_found" }, 404);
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
      return context.json({ updated: true });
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
      if (room.status === "maintenance") {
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
      const now = new Date().toISOString();
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: venue.id,
        room_id: room.id,
        guest_name: parsed.data.guest_name,
        guest_phone: parsed.data.guest_phone ?? null,
        guest_email: parsed.data.guest_email ?? null,
        check_in_date: parsed.data.check_in_date,
        check_out_date: parsed.data.check_out_date,
        status: "booked",
        rate_minor: parsed.data.rate_minor,
        deposit_minor: parsed.data.deposit_minor,
        notes: parsed.data.notes ?? null,
        source: "manual",
        created_by: auth.userId,
        checked_in_at: null,
        checked_out_at: null,
        created_at: now,
        updated_at: now,
      };
      await db.insertInto("bookings").values(row).execute();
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
      await db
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
            ? { deposit_minor: parsed.data.deposit_minor }
            : {}),
          ...(parsed.data.notes !== undefined
            ? { notes: parsed.data.notes }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .where("id", "=", booking.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/check-in",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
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
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            status: "checked_in",
            checked_in_at: now,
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
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/check-out",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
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
      if (totals.balance_minor > 0) {
        return context.json({ error: "balance_outstanding" }, 409);
      }
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            status: "checked_out",
            checked_out_at: now,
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
      return context.json(await loadBooking(db, auth.tenantId, booking.id));
    },
  );

  app.post(
    "/api/bookings/:id/cancel",
    requireAuth(db),
    requireRole(...BOOKING_ROLES),
    async (context) => {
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
      await db
        .updateTable("bookings")
        .set({ status: "cancelled", updated_at: new Date().toISOString() })
        .where("id", "=", booking.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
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
      const totals = await bookingTotals(db, auth.tenantId, booking);
      if (parsed.data.amount_minor > Math.max(0, totals.balance_minor)) {
        return context.json({ error: "amount_exceeds_balance" }, 400);
      }
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: booking.venue_id,
        booking_id: booking.id,
        method: parsed.data.method,
        amount_minor: parsed.data.amount_minor,
        reference: parsed.data.reference ?? null,
        created_by: auth.userId,
        created_at: new Date().toISOString(),
      };
      await db.insertInto("booking_payments").values(row).execute();
      return context.json(await loadBooking(db, auth.tenantId, booking.id), 201);
    },
  );
}
