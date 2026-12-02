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
    6, 15, 10, 9, 9, 7,
  ]);
  const admin = await db
    .selectFrom("users")
    .select(["name", "must_change_pin"])
    .where("tenant_id", "=", tenant.id)
    .where("name", "=", "Admin")
    .executeTakeFirstOrThrow();
  expect(admin.must_change_pin).toBe(1);
  const roomStatuses = await db
    .selectFrom("rooms")
    .select(["number", "status"])
    .where("tenant_id", "=", tenant.id)
    .orderBy("number")
    .execute();
  expect(roomStatuses).toEqual([
    { number: "101", status: "occupied" },
    { number: "102", status: "available" },
    { number: "103", status: "cleaning" },
    { number: "104", status: "maintenance" },
    { number: "201", status: "available" },
    { number: "202", status: "available" },
    { number: "301", status: "available" },
    { number: "302", status: "available" },
    { number: "303", status: "occupied" },
  ]);
  const bookings = await db
    .selectFrom("bookings")
    .select(["guest_name", "status", "source"])
    .where("tenant_id", "=", tenant.id)
    .orderBy("guest_name")
    .execute();
  expect(bookings).toEqual([
    { guest_name: "Amina Yusuf", status: "checked_in", source: "manual" },
    { guest_name: "Brian Otieno", status: "booked", source: "phone" },
    { guest_name: "Grace Wanjiku", status: "checked_in", source: "website" },
    { guest_name: "John Kamau", status: "cancelled", source: "walk_in" },
    { guest_name: "Lucy Achieng", status: "checked_out", source: "phone" },
    { guest_name: "Peter Mwangi", status: "booked", source: "booking_com" },
    { guest_name: "Sarah Njeri", status: "checked_out", source: "other" },
  ]);
  const bookingPayments = await db
    .selectFrom("booking_payments")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("tenant_id", "=", tenant.id)
    .executeTakeFirstOrThrow();
  expect(Number(bookingPayments.count)).toBe(7);
  const sampleDeposits = await db
    .selectFrom("booking_payments")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("tenant_id", "=", tenant.id)
    .where("kind", "=", "deposit")
    .executeTakeFirstOrThrow();
  expect(Number(sampleDeposits.count)).toBe(4);
  const roomOrders = await db
    .selectFrom("orders")
    .select(({ fn }) => fn.countAll<number>().as("count"))
    .where("tenant_id", "=", tenant.id)
    .where("booking_id", "is not", null)
    .executeTakeFirstOrThrow();
  expect(Number(roomOrders.count)).toBe(5);
  await db.destroy();
});
