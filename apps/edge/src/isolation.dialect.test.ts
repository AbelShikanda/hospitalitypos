import { hashPin } from "@hpos/auth";
import { createDb, migrate, type Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import { afterAll, describe, expect, it } from "vitest";
import { createEdgeApp } from "./app.js";

const dialect = process.env.TEST_DB_DIALECT as
  | "postgres"
  | "mysql"
  | undefined;
const url = process.env.TEST_DATABASE_URL;

let db: Db | undefined;

afterAll(async () => {
  await db?.destroy();
});

async function addTenant(name: string) {
  if (!db) throw new Error("database not initialized");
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
      name: `${name} Owner`,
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
      tenant_id: tenantId,
      user_id: userId,
      role: "owner",
      created_at: now,
    })
    .execute();

  return { tenantId, userId, venueId };
}

async function login(
  app: ReturnType<typeof createEdgeApp>,
  tenantId: string,
  userId: string,
) {
  const response = await app.request("/api/auth/pin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tenant_id: tenantId, user_id: userId, pin: "1234" }),
  });
  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = setCookie.match(/hpos_session=([^;]+)/);
  return { response, cookie: match ? `hpos_session=${match[1]}` : "" };
}

describe.skipIf(!dialect || !url)(
  `tenant isolation on ${dialect ?? "unconfigured"}`,
  () => {
    it("returns only the authenticated tenant's venues", async () => {
      db = createDb({ dialect: dialect!, url: url! });
      await migrate(db);

      const alpha = await addTenant("Dialect Alpha");
      const beta = await addTenant("Dialect Beta");
      const app = createEdgeApp({ db, version: "test", webDist: null });
      const { response: loginResponse, cookie } = await login(
        app,
        alpha.tenantId,
        alpha.userId,
      );

      expect(loginResponse.status).toBe(200);
      expect(cookie).not.toBe("");

      const response = await app.request("/api/venues", {
        headers: { cookie },
      });
      expect(response.status).toBe(200);

      const venues = (await response.json()) as Array<{
        id: string;
        tenant_id: string;
        created_at: string;
      }>;
      expect(venues).toHaveLength(1);
      expect(venues[0]?.tenant_id).toBe(alpha.tenantId);
      expect(venues[0]?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(venues.map((venue) => venue.id)).not.toContain(beta.venueId);

      for (const stockEnabled of [false, true]) {
        const settings = await app.request("/api/settings", {
          method: "PATCH",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            venue_id: alpha.venueId,
            stock_enabled: stockEnabled,
            catering_levy_bps: 200,
          }),
        });
        expect(settings.status).toBe(200);
      }

      const saved = await app.request(
        `/api/settings?venue_id=${encodeURIComponent(alpha.venueId)}`,
        { headers: { cookie } },
      );
      expect(saved.status).toBe(200);
      await expect(saved.json()).resolves.toMatchObject({
        venue_id: alpha.venueId,
        stock_enabled: true,
        catering_levy_bps: 200,
      });
    });
  },
);
