import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashPin } from "@hpos/auth";
import { createDb, migrate, type Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import { describe, expect, it } from "vitest";
import { createEdgeApp, type EdgeAppOptions } from "./app.js";
import { isWithinWindow, UpdateService } from "./updates.js";

async function makeDb(): Promise<Db> {
  const db = createDb({ dialect: "sqlite", url: ":memory:" });
  await migrate(db);
  return db;
}

interface Fixture {
  tenantId: string;
  userId: string;
  venueId: string;
  role: string;
}

async function addTenant(
  db: Db,
  name: string,
  role = "owner",
  pin = "1234",
): Promise<Fixture> {
  const now = new Date().toISOString();
  const tenantId = newId();
  const userId = newId();
  const venueId = newId();

  await db
    .insertInto("tenants")
    .values({ id: tenantId, name, created_at: now })
    .execute();
  await db
    .insertInto("venues")
    .values({
      id: venueId,
      tenant_id: tenantId,
      name: `${name} Main`,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("users")
    .values({
      id: userId,
      tenant_id: tenantId,
      name: `${name} User`,
      pin_hash: hashPin(pin),
      is_active: 1,
      must_change_pin: 0,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("memberships")
    .values({
      id: newId(),
      tenant_id: tenantId,
      user_id: userId,
      role,
      created_at: now,
    })
    .execute();

  return { tenantId, userId, venueId, role };
}

interface MenuFixture {
  categoryId: string;
  itemId: string;
  starterItemId: string;
  groupId: string;
  modifierId: string;
  areaId: string;
  tableId: string;
  secondTableId: string;
}

async function addMenu(db: Db, fixture: Fixture): Promise<MenuFixture> {
  const now = new Date().toISOString();
  const categoryId = newId();
  const itemId = newId();
  const starterItemId = newId();
  const groupId = newId();
  const modifierId = newId();
  const areaId = newId();
  const tableId = newId();
  const secondTableId = newId();

  await db
    .insertInto("menu_categories")
    .values({
      id: categoryId,
      tenant_id: fixture.tenantId,
      name: "Mains",
      sort_order: 0,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("menu_items")
    .values({
      id: itemId,
      tenant_id: fixture.tenantId,
      category_id: categoryId,
      name: "Nyama Choma",
      description: null,
      price_minor: 95000,
      tax_rate: 16,
      course: "main",
      station_id: null,
      is_available: 1,
      sort_order: 0,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("menu_items")
    .values({
      id: starterItemId,
      tenant_id: fixture.tenantId,
      category_id: categoryId,
      name: "Samosa",
      description: null,
      price_minor: 25000,
      tax_rate: 16,
      course: "starter",
      station_id: null,
      is_available: 1,
      sort_order: 1,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("modifier_groups")
    .values({
      id: groupId,
      tenant_id: fixture.tenantId,
      name: "Portion",
      min_select: 1,
      max_select: 1,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("modifiers")
    .values({
      id: modifierId,
      tenant_id: fixture.tenantId,
      group_id: groupId,
      name: "Large",
      price_delta_minor: 20000,
      sort_order: 0,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("menu_item_modifier_groups")
    .values({
      id: newId(),
      tenant_id: fixture.tenantId,
      item_id: itemId,
      group_id: groupId,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("areas")
    .values({
      id: areaId,
      tenant_id: fixture.tenantId,
      venue_id: fixture.venueId,
      name: "Main Hall",
      sort_order: 0,
      created_at: now,
    })
    .execute();
  await db
    .insertInto("dining_tables")
    .values({
      id: tableId,
      tenant_id: fixture.tenantId,
      venue_id: fixture.venueId,
      area_id: areaId,
      name: "T1",
      seats: 4,
      status: "free",
      created_at: now,
    })
    .execute();
  await db
    .insertInto("dining_tables")
    .values({
      id: secondTableId,
      tenant_id: fixture.tenantId,
      venue_id: fixture.venueId,
      area_id: areaId,
      name: "T2",
      seats: 2,
      status: "free",
      created_at: now,
    })
    .execute();

  return {
    categoryId,
    itemId,
    starterItemId,
    groupId,
    modifierId,
    areaId,
    tableId,
    secondTableId,
  };
}

function appFor(db: Db, options: Partial<EdgeAppOptions> = {}) {
  return createEdgeApp({ db, version: "test", webDist: null, ...options });
}

async function login(
  app: ReturnType<typeof appFor>,
  fixture: Fixture,
  pin = "1234",
  options: { autoShift?: boolean } = {},
) {
  const response = await app.request("/api/auth/pin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      tenant_id: fixture.tenantId,
      user_id: fixture.userId,
      pin,
    }),
  });

  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = setCookie.match(/hpos_session=([^;]+)/);
  const cookie = match ? `hpos_session=${match[1]}` : "";
  if (
    response.ok &&
    cookie &&
    fixture.role !== "owner" &&
    options.autoShift !== false
  ) {
    await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ venue_id: fixture.venueId }),
    });
  }
  return { response, cookie };
}

describe("edge app auth and tenant isolation", () => {
  it("reports health without auth", async () => {
    const app = appFor(await makeDb());
    const response = await app.request("/api/health");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      mode: "edge",
    });
  });

  it("bootstraps the local tenant and staff", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);

    const response = await app.request("/api/bootstrap");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      tenant: { id: string };
      venues: Array<{ id: string }>;
      staff: Array<{ id: string; role: string }>;
    };

    expect(body.tenant.id).toBe(fixture.tenantId);
    expect(body.venues.map((venue) => venue.id)).toEqual([fixture.venueId]);
    expect(body.staff).toEqual([
      { id: fixture.userId, name: "Alpha User", role: "owner" },
    ]);
  });

  it("rejects unauthenticated venue access", async () => {
    const app = appFor(await makeDb());
    const response = await app.request("/api/venues");
    expect(response.status).toBe(401);
  });

  it("rejects a wrong PIN", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const { response, cookie } = await login(appFor(db), fixture, "9999");
    expect(response.status).toBe(401);
    expect(cookie).toBe("");
  });

  it("creates a revocable session on PIN login", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const { response, cookie } = await login(app, fixture);

    expect(response.status).toBe(200);
    expect(cookie).not.toBe("");

    const session = await app.request("/api/auth/session", {
      headers: { cookie },
    });
    expect(session.status).toBe(200);
    await expect(session.json()).resolves.toMatchObject({
      tenant_id: fixture.tenantId,
      user_id: fixture.userId,
      role: "owner",
    });

    const logout = await app.request("/api/auth/logout", {
      method: "POST",
      headers: { cookie },
    });
    expect(logout.status).toBe(204);

    const after = await app.request("/api/auth/session", {
      headers: { cookie },
    });
    expect(after.status).toBe(401);
  });

  it("returns only the session tenant's venues", async () => {
    const db = await makeDb();
    const alpha = await addTenant(db, "Alpha");
    const beta = await addTenant(db, "Beta");
    const app = appFor(db);
    const { cookie } = await login(app, alpha);

    const response = await app.request("/api/venues", {
      headers: { cookie },
    });
    expect(response.status).toBe(200);

    const venues = (await response.json()) as Array<{
      id: string;
      tenant_id: string;
    }>;
    expect(venues).toHaveLength(1);
    expect(venues[0]?.tenant_id).toBe(alpha.tenantId);
    expect(venues.map((venue) => venue.id)).not.toContain(beta.venueId);
  });

  it("refuses to log a user into another tenant", async () => {
    const db = await makeDb();
    const alpha = await addTenant(db, "Alpha");
    const beta = await addTenant(db, "Beta");
    const app = appFor(db);

    const response = await app.request("/api/auth/pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tenant_id: beta.tenantId,
        user_id: alpha.userId,
        pin: "1234",
      }),
    });

    expect(response.status).toBe(401);
  });

  it("enforces roles for venue creation", async () => {
    const db = await makeDb();
    const waiter = await addTenant(db, "Alpha", "waiter");
    const app = appFor(db);
    const { cookie } = await login(app, waiter);

    const denied = await app.request("/api/venues", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "New Venue" }),
    });
    expect(denied.status).toBe(403);

    const owner = await addTenant(db, "Beta", "owner");
    const ownerLogin = await login(app, owner);
    const created = await app.request("/api/venues", {
      method: "POST",
      headers: {
        cookie: ownerLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "New Venue" }),
    });

    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toMatchObject({
      tenant_id: owner.tenantId,
      name: "New Venue",
    });
  });
});

