# Edge updates

The edge checks GitHub Releases, downloads the release archive, verifies its
SHA-256 checksum, and leaves it staged. A host-side script applies the staged
archive during the configured window and rolls back if the new edge fails its
health check.

## Flow

1. **Check** — owner clicks *Check for updates* or the background loop runs.
   The edge reads the latest GitHub Release and finds
   `hospitality-pos-edge-*.tar.gz` plus `SHA256SUMS`.
2. **Stage** — the edge downloads the archive, verifies the checksum, writes
   `pending.json`, and records an `update_staged` system event. Staging is
   blocked while bills or shifts are open.
3. **Apply** — `scripts/apply-edge-update.sh` runs on the edge host (cron or
   systemd timer). It refuses to run outside the venue's update window unless
   `--force` is passed.
4. **Health check and rollback** — the script tags the current image as
   `hospitality-pos-edge:rollback`, loads and starts the new image, waits up to
   90 seconds for `/api/health`, and restores the rollback image if the new
   edge does not become healthy.

The edge API never replaces its own container. This avoids a half-applied
update when the API process is killed by the restart.

## Settings

Settings → Edge updates:

- **Download automatically** — when on, the edge checks every 30 minutes and
  stages a newer release without waiting for the owner.
- **Window start / end** — local server time, 24-hour `HH:MM`. Windows may cross
  midnight (`22:00` to `02:00`).
- **Check for updates** — manual feed check.
- **Download and verify** — manual staging.

## Host timer

Run every five minutes. The script exits without applying outside the window.

```cron
*/5 * * * * cd /opt/hospitality-pos && scripts/apply-edge-update.sh >>/var/log/hospitality-pos-update.log 2>&1
```

Systemd timer equivalent:

```ini
# /etc/systemd/system/hospitality-pos-update.service
[Service]
Type=oneshot
WorkingDirectory=/opt/hospitality-pos
ExecStart=/opt/hospitality-pos/scripts/apply-edge-update.sh
```

```ini
# /etc/systemd/system/hospitality-pos-update.timer
[Timer]
OnBootSec=5min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
```

Enable with `systemctl enable --now hospitality-pos-update.timer`.

## Environment

| Key | Default | Purpose |
| --- | --- | --- |
| `POS_UPDATE_REPO` | `AbelShikanda/hospitalitypos` | GitHub repository for release metadata |
| `POS_UPDATE_FEED_URL` | GitHub latest-release API | Override the feed (tests or mirror) |
| `POS_UPDATE_TOKEN` | none | Optional GitHub token for a private release repository |
| `POS_UPDATE_DIR` | beside the SQLite DB, `updates/` | Staged archives and `pending.json` |
| `POS_HEALTH_URL` | `http://127.0.0.1:4000/api/health` | Health probe used by the apply script |
| `POS_VERSION` | `dev` | Running edge version shown to the updater |

## API

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/updates?venue_id=` | owner, manager | Current version, latest release, staged update, window |
| `POST` | `/api/updates/check?venue_id=` | owner | Fetch the release feed |
| `POST` | `/api/updates/stage?venue_id=` | owner | Download and verify the archive |

There is deliberately no in-process apply endpoint. The host script is the only
component that can replace the container and perform rollback.

## Release assets

The release workflow must publish:

- `hospitality-pos-edge-<version>.tar.gz` — `docker save` archive.
- `SHA256SUMS` — includes the archive hash.

The updater rejects a release without `SHA256SUMS` or with a mismatched hash.
Image signatures (cosign/minisign) can be added later without changing the
staging contract.

## Limits

- Automatic apply requires Docker Compose and the edge image layout. Source
  checkouts must apply the release manually.
- Docker named volumes are read through the running container, so the host
  script can copy `pending.json` and the archive without a bind mount.
- A failed update leaves the previous image tagged
  `hospitality-pos-edge:rollback` for manual recovery.
