import { updateVenueSettingsSchema } from "@hpos/contracts";
import type { Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";

export interface VenueSettings {
  stock_enabled: boolean;
  tip_enabled: boolean;
  tip_threshold_minor: number;
  tip_percent: number;
  update_auto: boolean;
  update_window_start: string;
  update_window_end: string;
  reservation_min_deposit_minor: number;
  reservation_cancellation_percent: number;
  booking_min_deposit_minor: number;
  booking_cancellation_percent: number;
  check_in_minimum_percent: number;
}

export async function getVenueSettings(
  db: Db,
  tenantId: string,
  venueId: string,
): Promise<VenueSettings> {
  const row = await db
    .selectFrom("venue_settings")
    .selectAll()
    .where("tenant_id", "=", tenantId)
    .where("venue_id", "=", venueId)
    .executeTakeFirst();

  return {
    stock_enabled: row ? row.stock_enabled === 1 : true,
    tip_enabled: row ? row.tip_enabled === 1 : false,
    tip_threshold_minor: row?.tip_threshold_minor ?? 0,
    tip_percent: row?.tip_percent ?? 0,
    update_auto: row ? row.update_auto === 1 : false,
    update_window_start: row?.update_window_start ?? "02:00",
    update_window_end: row?.update_window_end ?? "05:00",
    reservation_min_deposit_minor:
      row?.reservation_min_deposit_minor ?? 100000,
    reservation_cancellation_percent:
      row?.reservation_cancellation_percent ?? 50,
    booking_min_deposit_minor: row?.booking_min_deposit_minor ?? 100000,
    booking_cancellation_percent: row?.booking_cancellation_percent ?? 100,
    check_in_minimum_percent: row?.check_in_minimum_percent ?? 50,
  };
}

export async function isStockEnabled(
  db: Db,
  tenantId: string,
  venueId: string,
): Promise<boolean> {
  return (await getVenueSettings(db, tenantId, venueId)).stock_enabled;
}

export function registerSettingsRoutes(app: Hono<AppEnv>, db: Db) {
  app.get("/api/settings", requireAuth(db), async (context) => {
    const auth = context.get("auth");
    const venue = await resolveVenue(
      db,
      auth.tenantId,
      context.req.query("venue_id"),
    );
    if (!venue) return context.json({ error: "venue_not_found" }, 404);

    return context.json({
      venue_id: venue.id,
      ...(await getVenueSettings(db, auth.tenantId, venue.id)),
    });
  });

  app.patch(
    "/api/settings",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const body = await context.req.json().catch(() => null);
      const parsed = updateVenueSettingsSchema.safeParse(body);
      if (!parsed.success) {
        return context.json({ error: "invalid_input" }, 400);
      }

      const auth = context.get("auth");
      const venue = await resolveVenue(db, auth.tenantId, parsed.data.venue_id);
      if (!venue) return context.json({ error: "venue_not_found" }, 404);

      const current = await getVenueSettings(db, auth.tenantId, venue.id);
      const next = {
        stock_enabled: parsed.data.stock_enabled ?? current.stock_enabled,
        tip_enabled: parsed.data.tip_enabled ?? current.tip_enabled,
        tip_threshold_minor:
          parsed.data.tip_threshold_minor ?? current.tip_threshold_minor,
        tip_percent:
          parsed.data.tip_percent === undefined
            ? current.tip_percent
            : Math.round(parsed.data.tip_percent),
        update_auto: parsed.data.update_auto ?? current.update_auto,
        update_window_start:
          parsed.data.update_window_start ?? current.update_window_start,
        update_window_end:
          parsed.data.update_window_end ?? current.update_window_end,
        reservation_min_deposit_minor:
          parsed.data.reservation_min_deposit_minor ??
          current.reservation_min_deposit_minor,
        reservation_cancellation_percent:
          parsed.data.reservation_cancellation_percent ??
          current.reservation_cancellation_percent,
        booking_min_deposit_minor:
          parsed.data.booking_min_deposit_minor ??
          current.booking_min_deposit_minor,
        booking_cancellation_percent:
          parsed.data.booking_cancellation_percent ??
          current.booking_cancellation_percent,
        check_in_minimum_percent:
          parsed.data.check_in_minimum_percent ??
          current.check_in_minimum_percent,
      };
      const now = new Date().toISOString();
      await db
        .insertInto("venue_settings")
        .values({
          id: newId(),
          tenant_id: auth.tenantId,
          venue_id: venue.id,
          stock_enabled: next.stock_enabled ? 1 : 0,
          tip_enabled: next.tip_enabled ? 1 : 0,
          tip_threshold_minor: next.tip_threshold_minor,
          tip_percent: next.tip_percent,
          update_auto: next.update_auto ? 1 : 0,
          update_window_start: next.update_window_start,
          update_window_end: next.update_window_end,
          reservation_min_deposit_minor: next.reservation_min_deposit_minor,
          reservation_cancellation_percent:
            next.reservation_cancellation_percent,
          booking_min_deposit_minor: next.booking_min_deposit_minor,
          booking_cancellation_percent: next.booking_cancellation_percent,
          check_in_minimum_percent: next.check_in_minimum_percent,
          created_at: now,
          updated_at: now,
        })
        .onConflict((conflict) =>
          conflict.columns(["tenant_id", "venue_id"]).doUpdateSet({
            stock_enabled: next.stock_enabled ? 1 : 0,
            tip_enabled: next.tip_enabled ? 1 : 0,
            tip_threshold_minor: next.tip_threshold_minor,
            tip_percent: next.tip_percent,
            update_auto: next.update_auto ? 1 : 0,
            update_window_start: next.update_window_start,
            update_window_end: next.update_window_end,
            reservation_min_deposit_minor: next.reservation_min_deposit_minor,
            reservation_cancellation_percent:
              next.reservation_cancellation_percent,
            booking_min_deposit_minor: next.booking_min_deposit_minor,
            booking_cancellation_percent: next.booking_cancellation_percent,
            check_in_minimum_percent: next.check_in_minimum_percent,
            updated_at: now,
          }),
        )
        .execute();

      return context.json({ venue_id: venue.id, ...next });
    },
  );
}