describe("menu, floor and orders", () => {
  it("serves the venue menu and floor plan", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const menuResponse = await app.request(
      `/api/menu?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    expect(menuResponse.status).toBe(200);
    const menuBody = (await menuResponse.json()) as {
      venue_id: string;
      categories: Array<{
        name: string;
        items: Array<{
          id: string;
          name: string;
          price_minor: number;
          course: string;
          is_available: boolean;
          modifier_groups: Array<{
            modifiers: Array<{
              id: string;
              name: string;
              price_delta_minor: number;
            }>;
          }>;
        }>;
      }>;
    };

    expect(menuBody.venue_id).toBe(fixture.venueId);
    expect(menuBody.categories[0]?.items[0]).toMatchObject({
      id: menu.itemId,
      name: "Nyama Choma",
      price_minor: 95000,
      course: "main",
      is_available: true,
    });
    expect(
      menuBody.categories[0]?.items[0]?.modifier_groups[0]?.modifiers[0],
    ).toMatchObject({
      id: menu.modifierId,
      name: "Large",
      price_delta_minor: 20000,
    });

    const floorResponse = await app.request(
      `/api/floor?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    expect(floorResponse.status).toBe(200);
    const floorBody = (await floorResponse.json()) as {
      areas: Array<{
        name: string;
        tables: Array<{
          id: string;
          name: string;
          seats: number;
          status: string;
        }>;
      }>;
    };
    expect(floorBody.areas[0]?.tables[0]).toMatchObject({
      id: menu.tableId,
      name: "T1",
      seats: 4,
      status: "free",
    });
  });

  it("opens an order, prices modifiers, sends it and frees the table", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const missingModifier = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [{ item_id: menu.itemId, quantity: 2 }],
      }),
    });
    expect(missingModifier.status).toBe(400);
    await expect(missingModifier.json()).resolves.toMatchObject({
      error: "modifier_required",
    });

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 2,
            seat: 2,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);

    const order = (await created.json()) as {
      id: string;
      number: string;
      status: string;
      subtotal_minor: number;
      tax_minor: number;
      total_minor: number;
      table_id: string;
      items: Array<{
        unit_price_minor: number;
        quantity: number;
        seat: number | null;
        line_total_minor: number;
        modifiers: Array<{ name: string; price_delta_minor: number }>;
      }>;
    };

    expect(order).toMatchObject({
      number: "#0001",
      status: "open",
      subtotal_minor: 198276,
      tax_minor: 31724,
      total_minor: 230000,
      table_id: menu.tableId,
    });
    expect(order.items[0]).toMatchObject({
      unit_price_minor: 95000,
      quantity: 2,
      course: "main",
      seat: 2,
      line_total_minor: 230000,
    });
    expect(order.items[0]?.modifiers[0]).toMatchObject({
      name: "Large",
      price_delta_minor: 20000,
    });

    const floor = await app.request(`/api/floor?venue_id=${fixture.venueId}`, {
      headers: { cookie },
    });
    const floorBody = (await floor.json()) as {
      areas: Array<{ tables: Array<{ id: string; status: string }> }>;
    };
    expect(
      floorBody.areas[0]?.tables.find((table) => table.id === menu.tableId),
    ).toMatchObject({ status: "occupied" });

    const list = await app.request(
      `/api/orders?venue_id=${fixture.venueId}&status=open`,
      { headers: { cookie } },
    );
    const orders = (await list.json()) as Array<{
      id: string;
      table_name: string;
      total_minor: number;
    }>;
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      id: order.id,
      table_name: "T1",
      total_minor: 230000,
    });

    const sent = await app.request(`/api/orders/${order.id}/send`, {
      method: "POST",
      headers: { cookie },
    });
    expect(sent.status).toBe(200);
    await expect(sent.json()).resolves.toMatchObject({ status: "sent" });

    const closed = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "closed" }),
    });
    expect(closed.status).toBe(409);

    for (const status of ["preparing", "ready", "served", "closed"]) {
      const response = await app.request(`/api/orders/${order.id}/status`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      expect(response.status).toBe(200);
    }

    const after = await app.request(`/api/floor?venue_id=${fixture.venueId}`, {
      headers: { cookie },
    });
    const afterBody = (await after.json()) as {
      areas: Array<{ tables: Array<{ id: string; status: string }> }>;
    };
    expect(
      afterBody.areas[0]?.tables.find((table) => table.id === menu.tableId),
    ).toMatchObject({ status: "free" });
  });

  it("replays order creation and transitions safely with an idempotency key", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const payload = {
      venue_id: fixture.venueId,
      table_id: menu.tableId,
      idempotency_key: "order-key-0001",
      items: [
        {
          item_id: menu.itemId,
          quantity: 1,
          modifier_ids: [menu.modifierId],
        },
      ],
    };

    const first = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);
    const firstOrder = (await first.json()) as { id: string };

    const replay = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    const replayOrder = (await replay.json()) as { id: string };
    expect(replayOrder.id).toBe(firstOrder.id);

    const list = await app.request(
      `/api/orders?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const orders = (await list.json()) as Array<{ id: string }>;
    expect(orders).toHaveLength(1);

    const sent = await app.request(`/api/orders/${firstOrder.id}/send`, {
      method: "POST",
      headers: { cookie },
    });
    expect(sent.status).toBe(200);

    const sentAgain = await app.request(`/api/orders/${firstOrder.id}/send`, {
      method: "POST",
      headers: { cookie },
    });
    expect(sentAgain.status).toBe(200);

    const preparing = await app.request(
      `/api/orders/${firstOrder.id}/status`,
      {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ status: "preparing" }),
      },
    );
    expect(preparing.status).toBe(200);

    const preparingAgain = await app.request(
      `/api/orders/${firstOrder.id}/status`,
      {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ status: "preparing" }),
      },
    );
    expect(preparingAgain.status).toBe(200);
  });

  it("accepts a client order id and combined create-and-send request", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);
    const clientId = newId();

    const payload = {
      id: clientId,
      venue_id: fixture.venueId,
      table_id: menu.tableId,
      idempotency_key: "queued-order-0001",
      send: true,
      course: "starter",
      items: [
        { item_id: menu.starterItemId, quantity: 1 },
        {
          item_id: menu.itemId,
          quantity: 1,
          modifier_ids: [menu.modifierId],
        },
      ],
    };

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as {
      id: string;
      status: string;
      items: Array<{ course: string; status: string }>;
    };
    expect(order.id).toBe(clientId);
    expect(order.status).toBe("sent");
    expect(
      order.items.find((item) => item.course === "starter")?.status,
    ).toBe("sent");
    expect(
      order.items.find((item) => item.course === "main")?.status,
    ).toBe("pending");

    const replay = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ id: clientId });
  });

  it("fires only the selected course and then the remaining items", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          { item_id: menu.starterItemId, quantity: 1 },
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as {
      id: string;
      items: Array<{ id: string; course: string; status: string }>;
    };

    const starter = await app.request(`/api/orders/${order.id}/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ course: "starter" }),
    });
    expect(starter.status).toBe(200);
    const afterStarter = (await starter.json()) as {
      status: string;
      items: Array<{ course: string; status: string }>;
    };
    expect(afterStarter.status).toBe("sent");
    expect(
      afterStarter.items.find((item) => item.course === "starter")?.status,
    ).toBe("sent");
    expect(
      afterStarter.items.find((item) => item.course === "main")?.status,
    ).toBe("pending");

    const main = await app.request(`/api/orders/${order.id}/send`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ course: "main" }),
    });
    expect(main.status).toBe(200);
    const afterMain = (await main.json()) as {
      items: Array<{ status: string }>;
    };
    expect(afterMain.items.every((item) => item.status === "sent")).toBe(true);
  });

  it("reopens a sent tab, appends a round and sends only new items", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 2,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const sent = await app.request(`/api/orders/${order.id}/send`, {
      method: "POST",
      headers: { cookie },
    });
    expect(sent.status).toBe(200);

    const appendPayload = {
      idempotency_key: "append-key-0001",
      notes: "Bring extra napkins",
      items: [
        {
          item_id: menu.itemId,
          quantity: 1,
          modifier_ids: [menu.modifierId],
        },
      ],
    };

    const appended = await app.request(`/api/orders/${order.id}/items`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(appendPayload),
    });
    expect(appended.status).toBe(201);

    const appendedOrder = (await appended.json()) as {
      status: string;
      notes: string;
      subtotal_minor: number;
      tax_minor: number;
      total_minor: number;
      items: Array<{ status: string }>;
    };
    expect(appendedOrder).toMatchObject({
      status: "sent",
      notes: "Bring extra napkins",
      subtotal_minor: 297414,
      tax_minor: 47586,
      total_minor: 345000,
    });
    expect(appendedOrder.items.map((item) => item.status)).toEqual([
      "sent",
      "pending",
    ]);

    const replay = await app.request(`/api/orders/${order.id}/items`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(appendPayload),
    });
    expect(replay.status).toBe(200);
    const replayOrder = (await replay.json()) as { items: Array<unknown> };
    expect(replayOrder.items).toHaveLength(2);

    const sentRound = await app.request(`/api/orders/${order.id}/send`, {
      method: "POST",
      headers: { cookie },
    });
    expect(sentRound.status).toBe(200);
    const sentOrder = (await sentRound.json()) as {
      status: string;
      items: Array<{ status: string }>;
    };
    expect(sentOrder.status).toBe("sent");
    expect(sentOrder.items.every((item) => item.status === "sent")).toBe(true);
  });

  it("moves an order to a free table and frees the old table", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const movePayload = {
      table_id: menu.secondTableId,
      idempotency_key: "move-key-0001",
    };
    const moved = await app.request(`/api/orders/${order.id}/move`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(movePayload),
    });
    expect(moved.status).toBe(200);
    await expect(moved.json()).resolves.toMatchObject({
      table_id: menu.secondTableId,
    });

    const floor = await app.request(`/api/floor?venue_id=${fixture.venueId}`, {
      headers: { cookie },
    });
    const floorBody = (await floor.json()) as {
      areas: Array<{ tables: Array<{ id: string; status: string }> }>;
    };
    const tables = floorBody.areas[0]?.tables ?? [];
    expect(tables.find((table) => table.id === menu.tableId)?.status).toBe(
      "free",
    );
    expect(tables.find((table) => table.id === menu.secondTableId)?.status).toBe(
      "occupied",
    );

    const replay = await app.request(`/api/orders/${order.id}/move`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(movePayload),
    });
    expect(replay.status).toBe(200);
  });

  it("merges two tabs and frees the source table", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    async function createOrder(tableId: string) {
      const response = await app.request("/api/orders", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          venue_id: fixture.venueId,
          table_id: tableId,
          items: [
            {
              item_id: menu.itemId,
              quantity: 1,
              modifier_ids: [menu.modifierId],
            },
          ],
        }),
      });
      expect(response.status).toBe(201);
      return (await response.json()) as { id: string };
    }

    const source = await createOrder(menu.tableId);
    const target = await createOrder(menu.secondTableId);

    const mergePayload = {
      target_order_id: target.id,
      idempotency_key: "merge-key-0001",
    };
    const merged = await app.request(`/api/orders/${source.id}/merge`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(mergePayload),
    });
    expect(merged.status).toBe(200);
    const mergedOrder = (await merged.json()) as {
      id: string;
      total_minor: number;
      items: Array<unknown>;
    };
    expect(mergedOrder).toMatchObject({
      id: target.id,
      total_minor: 230000,
    });
    expect(mergedOrder.items).toHaveLength(2);

    const sourceAfter = await app.request(`/api/orders/${source.id}`, {
      headers: { cookie },
    });
    await expect(sourceAfter.json()).resolves.toMatchObject({ status: "closed" });

    const floor = await app.request(`/api/floor?venue_id=${fixture.venueId}`, {
      headers: { cookie },
    });
    const floorBody = (await floor.json()) as {
      areas: Array<{ tables: Array<{ id: string; status: string }> }>;
    };
    const tables = floorBody.areas[0]?.tables ?? [];
    expect(tables.find((table) => table.id === menu.tableId)?.status).toBe(
      "free",
    );
    expect(tables.find((table) => table.id === menu.secondTableId)?.status).toBe(
      "occupied",
    );

    const replay = await app.request(`/api/orders/${source.id}/merge`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(mergePayload),
    });
    expect(replay.status).toBe(200);
  });

  it("queues a receipt print job once for a given idempotency key", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const payload = {
      order_id: order.id,
      discount_percent: 10,
      tip_minor: 5000,
      kick_drawer: true,
      idempotency_key: "print-key-0001",
    };

    const first = await app.request("/api/print/receipt", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);
    const job = (await first.json()) as { id: string };

    const replay = await app.request("/api/print/receipt", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ id: job.id });

    const jobs = await app.request(
      `/api/print/jobs?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const jobList = (await jobs.json()) as Array<{ id: string }>;
    expect(jobList).toHaveLength(1);
  });

  it("records payments with idempotency, confirmation and reversal", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const cashPayload = {
      order_id: order.id,
      method: "cash",
      amount_minor: 50000,
      idempotency_key: "cash-payment-001",
    };
    const cash = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(cashPayload),
    });
    expect(cash.status).toBe(201);
    const cashPayment = (await cash.json()) as { id: string; status: string };
    expect(cashPayment.status).toBe("confirmed");

    const replay = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(cashPayload),
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ id: cashPayment.id });

    const manual = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "mpesa_manual",
        amount_minor: 50000,
        idempotency_key: "mpesa-payment-001",
        mpesa: { reference: "ABC123XYZ" },
      }),
    });
    expect(manual.status).toBe(201);
    const manualPayment = (await manual.json()) as { id: string; status: string };
    expect(manualPayment.status).toBe("pending");

    const pending = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "mpesa_manual",
        amount_minor: 10000,
        idempotency_key: "mpesa-payment-cancel",
        mpesa: { reference: "CANCEL123" },
      }),
    });
    expect(pending.status).toBe(201);
    const pendingPayment = (await pending.json()) as { id: string };

    const cancelled = await app.request(
      `/api/payments/${pendingPayment.id}/cancel`,
      { method: "POST", headers: { cookie } },
    );
    expect(cancelled.status).toBe(200);
    await expect(cancelled.json()).resolves.toMatchObject({
      status: "cancelled",
    });

    const confirmed = await app.request(
      `/api/payments/${manualPayment.id}/confirm`,
      { method: "POST", headers: { cookie } },
    );
    expect(confirmed.status).toBe(200);
    await expect(confirmed.json()).resolves.toMatchObject({
      status: "confirmed",
    });

    const reversed = await app.request(
      `/api/payments/${manualPayment.id}/reverse`,
      {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Customer disputed the code" }),
      },
    );
    expect(reversed.status).toBe(200);
    await expect(reversed.json()).resolves.toMatchObject({
      status: "reversed",
    });

    const report = await app.request(
      `/api/payments/reconciliation?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const rows = (await report.json()) as Array<{
      method: string;
      captured_minor: number;
      reversed_minor: number;
    }>;
    expect(rows.find((row) => row.method === "cash")).toMatchObject({
      captured_minor: 50000,
    });
    expect(rows.find((row) => row.method === "mpesa_manual")).toMatchObject({
      reversed_minor: 50000,
    });
  });

  it("confirms an STK payment from an idempotent Daraja callback", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const payment = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "mpesa_stk",
        amount_minor: 50000,
        idempotency_key: "stk-payment-001",
        mpesa: { phone: "0712345678" },
      }),
    });
    expect(payment.status).toBe(201);
    const stkPayment = (await payment.json()) as { id: string; status: string };
    expect(stkPayment.status).toBe("pending");

    await db
      .updateTable("payments")
      .set({
        provider_ref: "ws_CO_test",
        details: JSON.stringify({ checkout_request_id: "ws_CO_test" }),
      })
      .where("id", "=", stkPayment.id)
      .execute();

    const callbackBody = {
      Body: {
        stkCallback: {
          CheckoutRequestID: "ws_CO_test",
          ResultCode: 0,
          ResultDesc: "Success",
          TransactionID: "MPESA123",
        },
      },
    };
    const callback = await app.request("/api/payments/mpesa/callback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(callbackBody),
    });
    expect(callback.status).toBe(200);

    const after = await app.request(`/api/payments?order_id=${order.id}`, {
      headers: { cookie },
    });
    const rows = (await after.json()) as Array<{
      id: string;
      status: string;
      provider_ref: string;
    }>;
    expect(rows[0]).toMatchObject({
      id: stkPayment.id,
      status: "confirmed",
      provider_ref: "MPESA123",
    });

    const replay = await app.request("/api/payments/mpesa/callback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(callbackBody),
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ duplicate: true });
  });

  it("routes tickets to a station and reprints them", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const stationResponse = await app.request("/api/stations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Grill",
        type: "kitchen",
      }),
    });
    expect(stationResponse.status).toBe(201);
    const station = (await stationResponse.json()) as { id: string };

    const assigned = await app.request(
      `/api/menu/items/${menu.itemId}/station`,
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ station_id: station.id }),
      },
    );
    expect(assigned.status).toBe(200);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const tickets = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}&station_id=${station.id}`,
      { headers: { cookie } },
    );
    const rows = (await tickets.json()) as Array<{
      id: string;
      items: Array<{ station_id: string | null }>;
    }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(order.id);
    expect(rows[0]?.items[0]?.station_id).toBe(station.id);

    const printed = await app.request("/api/print/kitchen", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        station_id: station.id,
        idempotency_key: "kitchen-print-001",
      }),
    });
    expect(printed.status).toBe(201);
    await expect(printed.json()).resolves.toMatchObject({ type: "kitchen" });
  });

  it("enforces role checks for discounts and order close", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha", "waiter");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const discount = await app.request(`/api/orders/${order.id}/discount`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        discount_minor: 5000,
        reason: "Regular customer",
      }),
    });
    expect(discount.status).toBe(403);

    const closed = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "closed" }),
    });
    expect(closed.status).toBe(403);
  });

  it("tracks shifts with a Z-report and CSV export", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha", "manager");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture, "1234", { autoShift: false });

    const clockIn = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        starting_cash_minor: 10000,
      }),
    });
    expect(clockIn.status).toBe(201);
    const shift = (await clockIn.json()) as { id: string };

    const duplicate = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ venue_id: fixture.venueId }),
    });
    expect(duplicate.status).toBe(409);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const payment = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "cash",
        amount_minor: 1000,
        idempotency_key: "shift-cash-001",
      }),
    });
    expect(payment.status).toBe(201);

    const clockOut = await app.request(`/api/shifts/${shift.id}/clock-out`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ counted_cash_minor: 11000 }),
    });
    expect(clockOut.status).toBe(200);

    const reportResponse = await app.request(`/api/shifts/${shift.id}/report`, {
      headers: { cookie },
    });
    expect(reportResponse.status).toBe(200);
    const report = (await reportResponse.json()) as {
      sales: { orders: number };
      cash: { expected_minor: number; variance_minor: number };
    };
    expect(report.sales.orders).toBe(1);
    expect(report.cash.expected_minor).toBe(1000);
    expect(report.cash.variance_minor).toBe(10000);

    const history = await app.request(
      `/api/shifts?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    await expect(history.json()).resolves.toEqual([
      expect.objectContaining({
        user_name: "Alpha User",
        user_role: "manager",
      }),
    ]);

    const csv = await app.request(`/api/shifts/${shift.id}/export`, {
      headers: { cookie },
    });
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain("cash");
  });

  it("depletes stock on sale and restores it on void", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const stockResponse = await app.request("/api/stock", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Beef",
        unit: "g",
        quantity: 10,
        par_level: 5,
      }),
    });
    expect(stockResponse.status).toBe(201);
    const stock = (await stockResponse.json()) as { id: string };

    const recipe = await app.request("/api/recipes", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        menu_item_id: menu.itemId,
        stock_item_id: stock.id,
        quantity: 2,
      }),
    });
    expect(recipe.status).toBe(201);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 2,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const afterSale = await app.request(
      `/api/stock?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const items = (await afterSale.json()) as Array<{
      id: string;
      quantity: number;
    }>;
    expect(items.find((item) => item.id === stock.id)?.quantity).toBe(6);

    const voided = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "voided", reason: "Customer cancelled" }),
    });
    expect(voided.status).toBe(200);

    const afterVoid = await app.request(
      `/api/stock?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const restored = (await afterVoid.json()) as Array<{
      id: string;
      quantity: number;
    }>;
    expect(restored.find((item) => item.id === stock.id)?.quantity).toBe(10);

    const counted = await app.request(`/api/stock/${stock.id}/count`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ counted_quantity: 4, reason: "Weekly count" }),
    });
    expect(counted.status).toBe(200);
    await expect(counted.json()).resolves.toMatchObject({ quantity: 4 });

    const alerts = await app.request(
      `/api/stock/alerts?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const alertRows = (await alerts.json()) as Array<{ id: string }>;
    expect(alertRows).toHaveLength(1);
    expect(alertRows[0]?.id).toBe(stock.id);

    const supplier = await app.request("/api/suppliers", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Nairobi Meats",
        phone: "0712345678",
      }),
    });
    expect(supplier.status).toBe(201);
  });

  it("builds reports with payment mix, items and VAT", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const payment = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "cash",
        amount_minor: 115000,
        tip_minor: 5000,
        idempotency_key: "report-cash-001",
      }),
    });
    expect(payment.status).toBe(201);

    const reportResponse = await app.request(
      `/api/reports?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    expect(reportResponse.status).toBe(200);
    const report = (await reportResponse.json()) as {
      summary: { gross_minor: number; tips_minor: number; captured_minor: number };
      payment_mix: Array<{ method: string; minor: number }>;
      items: Array<{ gross_minor: number }>;
      vat: Array<{ tax_rate: number }>;
    };
    expect(report.summary).toMatchObject({
      gross_minor: 115000,
      tips_minor: 5000,
      captured_minor: 115000,
    });
    expect(report.payment_mix.find((row) => row.method === "cash")?.minor).toBe(
      115000,
    );
    expect(report.items).toHaveLength(1);
    expect(report.vat[0]?.tax_rate).toBe(16);

    const csv = await app.request(
      `/api/reports/export?venue_id=${fixture.venueId}&section=vat`,
      { headers: { cookie } },
    );
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain("16");
  });

  it("isolates stock, reports and shifts between tenants", async () => {
    const db = await makeDb();
    const alpha = await addTenant(db, "Alpha");
    await addTenant(db, "Beta");
    const app = appFor(db);
    const { cookie } = await login(app, await addTenant(db, "Gamma"));

    for (const path of [
      `/api/stock?venue_id=${alpha.venueId}`,
      `/api/reports?venue_id=${alpha.venueId}`,
      `/api/shifts?venue_id=${alpha.venueId}`,
    ]) {
      const response = await app.request(path, { headers: { cookie } });
      expect(response.status).toBe(404);
    }
  });

  it("keeps menu and orders isolated between tenants", async () => {
    const db = await makeDb();
    const alpha = await addTenant(db, "Alpha");
    const beta = await addTenant(db, "Beta");
    const menu = await addMenu(db, alpha);
    const app = appFor(db);
    const alphaLogin = await login(app, alpha);
    const betaLogin = await login(app, beta);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: alphaLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: alpha.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const crossOrder = await app.request(`/api/orders/${order.id}`, {
      headers: { cookie: betaLogin.cookie },
    });
    expect(crossOrder.status).toBe(404);

    const crossMenu = await app.request(`/api/menu?venue_id=${alpha.venueId}`, {
      headers: { cookie: betaLogin.cookie },
    });
    expect(crossMenu.status).toBe(404);

    const crossCreate = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: betaLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: alpha.venueId,
        items: [{ item_id: menu.itemId, quantity: 1 }],
      }),
    });
    expect(crossCreate.status).toBe(404);
  });

  it("stores venue settings and skips stock depletion when disabled", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const disabled = await app.request("/api/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ venue_id: fixture.venueId, stock_enabled: false }),
    });
    expect(disabled.status).toBe(200);
    await expect(disabled.json()).resolves.toMatchObject({
      stock_enabled: false,
    });

    const settings = await app.request(
      `/api/settings?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    await expect(settings.json()).resolves.toMatchObject({
      stock_enabled: false,
    });

    const stockResponse = await app.request("/api/stock", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Beef",
        unit: "g",
        quantity: 10,
        par_level: 5,
      }),
    });
    const stock = (await stockResponse.json()) as { id: string };
    await app.request("/api/recipes", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        menu_item_id: menu.itemId,
        stock_item_id: stock.id,
        quantity: 2,
      }),
    });
    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 2,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);

    const afterSale = await app.request(
      `/api/stock?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const items = (await afterSale.json()) as Array<{
      id: string;
      quantity: number;
    }>;
    expect(items.find((item) => item.id === stock.id)?.quantity).toBe(10);

    const waiter = await addTenant(db, "Beta", "waiter");
    const waiterLogin = await login(app, waiter);
    const forbidden = await app.request("/api/settings", {
      method: "PATCH",
      headers: {
        cookie: waiterLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ venue_id: waiter.venueId, stock_enabled: false }),
    });
    expect(forbidden.status).toBe(403);
  });

  it("adds, updates and deletes tables, blocking open orders", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const areaResponse = await app.request("/api/floor/areas", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Terrace",
        sort_order: 2,
      }),
    });
    expect(areaResponse.status).toBe(201);
    const area = (await areaResponse.json()) as { id: string };

    const renamedArea = await app.request(`/api/floor/areas/${area.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Terrace 2" }),
    });
    expect(renamedArea.status).toBe(200);
    await expect(renamedArea.json()).resolves.toMatchObject({
      name: "Terrace 2",
    });

    const duplicate = await app.request("/api/floor/tables", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ area_id: area.id, name: "T1", seats: 4 }),
    });
    expect(duplicate.status).toBe(409);

    const tableResponse = await app.request("/api/floor/tables", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ area_id: area.id, name: "Patio 1", seats: 4 }),
    });
    expect(tableResponse.status).toBe(201);
    const table = (await tableResponse.json()) as { id: string };

    const blockedArea = await app.request(`/api/floor/areas/${area.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(blockedArea.status).toBe(409);

    const updated = await app.request(`/api/floor/tables/${table.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Patio 1A", seats: 6 }),
    });
    expect(updated.status).toBe(200);
    await expect(updated.json()).resolves.toMatchObject({
      name: "Patio 1A",
      seats: 6,
    });

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);

    const blocked = await app.request(`/api/floor/tables/${menu.tableId}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(blocked.status).toBe(409);

    const removed = await app.request(`/api/floor/tables/${table.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(204);

    const removedArea = await app.request(`/api/floor/areas/${area.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removedArea.status).toBe(204);
  });

  it("manages menu categories and item availability", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const categoryResponse = await app.request("/api/menu/categories", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Drinks", sort_order: 1 }),
    });
    expect(categoryResponse.status).toBe(201);

    const updated = await app.request(`/api/menu/items/${menu.itemId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ price_minor: 99000, is_available: false }),
    });
    expect(updated.status).toBe(200);
    await expect(updated.json()).resolves.toMatchObject({
      price_minor: 99000,
      is_available: 0,
    });
  });

  it("captures feedback and order notes", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const feedback = await app.request("/api/feedback", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        category: "bug",
        subject: "KDS not loading",
        message: "Tickets were empty until we chose all stations.",
      }),
    });
    expect(feedback.status).toBe(201);

    const list = await app.request("/api/feedback", { headers: { cookie } });
    expect(list.status).toBe(200);
    const rows = (await list.json()) as Array<{ subject: string }>;
    expect(rows[0]?.subject).toBe("KDS not loading");

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    const order = (await created.json()) as { id: string };
    const noted = await app.request(`/api/orders/${order.id}/notes`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ notes: "No onions, birthday dessert" }),
    });
    expect(noted.status).toBe(200);
    await expect(noted.json()).resolves.toMatchObject({
      notes: "No onions, birthday dessert",
    });

    const waiter = await addTenant(db, "Beta", "waiter");
    const waiterLogin = await login(app, waiter);
    const forbidden = await app.request("/api/feedback", {
      method: "POST",
      headers: {
        cookie: waiterLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        category: "bug",
        subject: "Should fail",
        message: "Waiters cannot file feedback in this app.",
      }),
    });
    expect(forbidden.status).toBe(403);
  });

  it("creates staff with role rules and hides removed users from login", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const managerResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Mia Manager", pin: "2222", role: "manager" }),
    });
    expect(managerResponse.status).toBe(201);
    const manager = (await managerResponse.json()) as { id: string };

    const waiterResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Wes Waiter", pin: "3333", role: "waiter" }),
    });
    expect(waiterResponse.status).toBe(201);
    const waiter = (await waiterResponse.json()) as { id: string };

    const managerLogin = await login(app, {
      ...fixture,
      role: "manager",
      userId: manager.id,
    }, "2222");
    expect(managerLogin.response.status).toBe(200);

    const managerCannotCreateOwner = await app.request("/api/staff", {
      method: "POST",
      headers: {
        cookie: managerLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Ola Owner", pin: "4444", role: "owner" }),
    });
    expect(managerCannotCreateOwner.status).toBe(403);

    const managerCannotRemove = await app.request(`/api/staff/${waiter.id}`, {
      method: "DELETE",
      headers: { cookie: managerLogin.cookie },
    });
    expect(managerCannotRemove.status).toBe(403);

    const managerCanCreateWaiter = await app.request("/api/staff", {
      method: "POST",
      headers: {
        cookie: managerLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Nia Waiter",
        pin: "5555",
        role: "waiter",
      }),
    });
    expect(managerCanCreateWaiter.status).toBe(201);

    const removed = await app.request(`/api/staff/${waiter.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(204);

    const bootstrap = await app.request("/api/bootstrap");
    const body = (await bootstrap.json()) as {
      staff: Array<{ id: string }>;
    };
    expect(body.staff.some((member) => member.id === waiter.id)).toBe(false);

    const waiterLogin = await login(app, { ...fixture, userId: waiter.id, role: "waiter" }, "3333");
    expect(waiterLogin.response.status).toBe(401);
  });

  it("restricts housekeeping and kitchen routes and owner clock actions", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const ownerClock = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ venue_id: fixture.venueId }),
    });
    expect(ownerClock.status).toBe(403);

    async function addRole(role: "kitchen" | "housekeeping", pin: string) {
      const response = await app.request("/api/staff", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: `Test ${role}`, pin, role }),
      });
      expect(response.status).toBe(201);
      return (await response.json()) as { id: string };
    }

    const housekeeping = await addRole("housekeeping", "4444");
    const kitchen = await addRole("kitchen", "5555");
    const housekeepingLogin = await login(
      app,
      { ...fixture, userId: housekeeping.id, role: "housekeeping" },
      "4444",
    );
    const kitchenLogin = await login(
      app,
      { ...fixture, userId: kitchen.id, role: "kitchen" },
      "5555",
    );

    const housekeepingShifts = await app.request(
      `/api/shifts?venue_id=${fixture.venueId}`,
      { headers: { cookie: housekeepingLogin.cookie } },
    );
    expect(housekeepingShifts.status).toBe(200);
    const housekeepingOrders = await app.request(
      `/api/orders?venue_id=${fixture.venueId}`,
      { headers: { cookie: housekeepingLogin.cookie } },
    );
    expect(housekeepingOrders.status).toBe(403);
    const housekeepingSettings = await app.request(
      `/api/settings?venue_id=${fixture.venueId}`,
      { headers: { cookie: housekeepingLogin.cookie } },
    );
    expect(housekeepingSettings.status).toBe(403);

    const kitchenShifts = await app.request(
      `/api/shifts?venue_id=${fixture.venueId}`,
      { headers: { cookie: kitchenLogin.cookie } },
    );
    expect(kitchenShifts.status).toBe(200);
    const kitchenTickets = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}`,
      { headers: { cookie: kitchenLogin.cookie } },
    );
    expect(kitchenTickets.status).toBe(200);
    const kitchenOrders = await app.request(
      `/api/orders?venue_id=${fixture.venueId}`,
      { headers: { cookie: kitchenLogin.cookie } },
    );
    expect(kitchenOrders.status).toBe(403);
  });

  it("guards owner system lifecycle actions", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const calls: string[] = [];
    const app = appFor(db, {
      lifecycle: {
        restart: () => {
          calls.push("restart");
        },
        shutdown: () => {
          calls.push("shutdown");
        },
      },
    });
    const { cookie } = await login(app, fixture);

    const wrongPin = await app.request("/api/system/restart", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ pin: "9999", confirmation: "RESTART" }),
    });
    expect(wrongPin.status).toBe(401);

    const wrongConfirmation = await app.request("/api/system/shutdown", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ pin: "1234", confirmation: "restart" }),
    });
    expect(wrongConfirmation.status).toBe(400);

    const cashierResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Cash", pin: "3333", role: "cashier" }),
    });
    expect(cashierResponse.status).toBe(201);
    const cashier = (await cashierResponse.json()) as { id: string };
    const cashierLogin = await login(
      app,
      { ...fixture, userId: cashier.id, role: "cashier" },
      "3333",
      { autoShift: false },
    );
    const clockIn = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: {
        cookie: cashierLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        starting_cash_minor: 10000,
      }),
    });
    expect(clockIn.status).toBe(201);
    const shift = (await clockIn.json()) as { id: string };

    const busy = await app.request("/api/system/restart", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ pin: "1234", confirmation: "RESTART" }),
    });
    expect(busy.status).toBe(409);
    await expect(busy.json()).resolves.toMatchObject({
      error: "system_busy",
      open_shifts: 1,
    });

    const clockOut = await app.request(`/api/shifts/${shift.id}/clock-out`, {
      method: "POST",
      headers: {
        cookie: cashierLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ counted_cash_minor: 10000 }),
    });
    expect(clockOut.status).toBe(200);

    const restart = await app.request("/api/system/restart", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ pin: "1234", confirmation: "restart" }),
    });
    expect(restart.status).toBe(202);
    await expect(restart.json()).resolves.toEqual({ status: "restarting" });

    const shutdown = await app.request("/api/system/shutdown", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ pin: "1234", confirmation: "SHUT DOWN" }),
    });
    expect(shutdown.status).toBe(202);
    await expect(shutdown.json()).resolves.toEqual({ status: "stopping" });

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(calls).toEqual(["restart", "shutdown"]);

    const events = await db
      .selectFrom("system_events")
      .select(["action", "user_id"])
      .where("tenant_id", "=", fixture.tenantId)
      .orderBy("created_at")
      .execute();
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.action)).toEqual([
      "restart",
      "shutdown",
    ]);
    expect(events.every((event) => event.user_id === fixture.userId)).toBe(
      true,
    );
  });

  it("tracks housekeeping time without cash fields", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha", "housekeeping");
    const app = appFor(db);
    const { cookie } = await login(app, fixture, "1234", { autoShift: false });

    const clockIn = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        starting_cash_minor: 99900,
        notes: "Opening rooms",
      }),
    });
    expect(clockIn.status).toBe(201);
    const shift = (await clockIn.json()) as {
      id: string;
      starting_cash_minor: number;
      clock_in_notes: string;
    };
    expect(shift.starting_cash_minor).toBe(0);
    expect(shift.clock_in_notes).toBe("Opening rooms");

    const clockOut = await app.request(`/api/shifts/${shift.id}/clock-out`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ counted_cash_minor: 50000, notes: "Rooms done" }),
    });
    expect(clockOut.status).toBe(200);
    await expect(clockOut.json()).resolves.toMatchObject({
      counted_cash_minor: 0,
      notes: "Rooms done",
    });

    const history = await app.request(
      `/api/shifts?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    const rows = (await history.json()) as Array<{
      id: string;
      clock_in_notes: string | null;
      notes: string | null;
    }>;
    expect(rows.map((row) => row.id)).toEqual([shift.id]);
    expect(rows[0]).toMatchObject({
      clock_in_notes: "Opening rooms",
      notes: "Rooms done",
    });
  });

  it("limits waiters to their own orders", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const firstResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Wes One", pin: "3333", role: "waiter" }),
    });
    const first = (await firstResponse.json()) as { id: string };
    const secondResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Wes Two", pin: "4444", role: "waiter" }),
    });
    const second = (await secondResponse.json()) as { id: string };

    const firstLogin = await login(app, { ...fixture, userId: first.id, role: "waiter" }, "3333");
    const secondLogin = await login(app, { ...fixture, userId: second.id, role: "waiter" }, "4444");

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: firstLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as { id: string };

    const ownList = await app.request(
      `/api/orders?venue_id=${fixture.venueId}`,
      { headers: { cookie: firstLogin.cookie } },
    );
    await expect(ownList.json()).resolves.toHaveLength(1);

    const hiddenList = await app.request(
      `/api/orders?venue_id=${fixture.venueId}`,
      { headers: { cookie: secondLogin.cookie } },
    );
    await expect(hiddenList.json()).resolves.toHaveLength(0);

    const hiddenOrder = await app.request(`/api/orders/${order.id}`, {
      headers: { cookie: secondLogin.cookie },
    });
    expect(hiddenOrder.status).toBe(404);

    const hiddenNote = await app.request(`/api/orders/${order.id}/notes`, {
      method: "PATCH",
      headers: {
        cookie: secondLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ notes: "Not mine" }),
    });
    expect(hiddenNote.status).toBe(404);

    const payment = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "cash",
        amount_minor: 115000,
        idempotency_key: "waiter-scope-payment",
      }),
    });
    expect(payment.status).toBe(201);

    const ownPayments = await app.request(
      `/api/payments?order_id=${order.id}`,
      { headers: { cookie: firstLogin.cookie } },
    );
    await expect(ownPayments.json()).resolves.toHaveLength(1);

    const hiddenPayments = await app.request(
      `/api/payments?order_id=${order.id}`,
      { headers: { cookie: secondLogin.cookie } },
    );
    await expect(hiddenPayments.json()).resolves.toHaveLength(0);
  });

  it("keeps owner settings away but lets managers manage stock", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const managerResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Mia Manager", pin: "2222", role: "manager" }),
    });
    const manager = (await managerResponse.json()) as { id: string };
    const managerLogin = await login(
      app,
      { ...fixture, userId: manager.id, role: "manager" },
      "2222",
    );

    const settings = await app.request("/api/settings", {
      method: "PATCH",
      headers: {
        cookie: managerLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        tip_enabled: true,
        tip_threshold_minor: 100000,
        tip_percent: 10,
      }),
    });
    expect(settings.status).toBe(403);

    const stock = await app.request("/api/stock", {
      method: "POST",
      headers: {
        cookie: managerLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "House Beans",
        unit: "kg",
        quantity: 10,
        par_level: 3,
      }),
    });
    expect(stock.status).toBe(201);
    await expect(stock.json()).resolves.toMatchObject({
      name: "House Beans",
      quantity: 10,
    });
  });

  it("accepts split payments and rejects overpayment", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    const order = (await created.json()) as { id: string };

    const first = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "cash",
        amount_minor: 50000,
        tip_minor: 1000,
        idempotency_key: "split-payment-001",
      }),
    });
    expect(first.status).toBe(201);

    const second = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "cash",
        amount_minor: 65000,
        tip_minor: 3000,
        idempotency_key: "split-payment-002",
      }),
    });
    expect(second.status).toBe(201);

    const over = await app.request("/api/payments", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        order_id: order.id,
        method: "cash",
        amount_minor: 1000,
        idempotency_key: "split-payment-003",
      }),
    });
    expect(over.status).toBe(409);

    const list = await app.request(
      `/api/payments?order_id=${order.id}`,
      { headers: { cookie } },
    );
    const rows = (await list.json()) as Array<{ tip_minor: number }>;
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.tip_minor).sort((a, b) => a - b)).toEqual([
      0, 1000,
    ]);
  });

  it("computes waiter tips from sales above the owner threshold", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const waiterResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Tip Waiter", pin: "7777", role: "waiter" }),
    });
    const waiter = (await waiterResponse.json()) as { id: string };

    const settings = await app.request("/api/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        tip_enabled: true,
        tip_threshold_minor: 100000,
        tip_percent: 10,
      }),
    });
    expect(settings.status).toBe(200);

    const decimal = await app.request("/api/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        tip_percent: 10.5,
      }),
    });
    expect(decimal.status).toBe(200);
    await expect(decimal.json()).resolves.toMatchObject({ tip_percent: 11 });

    const reset = await app.request("/api/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        tip_percent: 10,
      }),
    });
    expect(reset.status).toBe(200);

    const waiterLogin = await login(
      app,
      { ...fixture, userId: waiter.id, role: "waiter" },
      "7777",
      { autoShift: false },
    );
    const clockIn = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: {
        cookie: waiterLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ venue_id: fixture.venueId }),
    });
    const shift = (await clockIn.json()) as { id: string };

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: waiterLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);

    const clockOut = await app.request(`/api/shifts/${shift.id}/clock-out`, {
      method: "POST",
      headers: {
        cookie: waiterLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ notes: "Service done" }),
    });
    expect(clockOut.status).toBe(200);

    const report = await app.request(`/api/shifts/${shift.id}/report`, {
      headers: { cookie: waiterLogin.cookie },
    });
    expect(report.status).toBe(200);
    await expect(report.json()).resolves.toMatchObject({
      sales: { net_minor: 115000 },
      tips: { eligible: true, staff_tip_minor: 1500 },
    });
  });

  it("rate limits repeated PIN failures", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await app.request("/api/auth/pin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tenant_id: fixture.tenantId,
          user_id: fixture.userId,
          pin: "0000",
        }),
      });
      expect(response.status).toBe(401);
    }

    const blocked = await login(app, fixture);
    expect(blocked.response.status).toBe(429);
  });
  it("forces the initial owner to change the default PIN", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    await db
      .updateTable("users")
      .set({ must_change_pin: 1 })
      .where("id", "=", fixture.userId)
      .execute();
    const app = appFor(db);

    const first = await login(app, fixture);
    expect(first.response.status).toBe(200);
    await expect(first.response.json()).resolves.toMatchObject({
      must_change_pin: true,
    });

    const blocked = await app.request(
      `/api/menu?venue_id=${fixture.venueId}`,
      { headers: { cookie: first.cookie } },
    );
    expect(blocked.status).toBe(403);
    await expect(blocked.json()).resolves.toMatchObject({
      error: "pin_change_required",
    });

    const changed = await app.request("/api/auth/change-pin", {
      method: "POST",
      headers: {
        cookie: first.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ current_pin: "1234", new_pin: "5678" }),
    });
    expect(changed.status).toBe(200);

    const session = await app.request("/api/auth/session", {
      headers: { cookie: first.cookie },
    });
    await expect(session.json()).resolves.toMatchObject({
      must_change_pin: false,
    });

    expect((await login(app, fixture)).response.status).toBe(401);
    expect((await login(app, fixture, "5678")).response.status).toBe(200);
  });

  it("revokes other sessions when the PIN changes", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const current = await login(app, fixture);
    const other = await login(app, fixture);

    const changed = await app.request("/api/auth/change-pin", {
      method: "POST",
      headers: {
        cookie: current.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ current_pin: "1234", new_pin: "5678" }),
    });
    expect(changed.status).toBe(200);

    const currentSession = await app.request("/api/auth/session", {
      headers: { cookie: current.cookie },
    });
    expect(currentSession.status).toBe(200);

    const otherSession = await app.request("/api/auth/session", {
      headers: { cookie: other.cookie },
    });
    expect(otherSession.status).toBe(401);
  });

  it("rejects cross-origin cookie mutations", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const owner = await login(app, fixture);

    const crossOrigin = await app.request("/api/menu/categories", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        host: "localhost",
        origin: "http://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Hostile" }),
    });
    expect(crossOrigin.status).toBe(403);
    await expect(crossOrigin.json()).resolves.toMatchObject({
      error: "cross_origin",
    });

    const sameOrigin = await app.request("/api/menu/categories", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        host: "localhost",
        origin: "http://localhost",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Safe" }),
    });
    expect(sameOrigin.status).toBe(201);
  });

  it("lets owners edit and delete menu categories and items", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const owner = await login(app, fixture);

    const category = await app.request("/api/menu/categories", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Drinks" }),
    });
    expect(category.status).toBe(201);
    const createdCategory = (await category.json()) as { id: string };

    const renamed = await app.request(
      `/api/menu/categories/${createdCategory.id}`,
      {
        method: "PATCH",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Cold drinks" }),
      },
    );
    expect(renamed.status).toBe(200);
    await expect(renamed.json()).resolves.toMatchObject({ name: "Cold drinks" });

    const blocked = await app.request(
      `/api/menu/categories/${menu.categoryId}`,
      { method: "DELETE", headers: { cookie: owner.cookie } },
    );
    expect(blocked.status).toBe(409);

    const updated = await app.request(`/api/menu/items/${menu.itemId}`, {
      method: "PATCH",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Nyama Choma Special", price_minor: 99000 }),
    });
    expect(updated.status).toBe(200);
    await expect(updated.json()).resolves.toMatchObject({
      name: "Nyama Choma Special",
      price_minor: 99000,
    });

    const deletedItem = await app.request(`/api/menu/items/${menu.itemId}`, {
      method: "DELETE",
      headers: { cookie: owner.cookie },
    });
    expect(deletedItem.status).toBe(200);

    const deletedCategory = await app.request(
      `/api/menu/categories/${createdCategory.id}`,
      { method: "DELETE", headers: { cookie: owner.cookie } },
    );
    expect(deletedCategory.status).toBe(200);
  });

  it("runs rooms, bookings and room-service folios", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const owner = await login(app, fixture);
    const now = new Date().toISOString();
    const kitchenStationId = newId();
    const barStationId = newId();
    await db
      .insertInto("stations")
      .values([
        {
          id: kitchenStationId,
          tenant_id: fixture.tenantId,
          venue_id: fixture.venueId,
          name: "Kitchen",
          type: "kitchen",
          created_at: now,
        },
        {
          id: barStationId,
          tenant_id: fixture.tenantId,
          venue_id: fixture.venueId,
          name: "Bar",
          type: "bar",
          created_at: now,
        },
      ])
      .execute();
    await db
      .updateTable("menu_items")
      .set({ station_id: kitchenStationId })
      .where("id", "in", [menu.itemId, menu.starterItemId])
      .execute();

    const typeResponse = await app.request("/api/room-types", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Ensuite",
        base_rate_minor: 500000,
        capacity: 2,
        beds: "1 queen",
        has_bathroom: true,
        has_wifi: true,
      }),
    });
    expect(typeResponse.status).toBe(201);
    const roomType = (await typeResponse.json()) as { id: string };

    const roomResponse = await app.request("/api/rooms", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_type_id: roomType.id,
        number: "101",
      }),
    });
    expect(roomResponse.status).toBe(201);
    const room = (await roomResponse.json()) as { id: string };

    const bookingResponse = await app.request("/api/bookings", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: room.id,
        guest_name: "Ada Guest",
        check_in_date: "2026-01-01",
        check_out_date: "2026-01-03",
        rate_minor: 500000,
        deposit_minor: 500000,
        deposit_method: "mpesa_manual",
        deposit_reference: "DEP-001",
      }),
    });
    expect(bookingResponse.status).toBe(201);
    const booking = (await bookingResponse.json()) as {
      id: string;
      total_minor: number;
      balance_minor: number;
      payments: Array<{ kind: string; amount_minor: number }>;
    };
    expect(booking.total_minor).toBe(1000000);
    expect(booking.balance_minor).toBe(500000);
    expect(booking.payments).toMatchObject([
      { kind: "deposit", amount_minor: 500000 },
    ]);

    const checkedIn = await app.request(
      `/api/bookings/${booking.id}/check-in`,
      { method: "POST", headers: { cookie: owner.cookie } },
    );
    expect(checkedIn.status).toBe(200);

    const roomOrder = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        booking_id: booking.id,
        send: true,
        items: [{ item_id: menu.starterItemId, quantity: 1 }],
      }),
    });
    expect(roomOrder.status).toBe(201);
    await expect(roomOrder.json()).resolves.toMatchObject({
      booking_id: booking.id,
      status: "sent",
    });
    const printJobs = await db
      .selectFrom("print_jobs")
      .select("type")
      .where("tenant_id", "=", fixture.tenantId)
      .execute();
    expect(printJobs).toHaveLength(1);
    expect(printJobs[0]?.type).toBe("kitchen");

    const barItem = newId();
    await db
      .insertInto("menu_items")
      .values({
        id: barItem,
        tenant_id: fixture.tenantId,
        category_id: menu.categoryId,
        name: "Soda",
        description: null,
        price_minor: 15000,
        tax_rate: 16,
        course: "drink",
        station_id: barStationId,
        is_available: 1,
        sort_order: 2,
        created_at: now,
      })
      .execute();
    const barOrder = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        booking_id: booking.id,
        send: true,
        items: [{ item_id: barItem, quantity: 1 }],
      }),
    });
    expect(barOrder.status).toBe(201);
    await expect(barOrder.json()).resolves.toMatchObject({
      booking_id: booking.id,
      status: "sent",
    });
    const barJobs = await db
      .selectFrom("print_jobs")
      .select("type")
      .where("tenant_id", "=", fixture.tenantId)
      .execute();
    expect(barJobs.some((job) => job.type === "bar")).toBe(true);

    const folio = await app.request(
      `/api/bookings?venue_id=${fixture.venueId}`,
      { headers: { cookie: owner.cookie } },
    );
    const rows = (await folio.json()) as Array<{
      id: string;
      balance_minor: number;
      charges_minor: number;
    }>;
    const current = rows.find((row) => row.id === booking.id)!;
    expect(current.charges_minor).toBe(40000);
    expect(current.balance_minor).toBe(540000);

    const payment = await app.request(
      `/api/bookings/${booking.id}/payments`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          method: "cash",
          amount_minor: current.balance_minor,
        }),
      },
    );
    expect(payment.status).toBe(201);

    const checkedOut = await app.request(
      `/api/bookings/${booking.id}/check-out`,
      { method: "POST", headers: { cookie: owner.cookie } },
    );
    expect(checkedOut.status).toBe(200);
    await expect(checkedOut.json()).resolves.toMatchObject({
      status: "checked_out",
      room_status: "cleaning",
    });
  });

  it("filters KDS tickets by view, status, date and order number", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "KDS Filters");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        send: true,
        items: [
          {
            item_id: menu.itemId,
            quantity: 1,
            modifier_ids: [menu.modifierId],
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const order = (await created.json()) as {
      id: string;
      number: string;
      created_at: string;
    };

    const preparing = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "preparing" }),
    });
    expect(preparing.status).toBe(200);
    const ready = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "ready" }),
    });
    expect(ready.status).toBe(200);

    const readyTickets = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}&status=ready`,
      { headers: { cookie } },
    );
    await expect(readyTickets.json()).resolves.toMatchObject([
      { id: order.id, status: "ready" },
    ]);

    const served = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "served" }),
    });
    expect(served.status).toBe(200);

    const openTickets = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}&view=open`,
      { headers: { cookie } },
    );
    await expect(openTickets.json()).resolves.toHaveLength(0);

    const closedTickets = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}&view=closed`,
      { headers: { cookie } },
    );
    const closed = (await closedTickets.json()) as Array<{ id: string }>;
    expect(closed.map((ticket) => ticket.id)).toEqual([order.id]);

    const day = order.created_at.slice(0, 10);
    const filtered = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}&view=all&date=${day}&number=${encodeURIComponent(order.number)}`,
      { headers: { cookie } },
    );
    await expect(filtered.json()).resolves.toMatchObject([
      { id: order.id, number: order.number },
    ]);

    const invalid = await app.request(
      `/api/kds/tickets?venue_id=${fixture.venueId}&status=unknown`,
      { headers: { cookie } },
    );
    expect(invalid.status).toBe(400);
  });

  it("enforces deposits, cancellation penalties, check-in rules and balance visibility", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Deposits");
    const app = appFor(db);
    const owner = await login(app, fixture);
    const now = new Date().toISOString();
    const typeId = newId();
    const roomId = newId();
    await db
      .insertInto("room_types")
      .values({
        id: typeId,
        tenant_id: fixture.tenantId,
        venue_id: fixture.venueId,
        name: "Standard",
        description: null,
        base_rate_minor: 500000,
        capacity: 2,
        beds: "1 queen",
        has_kitchen: 0,
        has_bathroom: 1,
        has_wifi: 1,
        has_tv: 0,
        created_at: now,
      })
      .execute();
    await db
      .insertInto("rooms")
      .values({
        id: roomId,
        tenant_id: fixture.tenantId,
        venue_id: fixture.venueId,
        room_type_id: typeId,
        number: "201",
        floor: null,
        status: "available",
        notes: null,
        created_at: now,
        updated_at: now,
      })
      .execute();

    const noDeposit = await app.request("/api/bookings", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: roomId,
        guest_name: "No Deposit",
        check_in_date: "2026-07-01",
        check_out_date: "2026-07-03",
        rate_minor: 500000,
      }),
    });
    expect(noDeposit.status).toBe(409);
    await expect(noDeposit.json()).resolves.toMatchObject({
      error: "deposit_required",
      minimum_deposit_minor: 100000,
    });

    const created = await app.request("/api/bookings", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: roomId,
        guest_name: "Deposit Guest",
        check_in_date: "2026-07-01",
        check_out_date: "2026-07-03",
        rate_minor: 500000,
        deposit_minor: 100000,
        deposit_method: "cash",
        deposit_reference: "CASH-001",
      }),
    });
    expect(created.status).toBe(201);
    const booking = (await created.json()) as {
      id: string;
      balance_minor: number;
      payments: Array<{ kind: string; amount_minor: number }>;
    };
    expect(booking.balance_minor).toBe(900000);
    expect(booking.payments).toMatchObject([
      { kind: "deposit", amount_minor: 100000 },
    ]);

    const summary = await app.request(
      `/api/bookings/outstanding-summary?venue_id=${fixture.venueId}`,
      { headers: { cookie: owner.cookie } },
    );
    expect(summary.status).toBe(200);
    await expect(summary.json()).resolves.toMatchObject({
      count: 1,
      total_minor: 900000,
    });

    const cashierResponse = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Cash", pin: "3333", role: "cashier" }),
    });
    expect(cashierResponse.status).toBe(201);
    const cashier = (await cashierResponse.json()) as { id: string };
    const cashierLogin = await login(
      app,
      { ...fixture, userId: cashier.id, role: "cashier" },
      "3333",
    );
    const deniedSummary = await app.request(
      `/api/bookings/outstanding-summary?venue_id=${fixture.venueId}`,
      { headers: { cookie: cashierLogin.cookie } },
    );
    expect(deniedSummary.status).toBe(403);

    const checkInDenied = await app.request(
      `/api/bookings/${booking.id}/check-in`,
      { method: "POST", headers: { cookie: cashierLogin.cookie } },
    );
    expect(checkInDenied.status).toBe(409);
    await expect(checkInDenied.json()).resolves.toMatchObject({
      error: "check_in_payment_required",
    });

    const checkInException = await app.request(
      `/api/bookings/${booking.id}/check-in`,
      {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          exception_notes: "Owner approved arrival balance plan.",
        }),
      },
    );
    expect(checkInException.status).toBe(200);
    await expect(checkInException.json()).resolves.toMatchObject({
      status: "checked_in",
      check_in_exception: "Owner approved arrival balance plan.",
    });

    const checkOutDenied = await app.request(
      `/api/bookings/${booking.id}/check-out`,
      { method: "POST", headers: { cookie: owner.cookie } },
    );
    expect(checkOutDenied.status).toBe(409);
    await expect(checkOutDenied.json()).resolves.toMatchObject({
      error: "balance_outstanding",
    });

    const checkOutException = await app.request(
      `/api/bookings/${booking.id}/check-out`,
      {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          exception_notes: "Owner approved corporate checkout.",
        }),
      },
    );
    expect(checkOutException.status).toBe(200);
    await expect(checkOutException.json()).resolves.toMatchObject({
      status: "checked_out",
      check_out_exception: "Owner approved corporate checkout.",
      room_status: "cleaning",
    });

    await db
      .updateTable("rooms")
      .set({ status: "available", updated_at: now })
      .where("id", "=", roomId)
      .execute();
    const cancellable = await app.request("/api/bookings", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: roomId,
        guest_name: "Cancel Guest",
        check_in_date: "2026-08-01",
        check_out_date: "2026-08-02",
        rate_minor: 500000,
        deposit_minor: 100000,
      }),
    });
    const cancellableBooking = (await cancellable.json()) as { id: string };
    const cancelled = await app.request(
      `/api/bookings/${cancellableBooking.id}/cancel`,
      {
        method: "POST",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Guest changed plans." }),
      },
    );
    expect(cancelled.status).toBe(200);
    await expect(cancelled.json()).resolves.toMatchObject({
      status: "cancelled",
      cancellation_penalty_minor: 100000,
      cancellation_reason: "Guest changed plans.",
    });
  });

  it("enforces reservation deposits, credits seats and applies cancellation penalties", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Reservation Deposits");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const owner = await login(app, fixture);

    const missingDeposit = await app.request("/api/reservations", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.secondTableId,
        guest_name: "Needs Deposit",
        party_size: 2,
        reservation_date: "2026-09-01",
        reservation_time: "19:00",
        status: "confirmed",
      }),
    });
    expect(missingDeposit.status).toBe(409);
    await expect(missingDeposit.json()).resolves.toMatchObject({
      error: "deposit_required",
      minimum_deposit_minor: 100000,
    });

    const lowDeposit = await app.request("/api/reservations", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.secondTableId,
        guest_name: "Low Deposit",
        party_size: 2,
        reservation_date: "2026-09-01",
        reservation_time: "19:00",
        status: "confirmed",
        deposit_minor: 50000,
      }),
    });
    expect(lowDeposit.status).toBe(400);
    await expect(lowDeposit.json()).resolves.toMatchObject({
      error: "deposit_below_minimum",
    });

    const created = await app.request("/api/reservations", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.secondTableId,
        guest_name: "Seated Guest",
        party_size: 2,
        reservation_date: "2026-09-02",
        reservation_time: "20:00",
        status: "confirmed",
        deposit_minor: 100000,
        deposit_method: "mpesa_manual",
        deposit_reference: "MPESA-123",
      }),
    });
    expect(created.status).toBe(201);
    const reservation = (await created.json()) as {
      id: string;
      deposit_status: string;
    };
    const tableReserved = await db
      .selectFrom("dining_tables")
      .select("status")
      .where("id", "=", menu.secondTableId)
      .executeTakeFirst();
    expect(tableReserved?.status).toBe("reserved");

    const seated = await app.request(`/api/reservations/${reservation.id}`, {
      method: "PATCH",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "seated" }),
    });
    expect(seated.status).toBe(200);
    await expect(seated.json()).resolves.toMatchObject({
      status: "seated",
      deposit_status: "credited",
    });
    const tableOccupied = await db
      .selectFrom("dining_tables")
      .select("status")
      .where("id", "=", menu.secondTableId)
      .executeTakeFirst();
    expect(tableOccupied?.status).toBe("occupied");

    const cancellable = await app.request("/api/reservations", {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        guest_name: "Cancel Reservation",
        party_size: 2,
        reservation_date: "2026-09-03",
        reservation_time: "18:00",
        status: "confirmed",
        deposit_minor: 100000,
        deposit_method: "cash",
      }),
    });
    expect(cancellable.status).toBe(201);
    const cancellableReservation = (await cancellable.json()) as {
      id: string;
    };
    const cancelled = await app.request(
      `/api/reservations/${cancellableReservation.id}`,
      {
        method: "PATCH",
        headers: { cookie: owner.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          status: "cancelled",
          cancellation_reason: "Guest cancelled.",
        }),
      },
    );
    expect(cancelled.status).toBe(200);
    await expect(cancelled.json()).resolves.toMatchObject({
      status: "cancelled",
      cancellation_penalty_minor: 50000,
      cancellation_reason: "Guest cancelled.",
    });
    const penaltyRows = await db
      .selectFrom("reservation_payments")
      .select(["kind", "amount_minor"])
      .where("tenant_id", "=", fixture.tenantId)
      .where("reservation_id", "=", cancellableReservation.id)
      .where("kind", "=", "penalty")
      .execute();
    expect(penaltyRows).toEqual([{ kind: "penalty", amount_minor: 50000 }]);
  });

  it("keeps availability, delivery, notifications and room transitions consistent", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const owner = await login(app, fixture);
    const now = new Date().toISOString();
    const typeId = newId();
    const roomId = newId();
    const dirtyRoomId = newId();

    await db
      .insertInto("room_types")
      .values({
        id: typeId,
        tenant_id: fixture.tenantId,
        venue_id: fixture.venueId,
        name: "Standard",
        description: null,
        base_rate_minor: 500000,
        capacity: 2,
        beds: "1 queen",
        has_kitchen: 0,
        has_bathroom: 1,
        has_wifi: 1,
        has_tv: 0,
        created_at: now,
      })
      .execute();
    await db
      .insertInto("rooms")
      .values([
        {
          id: roomId,
          tenant_id: fixture.tenantId,
          venue_id: fixture.venueId,
          room_type_id: typeId,
          number: "101",
          floor: "Ground",
          status: "available",
          notes: null,
          created_at: now,
          updated_at: now,
        },
        {
          id: dirtyRoomId,
          tenant_id: fixture.tenantId,
          venue_id: fixture.venueId,
          room_type_id: typeId,
          number: "102",
          floor: "Ground",
          status: "cleaning",
          notes: null,
          created_at: now,
          updated_at: now,
        },
      ])
      .execute();

    const availability = await app.request(
      `/api/rooms/availability?venue_id=${fixture.venueId}&check_in_date=2026-03-01&check_out_date=2026-03-03`,
      { headers: { cookie: owner.cookie } },
    );
    expect(availability.status).toBe(200);
    const availableRooms = (await availability.json()) as Array<{
      id: string;
    }>;
    expect(availableRooms.map((room) => room.id)).toEqual([roomId]);

    const bookingResponse = await app.request("/api/bookings", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: roomId,
        guest_name: "Ada Guest",
        adults: 2,
        children: 1,
        source: "phone",
        check_in_date: "2026-03-01",
        check_out_date: "2026-03-03",
        rate_minor: 500000,
        deposit_minor: 500000,
      }),
    });
    expect(bookingResponse.status).toBe(201);
    const booking = (await bookingResponse.json()) as {
      id: string;
      adults: number;
      children: number;
      source: string;
      balance_minor: number;
    };
    expect(booking).toMatchObject({
      adults: 2,
      children: 1,
      source: "phone",
    });

    const afterBooking = await app.request(
      `/api/rooms/availability?venue_id=${fixture.venueId}&check_in_date=2026-03-01&check_out_date=2026-03-03`,
      { headers: { cookie: owner.cookie } },
    );
    await expect(afterBooking.json()).resolves.toHaveLength(0);

    const dirtyBooking = await app.request("/api/bookings", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: dirtyRoomId,
        guest_name: "Wrong Room",
        check_in_date: "2026-03-05",
        check_out_date: "2026-03-06",
        rate_minor: 500000,
      }),
    });
    expect(dirtyBooking.status).toBe(409);
    await expect(dirtyBooking.json()).resolves.toMatchObject({
      error: "room_unavailable",
    });

    const checkedIn = await app.request(
      `/api/bookings/${booking.id}/check-in`,
      { method: "POST", headers: { cookie: owner.cookie } },
    );
    expect(checkedIn.status).toBe(200);

    const occupiedMove = await app.request(`/api/rooms/${dirtyRoomId}`, {
      method: "PATCH",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "occupied" }),
    });
    expect(occupiedMove.status).toBe(409);

    const roomOrder = await app.request("/api/orders", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        booking_id: booking.id,
        send: true,
        items: [{ item_id: menu.starterItemId, quantity: 1 }],
      }),
    });
    expect(roomOrder.status).toBe(201);
    const order = (await roomOrder.json()) as {
      id: string;
      delivery_status: string;
    };
    expect(order.delivery_status).toBe("pending");

    const roomOrders = await app.request(
      `/api/room-orders?venue_id=${fixture.venueId}`,
      { headers: { cookie: owner.cookie } },
    );
    expect(roomOrders.status).toBe(200);
    await expect(roomOrders.json()).resolves.toMatchObject([
      { id: order.id, room_number: "101", guest_name: "Ada Guest" },
    ]);

    const preparing = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "preparing" }),
    });
    await expect(preparing.json()).resolves.toMatchObject({
      delivery_status: "preparing",
    });
    const ready = await app.request(`/api/orders/${order.id}/status`, {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "ready" }),
    });
    await expect(ready.json()).resolves.toMatchObject({
      delivery_status: "ready",
    });

    const deliveryKey = "delivery-key-0001";
    const outForDelivery = await app.request(
      `/api/orders/${order.id}/delivery`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          status: "out_for_delivery",
          idempotency_key: deliveryKey,
        }),
      },
    );
    expect(outForDelivery.status).toBe(200);
    await expect(outForDelivery.json()).resolves.toMatchObject({
      delivery_status: "out_for_delivery",
    });
    const deliveryReplay = await app.request(
      `/api/orders/${order.id}/delivery`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          status: "out_for_delivery",
          idempotency_key: deliveryKey,
        }),
      },
    );
    expect(deliveryReplay.status).toBe(200);
    const delivered = await app.request(`/api/orders/${order.id}/delivery`, {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "delivered" }),
    });
    await expect(delivered.json()).resolves.toMatchObject({
      delivery_status: "delivered",
    });

    const folio = await app.request(
      `/api/bookings?venue_id=${fixture.venueId}`,
      { headers: { cookie: owner.cookie } },
    );
    const rows = (await folio.json()) as Array<{
      id: string;
      balance_minor: number;
    }>;
    const balance = rows.find((row) => row.id === booking.id)!.balance_minor;
    const overpay = await app.request(
      `/api/bookings/${booking.id}/payments`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          method: "cash",
          amount_minor: balance + 1,
        }),
      },
    );
    expect(overpay.status).toBe(400);

    const paymentKey = "booking-payment-key-0001";
    const paymentBody = {
      method: "cash",
      amount_minor: balance,
      idempotency_key: paymentKey,
    };
    const payment = await app.request(
      `/api/bookings/${booking.id}/payments`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify(paymentBody),
      },
    );
    expect(payment.status).toBe(201);
    const paymentReplay = await app.request(
      `/api/bookings/${booking.id}/payments`,
      {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify(paymentBody),
      },
    );
    expect(paymentReplay.status).toBe(200);
    const paymentRows = await db
      .selectFrom("booking_payments")
      .select("id")
      .where("tenant_id", "=", fixture.tenantId)
      .where("idempotency_key", "=", paymentKey)
      .execute();
    expect(paymentRows).toHaveLength(1);

    const checkedOut = await app.request(
      `/api/bookings/${booking.id}/check-out`,
      { method: "POST", headers: { cookie: owner.cookie } },
    );
    expect(checkedOut.status).toBe(200);
    await expect(checkedOut.json()).resolves.toMatchObject({
      status: "checked_out",
      room_status: "cleaning",
    });

    const notifications = await app.request(
      `/api/notifications?venue_id=${fixture.venueId}`,
      { headers: { cookie: owner.cookie } },
    );
    expect(notifications.status).toBe(200);
    const notificationBody = (await notifications.json()) as {
      notifications: Array<{ type: string }>;
      unread_count: number;
    };
    const types = new Set(
      notificationBody.notifications.map((notification) => notification.type),
    );
    expect(types.has("guest_checked_in")).toBe(true);
    expect(types.has("guest_checked_out")).toBe(true);
    expect(types.has("room_order_ready")).toBe(true);
    expect(types.has("room_order_delivered")).toBe(true);
    expect(notificationBody.unread_count).toBeGreaterThan(0);

    const housekeepingId = newId();
    await db
      .insertInto("users")
      .values({
        id: housekeepingId,
        tenant_id: fixture.tenantId,
        name: "Housekeeping",
        pin_hash: hashPin("1234"),
        is_active: 1,
        must_change_pin: 0,
        created_at: now,
      })
      .execute();
    await db
      .insertInto("memberships")
      .values({
        id: newId(),
        tenant_id: fixture.tenantId,
        user_id: housekeepingId,
        role: "housekeeping",
        created_at: now,
      })
      .execute();
    const housekeeping = await login(app, {
      tenantId: fixture.tenantId,
      userId: housekeepingId,
      venueId: fixture.venueId,
      role: "housekeeping",
    });
    const cleaned = await app.request(`/api/rooms/${roomId}`, {
      method: "PATCH",
      headers: {
        cookie: housekeeping.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "available" }),
    });
    expect(cleaned.status).toBe(200);
    const housekeepingBooking = await app.request("/api/bookings", {
      method: "POST",
      headers: {
        cookie: housekeeping.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        room_id: roomId,
        guest_name: "Not Allowed",
        check_in_date: "2026-04-01",
        check_out_date: "2026-04-02",
        rate_minor: 500000,
      }),
    });
    expect(housekeepingBooking.status).toBe(403);
  });

  it("issues channel tokens and serves idempotent external bookings", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const owner = await login(app, fixture);

    const typeResponse = await app.request("/api/room-types", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        name: "Standard",
        base_rate_minor: 750000,
        capacity: 2,
        beds: "1 queen",
      }),
    });
    const roomType = (await typeResponse.json()) as { id: string };
    for (const number of ["101", "102"]) {
      const roomResponse = await app.request("/api/rooms", {
        method: "POST",
        headers: {
          cookie: owner.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          venue_id: fixture.venueId,
          room_type_id: roomType.id,
          number,
        }),
      });
      expect(roomResponse.status).toBe(201);
    }

    const channelResponse = await app.request("/api/booking-channels", {
      method: "POST",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ venue_id: fixture.venueId, name: "Website" }),
    });
    expect(channelResponse.status).toBe(201);
    const channel = (await channelResponse.json()) as {
      id: string;
      token: string;
    };
    expect(channel.token.startsWith("hpos_bk_")).toBe(true);

    const listed = await app.request(
      `/api/booking-channels?venue_id=${fixture.venueId}`,
      { headers: { cookie: owner.cookie } },
    );
    const channels = (await listed.json()) as Array<Record<string, unknown>>;
    expect(channels).toHaveLength(1);
    expect(channels[0]).not.toHaveProperty("token");
    expect(channels[0]).not.toHaveProperty("token_hash");

    const authHeaders = {
      authorization: `Bearer ${channel.token}`,
      "content-type": "application/json",
    };
    const availability = await app.request(
      `/api/external/availability?check_in_date=2026-02-01&check_out_date=2026-02-03&room_type_id=${roomType.id}`,
      { headers: { authorization: `Bearer ${channel.token}` } },
    );
    expect(availability.status).toBe(200);
    await expect(availability.json()).resolves.toHaveLength(2);

    const body = {
      external_ref: "OTA-1001",
      guest_name: "External Guest",
      check_in_date: "2026-02-01",
      check_out_date: "2026-02-03",
      room_type_id: roomType.id,
      deposit_minor: 100000,
    };
    const created = await app.request("/api/external/bookings", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(body),
    });
    expect(created.status).toBe(201);
    const booking = (await created.json()) as {
      id: string;
      room_id: string;
      room_number: string;
      status: string;
      source: string;
      total_minor: number;
      balance_minor: number;
    };
    expect(booking).toMatchObject({
      room_number: "101",
      status: "booked",
      source: "api",
      total_minor: 1500000,
      balance_minor: 1400000,
    });

    const repeated = await app.request("/api/external/bookings", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(body),
    });
    expect(repeated.status).toBe(200);
    await expect(repeated.json()).resolves.toMatchObject({
      id: booking.id,
      external_ref: "OTA-1001",
    });

    const conflict = await app.request("/api/external/bookings", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        ...body,
        external_ref: "OTA-1002",
        room_id: booking.room_id,
      }),
    });
    expect(conflict.status).toBe(409);
    await expect(conflict.json()).resolves.toMatchObject({
      error: "room_booked",
    });

    const fetched = await app.request("/api/external/bookings/OTA-1001", {
      headers: { authorization: `Bearer ${channel.token}` },
    });
    expect(fetched.status).toBe(200);
    await expect(fetched.json()).resolves.toMatchObject({
      external_ref: "OTA-1001",
    });

    const cancelled = await app.request(
      "/api/external/bookings/OTA-1001/cancel",
      {
        method: "POST",
        headers: { authorization: `Bearer ${channel.token}` },
      },
    );
    expect(cancelled.status).toBe(200);
    await expect(cancelled.json()).resolves.toMatchObject({
      status: "cancelled",
    });
    const again = await app.request(
      "/api/external/bookings/OTA-1001/cancel",
      {
        method: "POST",
        headers: { authorization: `Bearer ${channel.token}` },
      },
    );
    expect(again.status).toBe(200);

    const revoked = await app.request(`/api/booking-channels/${channel.id}`, {
      method: "PATCH",
      headers: {
        cookie: owner.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ is_active: false }),
    });
    expect(revoked.status).toBe(200);
    const unauthorized = await app.request("/api/external/bookings", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(body),
    });
    expect(unauthorized.status).toBe(401);
  });

  it("requires non-owner staff to clock in before using the app", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Alpha");
    const app = appFor(db);
    const { cookie } = await login(app, fixture);
    const created = await app.request("/api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "Shift Waiter", pin: "3333", role: "waiter" }),
    });
    const waiter = (await created.json()) as { id: string };
    const waiterLogin = await login(
      app,
      { ...fixture, userId: waiter.id, role: "waiter" },
      "3333",
      { autoShift: false },
    );

    const blocked = await app.request(
      `/api/menu?venue_id=${fixture.venueId}`,
      { headers: { cookie: waiterLogin.cookie } },
    );
    expect(blocked.status).toBe(403);
    await expect(blocked.json()).resolves.toMatchObject({
      error: "shift_required",
    });

    const clockIn = await app.request("/api/shifts/clock-in", {
      method: "POST",
      headers: {
        cookie: waiterLogin.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ venue_id: fixture.venueId }),
    });
    expect(clockIn.status).toBe(201);

    const allowed = await app.request(
      `/api/menu?venue_id=${fixture.venueId}`,
      { headers: { cookie: waiterLogin.cookie } },
    );
    expect(allowed.status).toBe(200);

    const ownerMenu = await app.request(
      `/api/menu?venue_id=${fixture.venueId}`,
      { headers: { cookie } },
    );
    expect(ownerMenu.status).toBe(200);
  });

});

