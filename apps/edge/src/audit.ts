import { sql, type Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { MiddlewareHandler } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const EXCLUDED = [
  "/api/auth/",
  "/api/health",
  "/api/version",
  "/api/notifications",
  "/api/print",
  "/api/sync",
  "/api/updates",
];
const SENSITIVE = /(pin|password|token|secret|authorization|credential|encrypted)/i;
const ENTITY_ID = /^[0-9A-Za-z]{20,40}$/;

type AuditCollection = {
  path: string;
  table: string;
  entityType: string;
};

type AuditTarget = AuditCollection & {
  column: "id" | "venue_id";
  value: string;
};

const COLLECTIONS: AuditCollection[] = [
  { path: "/api/orders", table: "orders", entityType: "order" },
  { path: "/api/reservations", table: "reservations", entityType: "reservation" },
  { path: "/api/bookings", table: "bookings", entityType: "booking" },
  { path: "/api/room-types", table: "room_types", entityType: "room_type" },
  { path: "/api/rooms", table: "rooms", entityType: "room" },
  { path: "/api/floor/areas", table: "areas", entityType: "area" },
  { path: "/api/floor/tables", table: "dining_tables", entityType: "table" },
  { path: "/api/menu/categories", table: "menu_categories", entityType: "menu_category" },
  { path: "/api/menu/items", table: "menu_items", entityType: "menu_item" },
  { path: "/api/staff", table: "users", entityType: "staff" },
  { path: "/api/shifts", table: "shifts", entityType: "shift" },
  { path: "/api/stock", table: "stock_items", entityType: "stock" },
  { path: "/api/recipes", table: "recipes", entityType: "recipe" },
  { path: "/api/suppliers", table: "suppliers", entityType: "supplier" },
  {
    path: "/api/booking-channels",
    table: "booking_channels",
    entityType: "booking_channel",
  },
  { path: "/api/payments", table: "payments", entityType: "payment" },
  { path: "/api/settings", table: "venue_settings", entityType: "settings" },
];

function redact(value: unknown, key = ""): unknown {
  if (SENSITIVE.test(key)) return "[redacted]";
  if (Array.isArray(value)) return value.map((entry) => redact(entry));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entryValue]) => [
        entryKey,
        redact(entryValue, entryKey),
      ]),
    );
  }
  return value;
}

function parseBody(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function collectionForPath(path: string): AuditCollection | null {
  return (
    COLLECTIONS.find(
      (entry) => path === entry.path || path.startsWith(`${entry.path}/`),
    ) ?? null
  );
}

function entityFromPath(path: string) {
  const collection = collectionForPath(path);
  const remainder = collection ? path.slice(collection.path.length + 1) : "";
  const entityId = remainder.split("/")[0];
  return {
    entityType: collection?.entityType ?? null,
    entityId: entityId && ENTITY_ID.test(entityId) ? entityId : null,
  };
}

function resolveTarget(
  path: string,
  body: Record<string, unknown> | null,
  query: Record<string, string>,
): AuditTarget | null {
  const collection = collectionForPath(path);
  if (!collection) return null;

  if (path === "/api/settings") {
    const venueId = stringValue(body?.venue_id) ?? stringValue(query.venue_id);
    return venueId
      ? { ...collection, column: "venue_id", value: venueId }
      : null;
  }

  const remainder = path.slice(collection.path.length + 1);
  const entityId = remainder.split("/")[0];
  if (!entityId || !ENTITY_ID.test(entityId)) return null;
  return { ...collection, column: "id", value: entityId };
}

async function loadRow(
  db: Db,
  table: string,
  column: "id" | "venue_id",
  value: string,
  tenantId?: string,
) {
  const query = tenantId
    ? sql<Record<string, unknown>>`
        select * from ${sql.table(table)}
        where ${sql.ref(column)} = ${value} and tenant_id = ${tenantId}
        limit 1
      `
    : sql<Record<string, unknown>>`
        select * from ${sql.table(table)}
        where ${sql.ref(column)} = ${value}
        limit 1
      `;
  const result = await db.executeQuery(query.compile(db));
  return result.rows[0] ?? null;
}

function rowChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
) {
  if (!before || !after) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of keys) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    changes[key] = {
      before: before[key] ?? null,
      after: after[key] ?? null,
    };
  }
  return Object.keys(changes).length ? changes : null;
}

