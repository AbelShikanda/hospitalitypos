import type { Role } from "@hpos/auth";
import type { Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Hono } from "hono";
import { requireAuth, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";
import {
  publishNotification,
  subscribeNotifications,
  type NotificationPayload,
} from "./events.js";

export interface NotifyInput {
  tenantId: string;
  venueId: string;
  roles: readonly Role[];
  type: string;
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: string | null;
  view?: string | null;
}

export async function notifyRoles(
  db: Db,
  input: NotifyInput,
): Promise<void> {
  const roles = [...new Set(input.roles)];
  if (!roles.length) return;

  const users = await db
    .selectFrom("users")
    .innerJoin("memberships", (join) =>
      join
        .onRef("memberships.user_id", "=", "users.id")
        .onRef("memberships.tenant_id", "=", "users.tenant_id"),
    )
    .select("users.id")
    .where("users.tenant_id", "=", input.tenantId)
    .where("users.is_active", "=", 1)
    .where("memberships.role", "in", roles)
    .execute();
  if (!users.length) return;

  const now = new Date().toISOString();
  const rows = users.map((user) => ({
    id: newId(),
    tenant_id: input.tenantId,
    venue_id: input.venueId,
    user_id: user.id,
    type: input.type,
    title: input.title,
    body: input.body,
    entity_type: input.entityType ?? null,
    entity_id: input.entityId ?? null,
    view: input.view ?? null,
    read_at: null,
    created_at: now,
  }));

  await db.insertInto("notifications").values(rows).execute();
  for (const row of rows) {
    const notification: NotificationPayload = {
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      view: row.view,
      read_at: row.read_at,
      created_at: row.created_at,
    };
    publishNotification({
      type: "notification",
      userId: row.user_id,
      venueId: row.venue_id,
      notification,
      at: now,
    });
  }
}

export function registerNotificationRoutes(app: Hono<AppEnv>, db: Db) {
  app.get("/api/notifications", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venue = await resolveVenue(
      db,
      auth.tenantId,
      context.req.query("venue_id"),
    );
    if (!venue) return context.json({ error: "venue_not_found" }, 404);

    const limit = Math.min(
      100,
      Math.max(1, Number(context.req.query("limit") || 50)),
    );
    const unreadOnly = context.req.query("unread_only") === "true";
    let query = db
      .selectFrom("notifications")
      .selectAll()
      .where("tenant_id", "=", auth.tenantId)
      .where("venue_id", "=", venue.id)
      .where("user_id", "=", auth.userId);
    if (unreadOnly) query = query.where("read_at", "is", null);

    const [notifications, unread] = await Promise.all([
      query.orderBy("created_at", "desc").limit(limit).execute(),
      db
        .selectFrom("notifications")
        .select((expression) => expression.fn.countAll().as("count"))
        .where("tenant_id", "=", auth.tenantId)
        .where("venue_id", "=", venue.id)
        .where("user_id", "=", auth.userId)
        .where("read_at", "is", null)
        .executeTakeFirst(),
    ]);

    return context.json({
      notifications,
      unread_count: Number(unread?.count ?? 0),
    });
  });

  app.post("/api/notifications/read-all", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venue = await resolveVenue(
      db,
      auth.tenantId,
      context.req.query("venue_id"),
    );
    if (!venue) return context.json({ error: "venue_not_found" }, 404);
    await db
      .updateTable("notifications")
      .set({ read_at: new Date().toISOString() })
      .where("tenant_id", "=", auth.tenantId)
      .where("venue_id", "=", venue.id)
      .where("user_id", "=", auth.userId)
      .where("read_at", "is", null)
      .execute();
    return context.json({ read: true });
  });

  app.post("/api/notifications/:id/read", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    await db
      .updateTable("notifications")
      .set({ read_at: new Date().toISOString() })
      .where("id", "=", context.req.param("id"))
      .where("tenant_id", "=", auth.tenantId)
      .where("user_id", "=", auth.userId)
      .execute();
    return context.json({ read: true });
  });

  app.get("/api/notifications/events", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venue = await resolveVenue(
      db,
      auth.tenantId,
      context.req.query("venue_id"),
    );
    if (!venue) return context.json({ error: "venue_not_found" }, 404);

    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("event: connected\ndata: {}\n\n"));
        const unsubscribe = subscribeNotifications((event) => {
          if (event.userId !== auth.userId) return;
          if (event.venueId !== venue.id) return;
          controller.enqueue(
            encoder.encode(
              `event: notification\ndata: ${JSON.stringify(event.notification)}\n\n`,
            ),
          );
        });
        const heartbeat = setInterval(() => {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        }, 20000);
        cleanup = () => {
          unsubscribe();
          clearInterval(heartbeat);
        };
      },
      cancel() {
        cleanup();
      },
    });

    context.header("Content-Type", "text/event-stream");
    context.header("Cache-Control", "no-cache");
    context.header("Connection", "keep-alive");
    return context.body(stream);
  });
}
