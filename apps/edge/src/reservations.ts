import {
  createReservationSchema,
  updateReservationSchema,
} from "@hpos/contracts";
import { sql, type Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";

const ACTIVE_STATUSES = ["reserved", "confirmed", "arrived", "seated"];
const RESERVATION_ROLES = ["owner", "manager", "cashier"] as const;

type ReservationRow = {
  id: string;
  tenant_id: string;
  venue_id: string;
  table_id: string | null;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string | null;
  party_size: number;
  reservation_date: string;
  reservation_time: string;
  status: string;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

function toReservation(row: ReservationRow & {
  table_name?: string | null;
  area_name?: string | null;
}) {
  return {
    ...row,
    table_name: row.table_name ?? null,
    area_name: row.area_name ?? null,
  };
}

function timeMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

async function loadReservation(db: Db, tenantId: string, id: string) {
  const row = await db
    .selectFrom("reservations")
    .leftJoin("dining_tables", "dining_tables.id", "reservations.table_id")
    .leftJoin("areas", "areas.id", "dining_tables.area_id")
    .selectAll("reservations")
    .select([
      "dining_tables.name as table_name",
      "areas.name as area_name",
    ])
    .where("reservations.id", "=", id)
    .where("reservations.tenant_id", "=", tenantId)
    .executeTakeFirst();
  return row ? toReservation(row) : null;
}

async function hasConflict(
  db: Db,
  tenantId: string,
  tableId: string | null,
  date: string,
  time: string,
  excludeId?: string,
) {
  if (!tableId) return false;
  const rows = await db
    .selectFrom("reservations")
    .select(["id", "reservation_time"])
    .where("tenant_id", "=", tenantId)
    .where("table_id", "=", tableId)
    .where("reservation_date", "=", date)
    .where("status", "in", ACTIVE_STATUSES)
    .execute();
  const target = timeMinutes(time);
  return rows.some(
    (row) =>
      row.id !== excludeId &&
      Math.abs(timeMinutes(row.reservation_time) - target) < 120,
  );
}

async function syncTableStatus(
  db: Db,
  tenantId: string,
  tableId: string | null,
  date: string,
  forceReserved: boolean,
) {
  if (!tableId) return;
  const table = await db
    .selectFrom("dining_tables")
    .select(["id", "status"])
    .where("id", "=", tableId)
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!table) return;

  if (forceReserved) {
    if (table.status === "free") {
      await db
        .updateTable("dining_tables")
        .set({ status: "reserved" })
        .where("id", "=", tableId)
        .where("tenant_id", "=", tenantId)
        .execute();
    }
    return;
  }

  const other = await db
    .selectFrom("reservations")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .where("table_id", "=", tableId)
    .where("reservation_date", "=", date)
    .where("status", "in", ACTIVE_STATUSES)
    .executeTakeFirst();
  if (!other && table.status === "reserved") {
    await db
      .updateTable("dining_tables")
      .set({ status: "free" })
      .where("id", "=", tableId)
      .where("tenant_id", "=", tenantId)
      .execute();
  }
}

export function registerReservationRoutes(app: Hono<AppEnv>, db: Db) {
  app.get("/api/reservations", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venue = await resolveVenue(
      db,
      auth.tenantId,
      context.req.query("venue_id"),
    );
    if (!venue) return context.json({ error: "venue_not_found" }, 404);

    const from = context.req.query("from");
    const to = context.req.query("to");
    const date = context.req.query("date");
    const status = context.req.query("status");
    const search = context.req.query("search")?.trim();
    const requestedLimit = Number(context.req.query("limit") ?? 100);
    const requestedOffset = Number(context.req.query("offset") ?? 0);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(200, Math.max(1, Math.trunc(requestedLimit)))
      : 100;
    const offset = Number.isFinite(requestedOffset)
      ? Math.max(0, Math.trunc(requestedOffset))
      : 0;

    const base = db
      .selectFrom("reservations")
      .leftJoin("dining_tables", "dining_tables.id", "reservations.table_id")
      .leftJoin("areas", "areas.id", "dining_tables.area_id");

    const applyFilters = (query: typeof base) => {
      query = query.where("reservations.tenant_id", "=", auth.tenantId);
      query = query.where("reservations.venue_id", "=", venue.id);
      if (date) query = query.where("reservations.reservation_date", "=", date);
      if (from) {
        query = query.where("reservations.reservation_date", ">=", from);
      }
      if (to) query = query.where("reservations.reservation_date", "<=", to);
      if (status === "active") {
        query = query.where("reservations.status", "in", ACTIVE_STATUSES);
      } else if (status) {
        query = query.where("reservations.status", "=", status);
      }
      if (search) {
        const term = `%${search}%`;
        query = query.where(sql<boolean>`(
          reservations.guest_name like ${term}
          or reservations.guest_phone like ${term}
          or dining_tables.name like ${term}
        )`);
      }
      return query;
    };
    const countRow = await applyFilters(base)
      .select((expression) => expression.fn.countAll().as("count"))
      .executeTakeFirst();
    const rows = await applyFilters(base)
      .selectAll("reservations")
      .select([
        "dining_tables.name as table_name",
        "areas.name as area_name",
      ])
      .orderBy("reservations.reservation_date")
      .orderBy("reservations.reservation_time")
      .limit(limit)
      .offset(offset)
      .execute();

    context.header("X-Total-Count", String(countRow?.count ?? 0));
    return context.json(rows.map(toReservation));
  });

  app.post(
    "/api/reservations",
    requireAuth(db),
    requireRole(...RESERVATION_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = createReservationSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const input = parsed.data;
      const venue = await resolveVenue(db, auth.tenantId, input.venue_id);
      if (!venue) return context.json({ error: "venue_not_found" }, 404);

      if (input.table_id) {
        const table = await db
          .selectFrom("dining_tables")
          .select(["id", "seats"])
          .where("id", "=", input.table_id)
          .where("tenant_id", "=", auth.tenantId)
          .where("venue_id", "=", venue.id)
          .executeTakeFirst();
        if (!table) return context.json({ error: "table_not_found" }, 404);
        if (input.party_size > table.seats) {
          return context.json({ error: "party_exceeds_table_capacity" }, 409);
        }
      }

      if (
        await hasConflict(
          db,
          auth.tenantId,
          input.table_id ?? null,
          input.reservation_date,
          input.reservation_time,
        )
      ) {
        return context.json({ error: "reservation_conflict" }, 409);
      }

      const now = new Date().toISOString();
      const reservation: ReservationRow = {
        id: newId(),
        tenant_id: auth.tenantId,
        venue_id: venue.id,
        table_id: input.table_id ?? null,
        guest_name: input.guest_name.trim(),
        guest_phone: input.guest_phone?.trim() || null,
        guest_email: input.guest_email?.trim() || null,
        party_size: input.party_size,
        reservation_date: input.reservation_date,
        reservation_time: input.reservation_time,
        status: input.status,
        notes: input.notes?.trim() || null,
        created_by: auth.userId,
        created_at: now,
        updated_at: now,
      };
      await db.insertInto("reservations").values(reservation).execute();
      await syncTableStatus(
        db,
        auth.tenantId,
        reservation.table_id,
        reservation.reservation_date,
        true,
      );
      return context.json(
        await loadReservation(db, auth.tenantId, reservation.id),
        201,
      );
    },
  );

  app.patch(
    "/api/reservations/:id",
    requireAuth(db),
    requireRole(...RESERVATION_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = updateReservationSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }
      const auth = context.get("auth");
      const existing = await loadReservation(
        db,
        auth.tenantId,
        context.req.param("id"),
      );
      if (!existing) return context.json({ error: "reservation_not_found" }, 404);

      const input = parsed.data;
      const nextTableId =
        input.table_id === undefined ? existing.table_id : input.table_id;
      const nextDate = input.reservation_date ?? existing.reservation_date;
      const nextTime = input.reservation_time ?? existing.reservation_time;
      const nextStatus = input.status ?? existing.status;
      const active = ACTIVE_STATUSES.includes(nextStatus);

      if (nextTableId) {
        const table = await db
          .selectFrom("dining_tables")
          .select(["id", "seats"])
          .where("id", "=", nextTableId)
          .where("tenant_id", "=", auth.tenantId)
          .where("venue_id", "=", existing.venue_id)
          .executeTakeFirst();
        if (!table) return context.json({ error: "table_not_found" }, 404);
        const partySize = input.party_size ?? existing.party_size;
        if (partySize > table.seats) {
          return context.json({ error: "party_exceeds_table_capacity" }, 409);
        }
      }

      if (
        active &&
        (await hasConflict(
          db,
          auth.tenantId,
          nextTableId,
          nextDate,
          nextTime,
          existing.id,
        ))
      ) {
        return context.json({ error: "reservation_conflict" }, 409);
      }

      const now = new Date().toISOString();
      await db
        .updateTable("reservations")
        .set({
          ...(input.table_id !== undefined ? { table_id: input.table_id } : {}),
          ...(input.guest_name !== undefined
            ? { guest_name: input.guest_name.trim() }
            : {}),
          ...(input.guest_phone !== undefined
            ? { guest_phone: input.guest_phone?.trim() || null }
            : {}),
          ...(input.guest_email !== undefined
            ? { guest_email: input.guest_email?.trim() || null }
            : {}),
          ...(input.party_size !== undefined
            ? { party_size: input.party_size }
            : {}),
          ...(input.reservation_date !== undefined
            ? { reservation_date: input.reservation_date }
            : {}),
          ...(input.reservation_time !== undefined
            ? { reservation_time: input.reservation_time }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.notes !== undefined
            ? { notes: input.notes?.trim() || null }
            : {}),
          updated_at: now,
        })
        .where("id", "=", existing.id)
        .where("tenant_id", "=", auth.tenantId)
        .execute();

      if (
        existing.table_id &&
        (existing.table_id !== nextTableId ||
          existing.reservation_date !== nextDate ||
          !active)
      ) {
        await syncTableStatus(
          db,
          auth.tenantId,
          existing.table_id,
          existing.reservation_date,
          false,
        );
      }
      if (active) {
        await syncTableStatus(db, auth.tenantId, nextTableId, nextDate, true);
      }

      return context.json(
        await loadReservation(db, auth.tenantId, existing.id),
      );
    },
  );
}