export function auditMiddleware(db: Db): MiddlewareHandler<AppEnv> {
  return async (context, next) => {
    const method = context.req.method.toUpperCase();
    const path = context.req.path;
    if (!MUTATING.has(method) || EXCLUDED.some((prefix) => path.startsWith(prefix))) {
      await next();
      return;
    }

    let bodyText = "";
    try {
      bodyText = await context.req.raw.clone().text();
    } catch {
      bodyText = "";
    }

    const body = parseBody(bodyText);
    const query = Object.fromEntries(new URL(context.req.url).searchParams);
    const beforeTarget = resolveTarget(path, body, query);
    let before: Record<string, unknown> | null = null;
    try {
      before = beforeTarget
        ? await loadRow(
            db,
            beforeTarget.table,
            beforeTarget.column,
            beforeTarget.value,
          )
        : null;
    } catch {
      before = null;
    }

    await next();

    try {
      const auth = context.get("auth");
      if (!auth) return;

      const statusCode = context.res.status;
      const success = statusCode >= 200 && statusCode < 400;
      const { entityType: pathEntityType, entityId: pathEntityId } =
        entityFromPath(path);
      let responseBody: Record<string, unknown> | null = null;
      if (success) {
        try {
          responseBody = parseBody(await context.res.clone().text());
        } catch {
          responseBody = null;
        }
      }

      const responseId =
        stringValue(responseBody?.id) ?? stringValue(responseBody?.venue_id);
      const collection = collectionForPath(path);
      const target =
        beforeTarget ??
        (collection && responseId
          ? { ...collection, column: "id" as const, value: responseId }
          : null);
      const scopedBefore =
        before && before.tenant_id === auth.tenantId ? before : null;
      const after =
        target && success
          ? await loadRow(
              db,
              target.table,
              target.column,
              target.value,
              auth.tenantId,
            )
          : null;
      const changes = rowChanges(scopedBefore, after);
      const details: Record<string, unknown> = { query: redact(query) };
      if (body) details.body = redact(body);
      else if (bodyText) details.body = "[unparsed]";
      if (scopedBefore) details.before = redact(scopedBefore);
      if (after) details.after = redact(after);
      if (changes) details.changes = redact(changes);

      const detailText =
        Object.keys(details).length > 1 || bodyText
          ? JSON.stringify(details)
          : null;
      const safeDetails =
        detailText && detailText.length > 16_000
          ? JSON.stringify({ truncated: true, status: statusCode })
          : detailText;
      const entityId =
        (target?.column === "id" ? target.value : null) ??
        pathEntityId ??
        responseId ??
        stringValue(body?.id) ??
        stringValue(body?.order_id) ??
        stringValue(body?.booking_id) ??
        stringValue(body?.reservation_id);
      const createdAt = new Date().toISOString();

      await db
        .insertInto("audit_events")
        .values({
          id: newId(),
          tenant_id: auth.tenantId,
          venue_id:
            stringValue(body?.venue_id) ??
            stringValue(query.venue_id) ??
            stringValue(after?.venue_id) ??
            stringValue(scopedBefore?.venue_id),
          user_id: auth.userId,
          method,
          path,
          action: `${method} ${path}`,
          entity_type: target?.entityType ?? pathEntityType,
          entity_id: entityId,
          status_code: statusCode,
          success: success ? 1 : 0,
          details: safeDetails,
          created_at: createdAt,
        })
        .execute();
    } catch {
      // Audit must never break the primary request.
    }
  };
}

export function registerAuditRoutes(app: import("hono").Hono<AppEnv>, db: Db) {
  app.get(
    "/api/audit",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const venue = context.req.query("venue_id")
        ? await resolveVenue(db, auth.tenantId, context.req.query("venue_id"))
        : null;
      if (context.req.query("venue_id") && !venue) {
        return context.json({ error: "venue_not_found" }, 404);
      }

      const from = context.req.query("from");
      const to = context.req.query("to");
      const status = context.req.query("status");
      const entityType = context.req.query("entity_type");
      const userId = context.req.query("user_id");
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
        .selectFrom("audit_events")
        .leftJoin("users", "users.id", "audit_events.user_id");

      const applyFilters = (query: typeof base) => {
        query = query.where("audit_events.tenant_id", "=", auth.tenantId);
        if (venue) query = query.where("audit_events.venue_id", "=", venue.id);
        if (from) {
          query = query.where(
            "audit_events.created_at",
            ">=",
            `${from}T00:00:00.000Z`,
          );
        }
        if (to) {
          query = query.where(
            "audit_events.created_at",
            "<=",
            `${to}T23:59:59.999Z`,
          );
        }
        if (status === "success") {
          query = query.where("audit_events.success", "=", 1);
        } else if (status === "failed") {
          query = query.where("audit_events.success", "=", 0);
        }
        if (entityType) {
          query = query.where("audit_events.entity_type", "=", entityType);
        }
        if (userId) {
          query = query.where("audit_events.user_id", "=", userId);
        }
        if (search) {
          const term = `%${search}%`;
          query = query.where(sql<boolean>`(
            audit_events.path like ${term}
            or audit_events.action like ${term}
            or audit_events.details like ${term}
          )`);
        }
        return query;
      };
      const countRow = await applyFilters(base)
        .select((expression) => expression.fn.countAll().as("count"))
        .executeTakeFirst();
      const total = Number(countRow?.count ?? 0);
      const rows = await applyFilters(base)
        .selectAll("audit_events")
        .select("users.name as actor_name")
        .orderBy("audit_events.created_at", "desc")
        .limit(limit)
        .offset(offset)
        .execute();

      context.header("X-Total-Count", String(total));
      return context.json(
        rows.map((row) => ({
          ...row,
          success: row.success === 1,
        })),
      );
    },
  );
}
