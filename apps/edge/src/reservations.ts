import {
  createReservationSchema,
  reservationPaymentSchema,
  updateReservationSchema,
} from "@hpos/contracts";
import { sql, type Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";
import { getVenueSettings } from "./settings.js";

const ACTIVE_STATUSES = ["reserved", "confirmed", "arrived", "seated"];
const RESERVATION_ROLES = ["owner", "manager", "cashier"] as const;
const RESERVATION_TRANSITIONS: Record<string, readonly string[]> = {
  reserved: ["confirmed", "arrived", "seated", "cancelled", "no_show", "expired"],
  confirmed: ["arrived", "seated", "cancelled", "no_show", "expired"],
  arrived: ["seated", "cancelled", "no_show"],
  seated: ["cancelled"],
  cancelled: [],
  no_show: [],
  expired: [],
};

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
  deposit_minor: number;
  deposit_method: string | null;
  deposit_reference: string | null;
  deposit_notes: string | null;
  deposit_status: string;
  cancellation_penalty_minor: number;
  cancellation_reason: string | null;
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
  if (!row) return null;
  const payments = await db
    .selectFrom("reservation_payments")
    .leftJoin("users", "users.id", "reservation_payments.created_by")
    .select([
      "reservation_payments.id",
      "reservation_payments.kind",
      "reservation_payments.method",
      "reservation_payments.amount_minor",
      "reservation_payments.reference",
      "reservation_payments.proof",
      "reservation_payments.notes",
      "reservation_payments.created_at",
      "users.name as created_by_name",
    ])
    .where("reservation_payments.tenant_id", "=", tenantId)
    .where("reservation_payments.reservation_id", "=", row.id)
    .orderBy("reservation_payments.created_at")
    .execute();
  return { ...toReservation(row), payments };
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
  desired: "reserved" | "occupied" | null,
) {
  if (!tableId) return;
  const table = await db
    .selectFrom("dining_tables")
    .select(["id", "status"])
    .where("id", "=", tableId)
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (!table) return;

  if (desired === "occupied") {
    if (table.status === "free" || table.status === "reserved") {
      await db
        .updateTable("dining_tables")
        .set({ status: "occupied" })
        .where("id", "=", tableId)
        .where("tenant_id", "=", tenantId)
        .execute();
    }
    return;
  }

  if (desired === "reserved") {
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

  const [other, activeOrder] = await Promise.all([
    db
      .selectFrom("reservations")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("table_id", "=", tableId)
      .where("reservation_date", "=", date)
      .where("status", "in", ACTIVE_STATUSES)
      .executeTakeFirst(),
    db
      .selectFrom("orders")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("table_id", "=", tableId)
      .where("status", "not in", ["closed", "voided"])
      .executeTakeFirst(),
  ]);
  if (!other && !activeOrder && table.status !== "free") {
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

      const settings = await getVenueSettings(db, auth.tenantId, venue.id);
      const minimumDeposit = input.table_id
        ? settings.reservation_min_deposit_minor
        : 0;
      if (
        input.deposit_minor > 0 &&
        input.deposit_minor < minimumDeposit
      ) {
        return context.json(
          {
            error: "deposit_below_minimum",
            minimum_deposit_minor: minimumDeposit,
          },
          400,
        );
      }
      if (
        input.status === "confirmed" &&
        input.deposit_minor < minimumDeposit
      ) {
        return context.json(
          {
            error: "deposit_required",
            minimum_deposit_minor: minimumDeposit,
          },
          409,
        );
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
        deposit_minor: input.deposit_minor,
        deposit_method:
          input.deposit_minor > 0 ? (input.deposit_method ?? "cash") : null,
        deposit_reference: input.deposit_reference?.trim() || null,
        deposit_notes: input.deposit_notes?.trim() || null,
        deposit_status: input.deposit_minor > 0 ? "paid" : "unpaid",
        cancellation_penalty_minor: 0,
        cancellation_reason: null,
        notes: input.notes?.trim() || null,
        created_by: auth.userId,
        created_at: now,
        updated_at: now,
      };
      await db.transaction().execute(async (trx) => {
        await trx.insertInto("reservations").values(reservation).execute();
        if (reservation.deposit_minor > 0) {
          await trx
            .insertInto("reservation_payments")
            .values({
              id: newId(),
              tenant_id: auth.tenantId,
              venue_id: venue.id,
              reservation_id: reservation.id,
              kind: "deposit",
              method: reservation.deposit_method ?? "cash",
              amount_minor: reservation.deposit_minor,
              reference: reservation.deposit_reference,
              proof: null,
              notes: reservation.deposit_notes,
              idempotency_key: null,
              created_by: auth.userId,
              created_at: now,
            })
            .execute();
        }
      });
      await syncTableStatus(
        db,
        auth.tenantId,
        reservation.table_id,
        reservation.reservation_date,
        reservation.status === "seated" ? "occupied" : "reserved",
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
      const cancelling =
        input.status !== undefined &&
        ["cancelled", "no_show", "expired"].includes(input.status);

      if (
        input.status !== undefined &&
        nextStatus !== existing.status &&
        !(RESERVATION_TRANSITIONS[existing.status] ?? []).includes(nextStatus)
      ) {
        return context.json({ error: "invalid_transition" }, 409);
      }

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

      const settings = await getVenueSettings(
        db,
        auth.tenantId,
        existing.venue_id,
      );
      const minimumDeposit = nextTableId
        ? settings.reservation_min_deposit_minor
        : 0;
      const nextDepositMinor = input.deposit_minor ?? existing.deposit_minor;
      if (
        input.deposit_minor !== undefined &&
        nextDepositMinor > 0 &&
        nextDepositMinor < minimumDeposit
      ) {
        return context.json(
          {
            error: "deposit_below_minimum",
            minimum_deposit_minor: minimumDeposit,
          },
          400,
        );
      }
      if (
        ["confirmed", "seated"].includes(nextStatus) &&
        nextDepositMinor < minimumDeposit
      ) {
        return context.json(
          {
            error: "deposit_required",
            minimum_deposit_minor: minimumDeposit,
          },
          409,
        );
      }
      if (input.deposit_minor !== undefined && !active) {
        return context.json({ error: "reservation_closed" }, 409);
      }

      let cancellationPenalty = existing.cancellation_penalty_minor;
      let cancellationReason = existing.cancellation_reason;
      if (cancelling && existing.cancellation_penalty_minor === 0) {
        cancellationPenalty = Math.min(
          nextDepositMinor,
          Math.round(
            (minimumDeposit * settings.reservation_cancellation_percent) / 100,
          ),
        );
        cancellationReason =
          input.cancellation_reason?.trim() ||
          input.notes?.trim() ||
          `Reservation ${input.status}.`;
      }

      const depositDelta =
        input.deposit_minor === undefined
          ? 0
          : input.deposit_minor - existing.deposit_minor;
      const nextDepositMethod =
        input.deposit_method ??
        existing.deposit_method ??
        (nextDepositMinor > 0 ? "cash" : null);
      const nextDepositReference =
        input.deposit_reference === undefined
          ? existing.deposit_reference
          : input.deposit_reference?.trim() || null;
      const nextDepositNotes =
        input.deposit_notes === undefined
          ? existing.deposit_notes
          : input.deposit_notes?.trim() || null;
      const nextDepositStatus =
        cancelling && cancellationPenalty > 0
          ? "penalty_applied"
          : nextStatus === "seated" && nextDepositMinor > 0
            ? "credited"
            : nextDepositMinor > 0
              ? "paid"
              : "unpaid";

      const now = new Date().toISOString();
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("reservations")
          .set({
            ...(input.table_id !== undefined
              ? { table_id: input.table_id }
              : {}),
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
            ...(input.deposit_minor !== undefined
              ? {
                  deposit_minor: nextDepositMinor,
                  deposit_method: nextDepositMethod,
                  deposit_reference: nextDepositReference,
                  deposit_notes: nextDepositNotes,
                }
              : {}),
            deposit_status: nextDepositStatus,
            ...(cancelling
              ? {
                  cancellation_penalty_minor: cancellationPenalty,
                  cancellation_reason: cancellationReason,
                }
              : {}),
            ...(input.notes !== undefined
              ? { notes: input.notes?.trim() || null }
              : {}),
            updated_at: now,
          })
          .where("id", "=", existing.id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();

        if (depositDelta !== 0) {
          await trx
            .insertInto("reservation_payments")
            .values({
              id: newId(),
              tenant_id: auth.tenantId,
              venue_id: existing.venue_id,
              reservation_id: existing.id,
              kind: depositDelta > 0 ? "deposit" : "deposit_adjustment",
              method: nextDepositMethod ?? "cash",
              amount_minor: Math.abs(depositDelta),
              reference: nextDepositReference,
              proof: null,
              notes: nextDepositNotes,
              idempotency_key: null,
              created_by: auth.userId,
              created_at: now,
            })
            .execute();
        }
        if (cancelling && cancellationPenalty > 0 && existing.cancellation_penalty_minor === 0) {
          await trx
            .insertInto("reservation_payments")
            .values({
              id: newId(),
              tenant_id: auth.tenantId,
              venue_id: existing.venue_id,
              reservation_id: existing.id,
              kind: "penalty",
              method: nextDepositMethod ?? "cash",
              amount_minor: cancellationPenalty,
              reference: null,
              proof: null,
              notes: cancellationReason,
              idempotency_key: null,
              created_by: auth.userId,
              created_at: now,
            })
            .execute();
        }
      });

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
          null,
        );
      }
      if (active) {
        await syncTableStatus(
          db,
          auth.tenantId,
          nextTableId,
          nextDate,
          nextStatus === "seated" ? "occupied" : "reserved",
        );
      }

      return context.json(
        await loadReservation(db, auth.tenantId, existing.id),
      );
    },
  );

  app.post(
    "/api/reservations/:id/deposits",
    requireAuth(db),
    requireRole(...RESERVATION_ROLES),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = reservationPaymentSchema.safeParse(body);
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
      if (!ACTIVE_STATUSES.includes(existing.status)) {
        return context.json({ error: "reservation_closed" }, 409);
      }
      if (parsed.data.idempotency_key) {
        const duplicate = await db
          .selectFrom("reservation_payments")
          .select("reservation_id")
          .where("tenant_id", "=", auth.tenantId)
          .where("idempotency_key", "=", parsed.data.idempotency_key)
          .executeTakeFirst();
        if (duplicate) {
          if (duplicate.reservation_id !== existing.id) {
            return context.json({ error: "idempotency_conflict" }, 409);
          }
          return context.json(
            await loadReservation(db, auth.tenantId, existing.id),
            200,
          );
        }
      }
      const now = new Date().toISOString();
      const reference = parsed.data.reference?.trim() || null;
      const proof = parsed.data.proof?.trim() || null;
      const notes = parsed.data.notes?.trim() || null;
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto("reservation_payments")
          .values({
            id: newId(),
            tenant_id: auth.tenantId,
            venue_id: existing.venue_id,
            reservation_id: existing.id,
            kind: "deposit",
            method: parsed.data.method,
            amount_minor: parsed.data.amount_minor,
            reference,
            proof,
            notes,
            idempotency_key: parsed.data.idempotency_key ?? null,
            created_by: auth.userId,
            created_at: now,
          })
          .execute();
        await trx
          .updateTable("reservations")
          .set({
            deposit_minor: existing.deposit_minor + parsed.data.amount_minor,
            deposit_method: parsed.data.method,
            deposit_reference: reference,
            deposit_notes: notes,
            deposit_status:
              existing.status === "seated" ? "credited" : "paid",
            updated_at: now,
          })
          .where("id", "=", existing.id)
          .where("tenant_id", "=", auth.tenantId)
          .execute();
      });
      return context.json(
        await loadReservation(db, auth.tenantId, existing.id),
        201,
      );
    },
  );
}
