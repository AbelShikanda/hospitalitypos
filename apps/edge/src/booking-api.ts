import { createHash, randomBytes } from "node:crypto";
import {
  createBookingChannelSchema,
  externalBookingSchema,
  updateBookingChannelSchema,
} from "@hpos/contracts";
import type { Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";
import { findAvailableRooms, hasRoomConflict, loadBooking } from "./rooms.js";
import { getVenueSettings } from "./settings.js";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function channelToken(context: { req: { header: (name: string) => string | undefined } }): string {
  const header = context.req.header("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return context.req.header("x-booking-token")?.trim() ?? "";
}

async function activeChannel(
  db: Db,
  context: { req: { header: (name: string) => string | undefined } },
) {
  const token = channelToken(context);
  if (!token) return null;
  return db
    .selectFrom("booking_channels")
    .selectAll()
    .where("token_hash", "=", hashToken(token))
    .where("is_active", "=", 1)
    .executeTakeFirst();
}

function externalBooking(
  row: Awaited<ReturnType<typeof loadBooking>>,
) {
  if (!row) return null;
  return {
    id: row.id,
    external_ref: row.external_ref,
    status: row.status,
    guest_name: row.guest_name,
    guest_phone: row.guest_phone,
    guest_email: row.guest_email,
    room_id: row.room_id,
    room_number: row.room_number,
    room_type_name: row.room_type_name,
    check_in_date: row.check_in_date,
    check_out_date: row.check_out_date,
    rate_minor: row.rate_minor,
    deposit_minor: row.deposit_minor,
    nights: row.nights,
    room_total_minor: row.room_total_minor,
    charges_minor: row.charges_minor,
    total_minor: row.total_minor,
    paid_minor: row.paid_minor,
    balance_minor: row.balance_minor,
    source: row.source,
    checked_in_at: row.checked_in_at,
    checked_out_at: row.checked_out_at,
    created_at: row.created_at,
  };
}

async function findExternalBooking(
  db: Db,
  tenantId: string,
  channelId: string,
  externalRef: string,
) {
  return db
    .selectFrom("bookings")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .where("channel_id", "=", channelId)
    .where("external_ref", "=", externalRef)
    .executeTakeFirst();
}

export function registerBookingApiRoutes(app: Hono<AppEnv>, db: Db) {
  app.get(
    "/api/booking-channels",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      const rows = await db
        .selectFrom("booking_channels")
        .select([
          "id",
          "name",
          "is_active",
          "last_used_at",
          "created_at",
          "updated_at",
        ])
        .where("tenant_id", "=", auth.tenantId)
        .where("venue_id", "=", venue.id)
        .orderBy("created_at")
        .execute();
      return context.json(
        rows.map((row) => ({ ...row, is_active: row.is_active === 1 })),
      );
    },
  );

  app.post(
    "/api/booking-channels",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = createBookingChannelSchema.safeParse(body);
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
      const duplicate = await db
        .selectFrom("booking_channels")
        .select("id")
        .where("tenant_id", "=", auth.tenantId)
        .where("venue_id", "=", venue.id)
        .where("name", "=", parsed.data.name)
        .executeTakeFirst();
      if (duplicate) {
        return context.json({ error: "booking_channel_exists" }, 409);
      }
      const token = `hpos_bk_${randomBytes(24).toString("base64url")}`;
      const now = new Date().toISOString();
      const row = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: venue.id,
        name: parsed.data.name,
        token_hash: hashToken(token),
        is_active: 1,
        last_used_at: null,
        created_at: now,
        updated_at: now,
      };
      await db.insertInto("booking_channels").values(row).execute();
      return context.json(
        {
          id: row.id,
          name: row.name,
          is_active: true,
          token,
          created_at: row.created_at,
        },
        201,
      );
    },
  );

  app.patch(
    "/api/booking-channels/:id",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = updateBookingChannelSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const channel = await db
        .selectFrom("booking_channels")
        .select("id")
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!channel) {
        return context.json({ error: "booking_channel_not_found" }, 404);
      }
      await db
        .updateTable("booking_channels")
        .set({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.is_active !== undefined
            ? { is_active: parsed.data.is_active ? 1 : 0 }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .where("id", "=", channel.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      return context.json({ updated: true });
    },
  );

  app.delete(
    "/api/booking-channels/:id",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const channel = await db
        .selectFrom("booking_channels")
        .select("id")
        .where("id", "=", context.req.param("id"))
        .where("tenant_id", "=", auth.tenantId)
        .executeTakeFirst();
      if (!channel) {
        return context.json({ error: "booking_channel_not_found" }, 404);
      }
      await db
        .updateTable("booking_channels")
        .set({ is_active: 0, updated_at: new Date().toISOString() })
        .where("id", "=", channel.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      return context.body(null, 204);
    },
  );

  app.get("/api/external/room-types", async (context) => {
    const channel = await activeChannel(db, context);
    if (!channel) return context.json({ error: "unauthorized" }, 401);
    const rows = await db
      .selectFrom("room_types")
      .select([
        "id",
        "name",
        "description",
        "base_rate_minor",
        "capacity",
        "beds",
      ])
      .where("tenant_id", "=", channel.tenant_id)
      .where("venue_id", "=", channel.venue_id)
      .orderBy("name")
      .execute();
    return context.json(rows);
  });

  app.get("/api/external/availability", async (context) => {
    const channel = await activeChannel(db, context);
    if (!channel) return context.json({ error: "unauthorized" }, 401);
    const checkIn = context.req.query("check_in_date") ?? "";
    const checkOut = context.req.query("check_out_date") ?? "";
    const roomTypeId = context.req.query("room_type_id");
    if (!checkIn || !checkOut || checkOut <= checkIn) {
      return context.json({ error: "invalid_dates" }, 400);
    }
    const available = await findAvailableRooms(
      db,
      channel.tenant_id,
      channel.venue_id,
      checkIn,
      checkOut,
      roomTypeId ?? undefined,
    );
    return context.json(
      available.map((room) => ({
        room_id: room.id,
        room_number: room.number,
        room_type_id: room.room_type_id,
        room_type_name: room.room_type_name,
        base_rate_minor: room.base_rate_minor,
      })),
    );
  });

  app.post("/api/external/bookings", async (context) => {
    const channel = await activeChannel(db, context);
    if (!channel) return context.json({ error: "unauthorized" }, 401);
    const body = await context.req.json().catch(() => null);
    const parsed = externalBookingSchema.safeParse(body);
    if (!parsed.success) {
      return context.json({ error: "invalid_input" }, 400);
    }
    const input = parsed.data;
    if (input.check_out_date <= input.check_in_date) {
      return context.json({ error: "invalid_dates" }, 400);
    }

    const existing = await findExternalBooking(
      db,
      channel.tenant_id,
      channel.id,
      input.external_ref,
    );
    if (existing) {
      return context.json(
        externalBooking(
          await loadBooking(db, channel.tenant_id, existing.id),
        ),
      );
    }

    let room:
      | {
          id: string;
          room_type_id: string;
          base_rate_minor: number;
          status: string;
        }
      | undefined;
    if (input.room_id) {
      room = await db
        .selectFrom("rooms")
        .innerJoin("room_types", "room_types.id", "rooms.room_type_id")
        .select([
          "rooms.id",
          "rooms.room_type_id",
          "rooms.status",
          "room_types.base_rate_minor",
        ])
        .where("rooms.id", "=", input.room_id)
        .where("rooms.tenant_id", "=", channel.tenant_id)
        .where("rooms.venue_id", "=", channel.venue_id)
        .executeTakeFirst();
      if (!room) return context.json({ error: "room_not_found" }, 404);
      if (room.status !== "available") {
        return context.json({ error: "room_unavailable" }, 409);
      }
    } else if (input.room_type_id) {
      const candidates = await db
        .selectFrom("rooms")
        .innerJoin("room_types", "room_types.id", "rooms.room_type_id")
        .select([
          "rooms.id",
          "rooms.room_type_id",
          "rooms.status",
          "room_types.base_rate_minor",
        ])
        .where("rooms.tenant_id", "=", channel.tenant_id)
        .where("rooms.venue_id", "=", channel.venue_id)
        .where("rooms.room_type_id", "=", input.room_type_id)
        .where("rooms.status", "=", "available")
        .orderBy("rooms.number")
        .execute();
      for (const candidate of candidates) {
        if (
          !(await hasRoomConflict(
            db,
            channel.tenant_id,
            candidate.id,
            input.check_in_date,
            input.check_out_date,
          ))
        ) {
          room = candidate;
          break;
        }
      }
      if (!room) return context.json({ error: "no_availability" }, 409);
    }
    if (!room) return context.json({ error: "invalid_input" }, 400);

    if (
      await hasRoomConflict(
        db,
        channel.tenant_id,
        room.id,
        input.check_in_date,
        input.check_out_date,
      )
    ) {
      return context.json({ error: "room_booked" }, 409);
    }

    const settings = await getVenueSettings(
      db,
      channel.tenant_id,
      channel.venue_id,
    );
    if (input.deposit_minor < settings.booking_min_deposit_minor) {
      return context.json(
        {
          error: "deposit_required",
          minimum_deposit_minor: settings.booking_min_deposit_minor,
        },
        409,
      );
    }

    const now = new Date().toISOString();
    const bookingId = newId();
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("bookings")
        .values({
          id: bookingId,
          tenant_id: channel.tenant_id,
          venue_id: channel.venue_id,
          room_id: room.id,
          channel_id: channel.id,
          external_ref: input.external_ref,
          guest_name: input.guest_name,
          guest_phone: input.guest_phone ?? null,
          guest_email: input.guest_email ?? null,
          adults: input.adults,
          children: input.children,
          check_in_date: input.check_in_date,
          check_out_date: input.check_out_date,
          status: "booked",
          rate_minor: input.rate_minor ?? room.base_rate_minor,
          deposit_minor: input.deposit_minor,
          deposit_method: input.deposit_minor > 0 ? "mpesa_manual" : null,
          deposit_reference:
            input.deposit_minor > 0 ? input.external_ref : null,
          cancellation_penalty_minor: 0,
          cancellation_reason: null,
          check_in_exception: null,
          check_out_exception: null,
          notes: input.notes ?? null,
          source: "api",
          created_by: null,
          checked_in_at: null,
          checked_out_at: null,
          created_at: now,
          updated_at: now,
        })
        .execute();
      if (input.deposit_minor > 0) {
        await trx
          .insertInto("booking_payments")
          .values({
            id: newId(),
            tenant_id: channel.tenant_id,
            venue_id: channel.venue_id,
            booking_id: bookingId,
            kind: "deposit",
            method: "mpesa_manual",
            amount_minor: input.deposit_minor,
            reference: input.external_ref,
            proof: input.external_ref,
            notes: "External booking deposit",
            idempotency_key: null,
            created_by: null,
            created_at: now,
          })
          .execute();
      }
    });
    await db
      .updateTable("booking_channels")
      .set({ last_used_at: now, updated_at: now })
      .where("id", "=", channel.id)
      .execute();
    return context.json(
      externalBooking(await loadBooking(db, channel.tenant_id, bookingId)),
      201,
    );
  });

  app.get("/api/external/bookings/:externalRef", async (context) => {
    const channel = await activeChannel(db, context);
    if (!channel) return context.json({ error: "unauthorized" }, 401);
    const booking = await db
      .selectFrom("bookings")
      .select("id")
      .where("tenant_id", "=", channel.tenant_id)
      .where("channel_id", "=", channel.id)
      .where("external_ref", "=", context.req.param("externalRef"))
      .executeTakeFirst();
    if (!booking) return context.json({ error: "booking_not_found" }, 404);
    return context.json(
      externalBooking(await loadBooking(db, channel.tenant_id, booking.id)),
    );
  });

  app.post("/api/external/bookings/:externalRef/cancel", async (context) => {
    const channel = await activeChannel(db, context);
    if (!channel) return context.json({ error: "unauthorized" }, 401);
    const booking = await db
      .selectFrom("bookings")
      .select(["id", "status"])
      .where("tenant_id", "=", channel.tenant_id)
      .where("channel_id", "=", channel.id)
      .where("external_ref", "=", context.req.param("externalRef"))
      .executeTakeFirst();
    if (!booking) return context.json({ error: "booking_not_found" }, 404);
    if (booking.status === "checked_in") {
      return context.json({ error: "booking_in_progress" }, 409);
    }
    if (booking.status === "checked_out") {
      return context.json({ error: "booking_completed" }, 409);
    }
    if (booking.status !== "cancelled") {
      const settings = await getVenueSettings(
        db,
        channel.tenant_id,
        channel.venue_id,
      );
      const full = await loadBooking(db, channel.tenant_id, booking.id);
      const penalty = Math.min(
        full?.paid_minor ?? 0,
        Math.round(
          (settings.booking_min_deposit_minor *
            settings.booking_cancellation_percent) /
            100,
        ),
      );
      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("bookings")
          .set({
            status: "cancelled",
            cancellation_penalty_minor: penalty,
            cancellation_reason: "Cancelled through booking channel.",
            updated_at: now,
          })
          .where("id", "=", booking.id)
          .where("tenant_id", "=", channel.tenant_id)
          .execute();
        if (penalty > 0) {
          await trx
            .insertInto("booking_payments")
            .values({
              id: newId(),
              tenant_id: channel.tenant_id,
              venue_id: channel.venue_id,
              booking_id: booking.id,
              kind: "penalty",
              method: "mpesa_manual",
              amount_minor: penalty,
              reference: null,
              proof: null,
              notes: "Cancelled through booking channel.",
              idempotency_key: null,
              created_by: null,
              created_at: now,
            })
            .execute();
        }
      });
    }
    await db
      .updateTable("booking_channels")
      .set({ last_used_at: new Date().toISOString() })
      .where("id", "=", channel.id)
      .execute();
    return context.json(
      externalBooking(await loadBooking(db, channel.tenant_id, booking.id)),
    );
  });
}
