import { hashPin } from "@hpos/auth";
import { ulid } from "ulid";
import type { Kysely } from "kysely";
import type { Database } from "./schema.js";

const DEFAULT_ADMIN_NAME = "Admin";
const DEFAULT_ADMIN_PIN = "1234";

async function ensureAdmin(
  db: Kysely<Database>,
  tenantId: string,
  now: string,
): Promise<void> {
  const existing = await db
    .selectFrom("users")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .executeTakeFirst();
  if (existing) return;

  const userId = ulid();
  await db
    .insertInto("users")
    .values({
      id: userId,
      tenant_id: tenantId,
      name: DEFAULT_ADMIN_NAME,
      pin_hash: hashPin(DEFAULT_ADMIN_PIN),
      is_active: 1,
      must_change_pin: 1,
      created_at: now,
    })
    .execute();

  await db
    .insertInto("memberships")
    .values({
      id: ulid(),
      tenant_id: tenantId,
      user_id: userId,
      role: "owner",
      created_at: now,
    })
    .execute();
}

export async function seed(db: Kysely<Database>): Promise<void> {
  const existing = await db
    .selectFrom("tenants")
    .select("id")
    .orderBy("created_at")
    .executeTakeFirst();

  const now = new Date().toISOString();
  if (existing) {
    await ensureAdmin(db, existing.id, now);
    return;
  }

  const tenantId = ulid();
  const venueId = ulid();

  await db
    .insertInto("tenants")
    .values({ id: tenantId, name: "Hospitality POS", created_at: now })
    .execute();

  await db
    .insertInto("venues")
    .values({
      id: venueId,
      tenant_id: tenantId,
      name: "Main Venue",
      created_at: now,
    })
    .execute();

  await db
    .insertInto("venue_settings")
    .values({
      id: ulid(),
      tenant_id: tenantId,
      venue_id: venueId,
      stock_enabled: 1,
      tip_enabled: 0,
      tip_threshold_minor: 0,
      tip_percent: 0,
      catering_levy_bps: 0,
      update_auto: 0,
      update_window_start: "02:00",
      update_window_end: "05:00",
      reservation_min_deposit_minor: 100000,
      reservation_cancellation_percent: 50,
      booking_min_deposit_minor: 100000,
      booking_cancellation_percent: 100,
      check_in_minimum_percent: 50,
      created_at: now,
      updated_at: now,
    })
    .execute();

  for (const station of [
    { name: "Kitchen", type: "kitchen" },
    { name: "Bar", type: "bar" },
  ]) {
    await db
      .insertInto("stations")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        name: station.name,
        type: station.type,
        created_at: now,
      })
      .execute();
  }

  await ensureAdmin(db, tenantId, now);
}
