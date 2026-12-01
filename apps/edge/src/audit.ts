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

const ENTITY_TYPES: Record<string, string> = {
  orders: "order",
  bookings: "booking",
  "booking-channels": "booking_channel",
  "room-types": "room_type",
  rooms: "room",
  floor: "table",
  menu: "menu",
  staff: "staff",
  shifts: "shift",
  stock: "stock",
  settings: "settings",
  payments: "payment",
  feedback: "feedback",
  system: "system",
};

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

function entityFromPath(path: string) {
  const [, , first, second] = path.split("/");
  const entityType = first ? (ENTITY_TYPES[first] ?? first.replace(/s$/, "")) : null;
  const entityId =
    second && /^[0-9A-Za-z]{20,40}$/.test(second) ? second : null;
  return { entityType, entityId };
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

    await next();

    try {
      const auth = context.get("auth");
      if (!auth) return;
      const body = parseBody(bodyText);
      const venueId =
        stringValue(body?.venue_id) ?? stringValue(context.req.query("venue_id"));
      const { entityType, entityId: pathEntityId } = entityFromPath(path);
      const entityId =
        pathEntityId ??
        stringValue(body?.id) ??
        stringValue(body?.order_id) ??
        stringValue(body?.booking_id) ??
        stringValue(body?.reservation_id);
      const statusCode = context.res.status;
      const success = statusCode >= 200 && statusCode < 400;
      const details = bodyText
        ? JSON.stringify({
            query: Object.fromEntries(new URL(context.req.url).searchParams),
            body: redact(body ?? bodyText),
          })
        : null;
      const createdAt = new Date().toISOString();
      const safeDetails =
        details && details.length > 16_000
          ? JSON.stringify({ truncated: true, status: statusCode })
          : details;

      await db
        .insertInto("audit_events")
        .values({
          id: newId(),
          tenant_id: auth.tenantId,
          venue_id: venueId,
          user_id: auth.userId,
          method,
          path,
          action: `${method} ${path}`,
          entity_type: entityType,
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
