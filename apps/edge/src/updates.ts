import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Db } from "@hpos/db";
import { newId } from "@hpos/domain";
import type { Context, Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "./auth.js";
import { resolveVenue } from "./context.js";
import { getVenueSettings } from "./settings.js";

const DEFAULT_REPO = "AbelShikanda/hospitalitypos";
const CHECKSUMS_ASSET = "SHA256SUMS";

interface ReleaseAsset {
  name: string;
  url: string;
}

export interface UpdateRelease {
  version: string;
  tag: string;
  name: string;
  notes: string;
  published_at: string | null;
  asset_name: string;
  asset_url: string;
  checksums_url: string | null;
}

export interface StagedUpdate {
  version: string;
  tag: string;
  asset_name: string;
  archive_path: string;
  sha256: string;
  previous_version: string;
  staged_at: string;
  update_auto: boolean;
  window_start: string;
  window_end: string;
}

export interface UpdateStatus {
  current_version: string;
  feed_url: string;
  latest: UpdateRelease | null;
  available: boolean;
  checked_at: string | null;
  error: string | null;
  staged: StagedUpdate | null;
  update_auto: boolean;
  window_start: string;
  window_end: string;
  in_window: boolean;
  apply_on_host: boolean;
}

export interface UpdateServiceOptions {
  currentVersion: string;
  feedUrl?: string;
  updateDir?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export class UpdateError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function defaultUpdateDir(): string {
  if (process.env.POS_UPDATE_DIR) return process.env.POS_UPDATE_DIR;
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl?.startsWith("file:")) {
    return join(dirname(databaseUrl.slice("file:".length)), "updates");
  }
  return "./data/updates";
}

function feedUrl(): string {
  if (process.env.POS_UPDATE_FEED_URL) return process.env.POS_UPDATE_FEED_URL;
  const repo = process.env.POS_UPDATE_REPO || DEFAULT_REPO;
  return `https://api.github.com/repos/${repo}/releases/latest`;
}

function versionParts(version: string): number[] {
  return version
    .replace(/^v/, "")
    .split(/[.+-]/)
    .map((part) => Number.parseInt(part, 10))
    .filter((part) => Number.isFinite(part));
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (candidate === current) return false;
  const next = versionParts(candidate);
  const now = versionParts(current);
  for (let index = 0; index < Math.max(next.length, now.length); index += 1) {
    const left = next[index] ?? 0;
    const right = now[index] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
}

export function minutesOfDay(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinWindow(
  now: Date,
  start: string,
  end: string,
): boolean {
  const startMinute = minutesOfDay(start);
  const endMinute = minutesOfDay(end);
  if (startMinute === null || endMinute === null) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  if (startMinute === endMinute) return true;
  if (startMinute < endMinute) {
    return current >= startMinute && current < endMinute;
  }
  return current >= startMinute || current < endMinute;
}

function parseChecksums(text: string, assetName: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line.trim());
    if (match && match[2] === assetName) return match[1].toLowerCase();
  }
  return null;
}

function safeVersion(version: string): string {
  return version.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function parseRelease(payload: unknown): UpdateRelease {
  if (!payload || typeof payload !== "object") {
    throw new UpdateError("release_invalid");
  }
  const record = payload as Record<string, unknown>;
  const tag = typeof record.tag_name === "string" ? record.tag_name : "";
  if (!tag) throw new UpdateError("release_tag_missing");
  const rawAssets = Array.isArray(record.assets) ? record.assets : [];
  const assets: ReleaseAsset[] = [];
  for (const raw of rawAssets) {
    if (!raw || typeof raw !== "object") continue;
    const asset = raw as Record<string, unknown>;
    if (
      typeof asset.name === "string" &&
      typeof asset.browser_download_url === "string"
    ) {
      assets.push({ name: asset.name, url: asset.browser_download_url });
    }
  }
  const edgeAsset = assets.find((asset) =>
    /^hospitality-pos-edge-.+\.tar\.gz$/.test(asset.name),
  );
  if (!edgeAsset) throw new UpdateError("edge_asset_missing");
  const checksums = assets.find((asset) => asset.name === CHECKSUMS_ASSET);
  return {
    version: tag.replace(/^v/, ""),
    tag,
    name: typeof record.name === "string" ? record.name : tag,
    notes: typeof record.body === "string" ? record.body : "",
    published_at:
      typeof record.published_at === "string" ? record.published_at : null,
    asset_name: edgeAsset.name,
    asset_url: edgeAsset.url,
    checksums_url: checksums?.url ?? null,
  };
}

export class UpdateService {
  private latest: UpdateRelease | null = null;
  private checkedAt: string | null = null;
  private error: string | null = null;
  private readonly feed: string;
  private readonly dir: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: UpdateServiceOptions) {
    this.feed = options.feedUrl ?? feedUrl();
    this.dir = options.updateDir ?? defaultUpdateDir();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  get currentVersion(): string {
    return this.options.currentVersion;
  }

  private headers(accept = "application/vnd.github+json"): HeadersInit {
    const token = process.env.POS_UPDATE_TOKEN;
    return {
      accept,
      "user-agent": "hospitality-pos-edge",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };
  }

  async check(): Promise<UpdateRelease | null> {
    this.checkedAt = this.now().toISOString();
    try {
      const response = await this.fetchImpl(this.feed, {
        headers: this.headers(),
      });
      if (!response.ok) throw new UpdateError(`feed_${response.status}`);
      this.latest = parseRelease((await response.json()) as unknown);
      this.error = null;
      return this.latest;
    } catch (error) {
      this.latest = null;
      this.error =
        error instanceof UpdateError
          ? error.code
          : error instanceof Error
            ? error.message
            : "update_check_failed";
      return null;
    }
  }

  async status(
    db: Db,
    tenantId: string,
    venueId: string,
  ): Promise<UpdateStatus> {
    const settings = await getVenueSettings(db, tenantId, venueId);
    const staged = await this.readStaged();
    const candidate = this.latest?.version ?? staged?.version ?? null;
    return {
      current_version: this.currentVersion,
      feed_url: this.feed,
      latest: this.latest,
      available: candidate
        ? isNewerVersion(candidate, this.currentVersion)
        : false,
      checked_at: this.checkedAt,
      error: this.error,
      staged,
      update_auto: settings.update_auto,
      window_start: settings.update_window_start,
      window_end: settings.update_window_end,
      in_window: isWithinWindow(
        this.now(),
        settings.update_window_start,
        settings.update_window_end,
      ),
      apply_on_host: true,
    };
  }

  async busy(db: Db, tenantId: string): Promise<{ orders: number; shifts: number }> {
    const [openOrders, openShifts] = await Promise.all([
      db
        .selectFrom("orders")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("status", "not in", ["closed", "voided"])
        .execute(),
      db
        .selectFrom("shifts")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("status", "=", "open")
        .execute(),
    ]);
    return { orders: openOrders.length, shifts: openShifts.length };
  }

  async stage(
    db: Db,
    tenantId: string,
    venueId: string,
    userId: string,
  ): Promise<StagedUpdate> {
    const settings = await getVenueSettings(db, tenantId, venueId);
    const busy = await this.busy(db, tenantId);
    if (busy.orders > 0 || busy.shifts > 0) {
      throw new UpdateError("system_busy");
    }
    if (!this.latest) await this.check();
    const release = this.latest;
    if (!release) throw new UpdateError(this.error ?? "update_check_failed");
    if (!isNewerVersion(release.version, this.currentVersion)) {
      throw new UpdateError("update_not_available");
    }
    if (!release.checksums_url) throw new UpdateError("checksums_missing");

    const existing = await this.readStaged();
    if (existing?.version === release.version) return existing;

    const checksumsResponse = await this.fetchImpl(release.checksums_url, {
      headers: this.headers("application/octet-stream"),
    });
    if (!checksumsResponse.ok) throw new UpdateError("checksums_download_failed");
    const expected = parseChecksums(
      await checksumsResponse.text(),
      release.asset_name,
    );
    if (!expected) throw new UpdateError("checksum_missing");

    const archiveResponse = await this.fetchImpl(release.asset_url, {
      headers: this.headers("application/octet-stream"),
    });
    if (!archiveResponse.ok) throw new UpdateError("asset_download_failed");
    const bytes = Buffer.from(await archiveResponse.arrayBuffer());
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== expected) throw new UpdateError("checksum_mismatch");

    await mkdir(this.dir, { recursive: true });
    const archivePath = join(
      this.dir,
      `hospitality-pos-edge-${safeVersion(release.version)}.tar.gz`,
    );
    const temporary = `${archivePath}.part`;
    await writeFile(temporary, bytes);
    await rename(temporary, archivePath);
    await rm(join(this.dir, "pending.json"), { force: true });

    const staged: StagedUpdate = {
      version: release.version,
      tag: release.tag,
      asset_name: release.asset_name,
      archive_path: archivePath,
      sha256: actual,
      previous_version: this.currentVersion,
      staged_at: this.now().toISOString(),
      update_auto: settings.update_auto,
      window_start: settings.update_window_start,
      window_end: settings.update_window_end,
    };
    await writeFile(
      join(this.dir, "pending.json"),
      JSON.stringify(staged, null, 2),
    );
    await db
      .insertInto("system_events")
      .values({
        id: newId(),
        tenant_id: tenantId,
        user_id: userId,
        action: "update_staged",
        details: JSON.stringify({
          version: staged.version,
          asset: staged.asset_name,
          sha256: staged.sha256,
        }),
        created_at: staged.staged_at,
      })
      .execute();
    return staged;
  }

  async autoStage(
    db: Db,
    tenantId: string,
    venueId: string,
  ): Promise<StagedUpdate | null> {
    const settings = await getVenueSettings(db, tenantId, venueId);
    if (!settings.update_auto) return null;
    const existing = await this.readStaged();
    if (existing && isNewerVersion(existing.version, this.currentVersion)) {
      return existing;
    }
    await this.check();
    if (!this.latest) return null;
    if (!isNewerVersion(this.latest.version, this.currentVersion)) return null;
    const busy = await this.busy(db, tenantId);
    if (busy.orders > 0 || busy.shifts > 0) return null;
    const owner = await db
      .selectFrom("memberships")
      .select("user_id")
      .where("tenant_id", "=", tenantId)
      .where("role", "=", "owner")
      .executeTakeFirst();
    if (!owner) return null;
    return this.stage(db, tenantId, venueId, owner.user_id);
  }

  async readStaged(): Promise<StagedUpdate | null> {
    try {
      const raw = await readFile(join(this.dir, "pending.json"), "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") return null;
      const record = parsed as Record<string, unknown>;
      if (
        typeof record.version !== "string" ||
        typeof record.archive_path !== "string" ||
        typeof record.sha256 !== "string"
      ) {
        return null;
      }
      return parsed as StagedUpdate;
    } catch {
      return null;
    }
  }
}

function errorResponse(context: Context<AppEnv>, code: string) {
  if (code === "system_busy") return context.json({ error: code }, 409);
  if (code === "update_not_available") return context.json({ error: code }, 409);
  if (code === "checksum_mismatch") return context.json({ error: code }, 422);
  if (code === "checksums_missing" || code === "checksum_missing") {
    return context.json({ error: code }, 422);
  }
  return context.json({ error: code }, 502);
}

export function registerUpdateRoutes(
  app: Hono<AppEnv>,
  db: Db,
  updates: UpdateService,
) {
  app.get(
    "/api/updates",
    requireAuth(db),
    requireRole("owner", "manager"),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      return context.json(await updates.status(db, auth.tenantId, venue.id));
    },
  );

  app.post(
    "/api/updates/check",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      await updates.check();
      return context.json(await updates.status(db, auth.tenantId, venue.id));
    },
  );

  app.post(
    "/api/updates/stage",
    requireAuth(db),
    requireRole("owner"),
    async (context) => {
      const auth = context.get("auth");
      const venue = await resolveVenue(
        db,
        auth.tenantId,
        context.req.query("venue_id"),
      );
      if (!venue) return context.json({ error: "venue_not_found" }, 404);
      try {
        await updates.stage(db, auth.tenantId, venue.id, auth.userId);
        return context.json(await updates.status(db, auth.tenantId, venue.id));
      } catch (error) {
        return errorResponse(
          context,
          error instanceof UpdateError ? error.code : "update_stage_failed",
        );
      }
    },
  );
}