describe("edge updates", () => {
  it("checks, stages and verifies a release archive", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Updates");
    const dir = await mkdtemp(join(tmpdir(), "hpos-updates-"));
    const archive = Buffer.from("fake edge image archive");
    const assetName = "hospitality-pos-edge-1.1.0.tar.gz";
    const checksum = createHash("sha256").update(archive).digest("hex");
    const server = createServer((request, response) => {
      if (request.url === "/release") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            tag_name: "v1.1.0",
            name: "v1.1.0",
            body: "Edge update",
            published_at: "2026-11-29T00:00:00Z",
            assets: [
              {
                name: assetName,
                browser_download_url: `http://127.0.0.1:${port}/${assetName}`,
              },
              {
                name: "SHA256SUMS",
                browser_download_url: `http://127.0.0.1:${port}/SHA256SUMS`,
              },
            ],
          }),
        );
        return;
      }
      if (request.url === "/SHA256SUMS") {
        response.end(`${checksum}  ${assetName}\n`);
        return;
      }
      if (request.url === `/${assetName}`) {
        response.end(archive);
        return;
      }
      response.statusCode = 404;
      response.end();
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    const port = (server.address() as AddressInfo).port;
    const updates = new UpdateService({
      currentVersion: "1.0.0",
      feedUrl: `http://127.0.0.1:${port}/release`,
      updateDir: dir,
    });
    const app = appFor(db, { updates });

    try {
      const { cookie } = await login(app, fixture);
      const initial = await app.request(
        `/api/updates?venue_id=${fixture.venueId}`,
        { headers: { cookie } },
      );
      expect(initial.status).toBe(200);
      await expect(initial.json()).resolves.toMatchObject({
        current_version: "1.0.0",
        available: false,
        staged: null,
        update_auto: false,
        window_start: "02:00",
        window_end: "05:00",
      });

      const checked = await app.request(
        `/api/updates/check?venue_id=${fixture.venueId}`,
        { method: "POST", headers: { cookie } },
      );
      expect(checked.status).toBe(200);
      await expect(checked.json()).resolves.toMatchObject({
        available: true,
        latest: { version: "1.1.0", asset_name: assetName },
      });

      const staged = await app.request(
        `/api/updates/stage?venue_id=${fixture.venueId}`,
        { method: "POST", headers: { cookie } },
      );
      expect(staged.status).toBe(200);
      const stagedBody = (await staged.json()) as {
        staged: { version: string; sha256: string; archive_path: string };
      };
      expect(stagedBody.staged).toMatchObject({
        version: "1.1.0",
        sha256: checksum,
      });
      await expect(
        readFile(stagedBody.staged.archive_path),
      ).resolves.toEqual(archive);
      await expect(
        readFile(join(dir, "pending.json"), "utf8"),
      ).resolves.toContain('"version": "1.1.0"');

      const events = await db
        .selectFrom("system_events")
        .select(["action", "details"])
        .where("tenant_id", "=", fixture.tenantId)
        .execute();
      expect(events.map((event) => event.action)).toContain("update_staged");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("manages table reservations and exposes the audit trail", async () => {
    const db = await makeDb();
    const fixture = await addTenant(db, "Reservations");
    const menu = await addMenu(db, fixture);
    const app = appFor(db);
    const { cookie } = await login(app, fixture);

    const created = await app.request("/api/reservations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        guest_name: "Reserved Guest",
        party_size: 4,
        reservation_date: "2026-06-01",
        reservation_time: "19:00",
        status: "confirmed",
        deposit_minor: 100000,
        deposit_method: "mpesa_manual",
        deposit_reference: "RES-DEP-001",
      }),
    });
    expect(created.status).toBe(201);
    const reservation = (await created.json()) as {
      id: string;
      table_name: string;
      status: string;
      deposit_minor: number;
      deposit_status: string;
      payments: Array<{ kind: string; amount_minor: number }>;
    };
    expect(reservation).toMatchObject({
      table_name: "T1",
      status: "confirmed",
      deposit_minor: 100000,
      deposit_status: "paid",
    });
    expect(reservation.payments).toMatchObject([
      { kind: "deposit", amount_minor: 100000 },
    ]);

    const table = await db
      .selectFrom("dining_tables")
      .select("status")
      .where("id", "=", menu.tableId)
      .executeTakeFirst();
    expect(table?.status).toBe("reserved");

    const conflict = await app.request("/api/reservations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        venue_id: fixture.venueId,
        table_id: menu.tableId,
        guest_name: "Second Guest",
        party_size: 2,
        reservation_date: "2026-06-01",
        reservation_time: "19:45",
      }),
    });
    expect(conflict.status).toBe(409);
    await expect(conflict.json()).resolves.toMatchObject({
      error: "reservation_conflict",
    });

    const seated = await app.request(`/api/reservations/${reservation.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "seated" }),
    });
    expect(seated.status).toBe(200);
    await expect(seated.json()).resolves.toMatchObject({ status: "seated" });

    const audit = await app.request(
      `/api/audit?venue_id=${fixture.venueId}&limit=50`,
      { headers: { cookie } },
    );
    expect(audit.status).toBe(200);
    const events = (await audit.json()) as Array<{
      path: string;
      success: boolean;
      entity_id: string | null;
      details: string | null;
    }>;
    const createdEvent = events.find(
      (event) => event.path === "/api/reservations" && event.success === true,
    );
    expect(createdEvent?.entity_id).toBe(reservation.id);
    const updatedEvent = events.find(
      (event) => event.path === `/api/reservations/${reservation.id}`,
    );
    expect(updatedEvent).toBeTruthy();
    expect(JSON.parse(updatedEvent!.details!)).toMatchObject({
      before: { status: "confirmed" },
      after: { status: "seated" },
      changes: {
        status: { before: "confirmed", after: "seated" },
      },
    });
  });

  it("handles update windows that cross midnight", () => {
    expect(
      isWithinWindow(new Date("2026-11-29T23:30:00"), "22:00", "02:00"),
    ).toBe(true);
    expect(
      isWithinWindow(new Date("2026-11-29T03:00:00"), "22:00", "02:00"),
    ).toBe(false);
    expect(
      isWithinWindow(new Date("2026-11-29T04:00:00"), "02:00", "05:00"),
    ).toBe(true);
  });
});
