import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createDb } from "./dialect.js";
import { migrate } from "./migrate.js";
import { seedSamples } from "./sample.js";
import { seed } from "./seed.js";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("seeds sample data idempotently without changing the default admin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hpos-sample-"));
  dirs.push(dir);
  const db = createDb({ dialect: "sqlite", url: `file:${join(dir, "pos.db")}` });
  await migrate(db);
  await seed(db);
  await seedSamples(db);
  await seedSamples(db);

  const tenant = await db
    .selectFrom("tenants")
    .select("id")
    .orderBy("created_at")
    .executeTakeFirstOrThrow();
  const counts = await Promise.all([
    db
      .selectFrom("users")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("tenant_id", "=", tenant.id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("menu_items")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("tenant_id", "=", tenant.id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("dining_tables")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("tenant_id", "=", tenant.id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("stock_items")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("tenant_id", "=", tenant.id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("rooms")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("tenant_id", "=", tenant.id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("bookings")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("tenant_id", "=", tenant.id)
      .executeTakeFirstOrThrow(),
  ]);

  expect(counts.map((row) => Number(row.count))).toEqual([
    6, 15, 10, 9, 5, 2,
  ]);
  const admin = await db
    .selectFrom("users")
    .select(["name", "must_change_pin"])
    .where("tenant_id", "=", tenant.id)
    .where("name", "=", "Admin")
    .executeTakeFirstOrThrow();
  expect(admin.must_change_pin).toBe(1);
  const occupied = await db
    .selectFrom("rooms")
    .select("status")
    .where("tenant_id", "=", tenant.id)
    .where("number", "=", "101")
    .executeTakeFirstOrThrow();
  expect(occupied.status).toBe("occupied");
  await db.destroy();
});
