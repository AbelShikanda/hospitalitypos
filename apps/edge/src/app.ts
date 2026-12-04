import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  createSessionToken,
  hashPin,
  hashSessionToken,
  normalizeRole,
  sessionExpiry,
  SESSION_COOKIE,
  verifyPin,
} from "@hpos/auth";
import {
  changePinSchema,
  createVenueSchema,
  pinLoginSchema,
} from "@hpos/contracts";
import type { Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { cors } from "hono/cors";
import {
  clearSessionCookie,
  getSessionToken,
  requireAuth,
  requireRole,
  setSessionCookie,
  type AppEnv,
} from "./auth.js";
import { auditMiddleware, registerAuditRoutes } from "./audit.js";
import { registerBookingApiRoutes } from "./booking-api.js";
import { registerFloorRoutes } from "./floor.js";
import { registerFeedbackRoutes } from "./feedback.js";
import { registerKdsRoutes } from "./kds.js";
import { registerMenuRoutes } from "./menu.js";
import { registerNotificationRoutes } from "./notifications.js";
import { registerOrderRoutes } from "./orders.js";
import { registerPaymentRoutes } from "./payments.js";
import { registerPrintRoutes } from "./print.js";
import { registerReportRoutes } from "./reports.js";
import { registerReservationRoutes } from "./reservations.js";
import { registerRoomRoutes } from "./rooms.js";
import { registerSettingsRoutes } from "./settings.js";
import { registerStaffRoutes } from "./staff.js";
import { registerShiftRoutes } from "./shifts.js";
import { registerStockRoutes } from "./stock.js";
import { registerEdgeSyncRoutes } from "./sync.js";
import {
  registerSystemRoutes,
  type LifecycleHooks,
} from "./system.js";
import {
  registerUpdateRoutes,
  UpdateService,
} from "./updates.js";

export interface EdgeAppOptions {
  db: Db;
  version?: string;
  webDist?: string | null;
  lifecycle?: LifecycleHooks;
  updates?: UpdateService;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function crossOrigin(context: Context): boolean {
  if (!MUTATING.has(context.req.method.toUpperCase())) return false;
  const origin = context.req.header("origin");
  if (!origin) return false;
  const cookie = getCookie(context, SESSION_COOKIE);
  if (!cookie) return false;
  const host = context.req.header("host");
  try {
    return !host || new URL(origin).host !== host;
  } catch {
    return true;
  }
}

const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_FAILURES = 5;
const loginFailures = new Map<string, { count: number; firstAt: number }>();

function loginKey(tenantId: string, userId: string): string {
  return `${tenantId}:${userId}`;
}

function isLoginBlocked(key: string, now: number): boolean {
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (now - entry.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(key: string, now: number): void {
  const entry = loginFailures.get(key);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.set(key, { count: 1, firstAt: now });
    return;
  }
  entry.count += 1;
}

async function resolveTenant(db: Db) {
  const configured = process.env.POS_TENANT_ID;
  if (configured) {
    return db
      .selectFrom("tenants")
      .selectAll()
      .where("id", "=", configured)
      .executeTakeFirst();
  }
  return db
    .selectFrom("tenants")
    .selectAll()
    .orderBy("created_at")
    .executeTakeFirst();
}

export function createEdgeApp({
  db,
  version = "0.0.0-dev",
  webDist,
  lifecycle = {
    restart: () => undefined,
    shutdown: () => undefined,
  },
  updates = new UpdateService({ currentVersion: version }),
}: EdgeAppOptions) {
  const app = new Hono<AppEnv>();
  const build = new Date().toISOString();

  app.use("/api/*", cors());
  app.use("/api/*", async (context, next) => {
    if (crossOrigin(context)) {
      return context.json({ error: "cross_origin" }, 403);
    }
    await next();
  });
  app.use("/api/*", auditMiddleware(db));

  app.get("/api/health", (context) =>
    context.json({ status: "ok", mode: "edge", version }),
  );

  app.get("/api/version", (context) =>
    context.json({ app: version, edge: version, schema: 25, build }),
  );

  app.get("/api/bootstrap", async (context) => {
    const tenant = await resolveTenant(db);
    if (!tenant) return context.json({ error: "no_tenant" }, 404);

    const venues = await db
      .selectFrom("venues")
      .selectAll()
      .where("tenant_id", "=", tenant.id)
      .orderBy("name")
      .execute();

    const staffRows = await db
      .selectFrom("users")
      .innerJoin("memberships", (join) =>
        join
          .onRef("memberships.user_id", "=", "users.id")
          .onRef("memberships.tenant_id", "=", "users.tenant_id"),
      )
      .select(["users.id", "users.name", "memberships.role"])
      .where("users.tenant_id", "=", tenant.id)
      .where("users.is_active", "=", 1)
      .orderBy("users.name")
      .execute();

    const staff = staffRows.flatMap((row) => {
      const role = normalizeRole(row.role);
      return role ? [{ id: row.id, name: row.name, role }] : [];
    });

    return context.json({ tenant, venues, staff });
  });

  app.post("/api/auth/pin", async (context) => {
    const body = await context.req.json().catch(() => null);
    const parsed = pinLoginSchema.safeParse(body);
    if (!parsed.success) {
      return context.json({ error: "invalid_input" }, 400);
    }

    const { tenant_id, user_id, pin, device_id } = parsed.data;
    const key = loginKey(tenant_id, user_id);
    const nowMs = Date.now();
    if (isLoginBlocked(key, nowMs)) {
      return context.json({ error: "too_many_attempts" }, 429);
    }

    const user = await db
      .selectFrom("users")
      .selectAll()
      .where("id", "=", user_id)
      .where("tenant_id", "=", tenant_id)
      .where("is_active", "=", 1)
      .executeTakeFirst();

    if (!user || !verifyPin(pin, user.pin_hash)) {
      recordLoginFailure(key, nowMs);
      return context.json({ error: "invalid_credentials" }, 401);
    }

    loginFailures.delete(key);

    const membership = await db
      .selectFrom("memberships")
      .select("role")
      .where("user_id", "=", user.id)
      .where("tenant_id", "=", tenant_id)
      .executeTakeFirst();

    const role = membership ? normalizeRole(membership.role) : null;
    if (!role) return context.json({ error: "forbidden" }, 403);

    const token = createSessionToken();
    const now = new Date().toISOString();
    const expiresAt = sessionExpiry();
    const sessionId = newId();

    await db
      .insertInto("sessions")
      .values({
        id: sessionId,
        tenant_id,
        user_id: user.id,
        token_hash: hashSessionToken(token),
        device_id: device_id ?? null,
        created_at: now,
        expires_at: expiresAt,
        revoked_at: null,
      })
      .execute();

    setSessionCookie(context, token, expiresAt);

    return context.json({
      session_id: sessionId,
      tenant_id,
      user_id: user.id,
      name: user.name,
      role,
      must_change_pin: user.must_change_pin === 1,
      expires_at: expiresAt,
    });
  });

  app.get("/api/auth/session", requireAuth(db), (context) => {
    const auth = context.get("auth");
    return context.json({
      session_id: auth.sessionId,
      tenant_id: auth.tenantId,
      user_id: auth.userId,
      name: auth.name,
      role: auth.role,
      must_change_pin: auth.mustChangePin,
      expires_at: auth.expiresAt,
    });
  });

  app.post("/api/auth/change-pin", requireAuth(db), async (context) => {
    const body = await context.req.json().catch(() => null);
    const parsed = changePinSchema.safeParse(body);
    if (!parsed.success) {
      return context.json({ error: "invalid_input" }, 400);
    }

    const auth = context.get("auth");
    const user = await db
      .selectFrom("users")
      .select(["pin_hash"])
      .where("id", "=", auth.userId)
      .where("tenant_id", "=", auth.tenantId)
      .where("is_active", "=", 1)
      .executeTakeFirst();
    if (!user || !verifyPin(parsed.data.current_pin, user.pin_hash)) {
      return context.json({ error: "invalid_pin" }, 401);
    }
    if (parsed.data.current_pin === parsed.data.new_pin) {
      return context.json({ error: "pin_unchanged" }, 400);
    }

    await db.transaction().execute(async (trx) => {
      await trx
        .updateTable("users")
        .set({
          pin_hash: hashPin(parsed.data.new_pin),
          must_change_pin: 0,
        })
        .where("id", "=", auth.userId)
        .where("tenant_id", "=", auth.tenantId)
        .execute();
      await trx
        .updateTable("sessions")
        .set({ revoked_at: new Date().toISOString() })
        .where("tenant_id", "=", auth.tenantId)
        .where("user_id", "=", auth.userId)
        .where("id", "!=", auth.sessionId)
        .execute();
    });

    return context.json({ changed: true });
  });

  app.post("/api/auth/logout", async (context) => {
    const token = getSessionToken(context);
    if (token) {
      await db
        .updateTable("sessions")
        .set({ revoked_at: new Date().toISOString() })
        .where("token_hash", "=", hashSessionToken(token))
        .execute();
    }
    clearSessionCookie(context);
    return context.body(null, 204);
  });

  app.get("/api/tenants", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const tenant = await db
      .selectFrom("tenants")
      .selectAll()
      .where("id", "=", auth.tenantId)
      .executeTakeFirst();
    return context.json(tenant ? [tenant] : []);
  });

  app.get("/api/venues", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venues = await db
      .selectFrom("venues")
      .selectAll()
      .where("tenant_id", "=", auth.tenantId)
      .orderBy("name")
      .execute();
    return context.json(venues);
  });

  app.post(
    "/api/venues",
    requireAuth(db),
    requireRole("owner", "manager"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = createVenueSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }

      const auth = context.get("auth");
      const venue = {
        id: newId(),
        tenant_id: auth.tenantId,
        name: parsed.data.name,
        created_at: new Date().toISOString(),
      };

      await db.insertInto("venues").values(venue).execute();
      return context.json(venue, 201);
    },
  );

  registerMenuRoutes(app, db);
  registerNotificationRoutes(app, db);
  registerFloorRoutes(app, db);
  registerSettingsRoutes(app, db);
  registerStaffRoutes(app, db);
  registerFeedbackRoutes(app, db);
  registerOrderRoutes(app, db);
  registerPrintRoutes(app, db);
  registerPaymentRoutes(app, db);
  registerKdsRoutes(app, db);
  registerShiftRoutes(app, db);
  registerStockRoutes(app, db);
  registerReportRoutes(app, db);
  registerReservationRoutes(app, db);
  registerRoomRoutes(app, db);
  registerAuditRoutes(app, db);
  registerBookingApiRoutes(app, db);
  registerEdgeSyncRoutes(app, db);
  registerSystemRoutes(app, db, lifecycle);
  registerUpdateRoutes(app, db, updates);

  if (webDist !== null) {
    const dist =
      webDist ?? fileURLToPath(new URL("../../web/dist", import.meta.url));

    app.use("/*", async (context, next) => {
      await next();
      const path = context.req.path;
      context.header(
        "Cache-Control",
        path.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache, no-store, must-revalidate",
      );
    });

    app.use("/*", serveStatic({ root: dist }));

    app.get("*", async (context) => {
      if (context.req.path.startsWith("/api/")) {
        return context.json({ error: "not_found" }, 404);
      }
      try {
        const html = await readFile(join(dist, "index.html"), "utf8");
        return context.html(html);
      } catch {
        return context.text(
          "Web build not found. Run: pnpm --filter @hpos/web build",
          503,
        );
      }
    });
  }

  return app;
}
