#!/usr/bin/env bash
# Apply a staged edge update, verify health, and roll back on failure.
# Intended for a host cron/systemd timer. The edge API only checks and stages.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
if [[ -n "${POS_UPDATE_DIR:-}" ]]; then
  UPDATE_DIR="$POS_UPDATE_DIR"
elif [[ -f "$ROOT/docker/edge/docker-compose.release.yml" ]]; then
  UPDATE_DIR="$ROOT/edge-data/updates"
else
  UPDATE_DIR="$ROOT/apps/edge/data/updates"
fi
COMPOSE="$ROOT/docker/edge/docker-compose.yml"
if [[ -f "$ROOT/docker/edge/docker-compose.release.yml" ]]; then
  COMPOSE="$ROOT/docker/edge/docker-compose.release.yml"
fi
HEALTH_URL="${POS_HEALTH_URL:-http://127.0.0.1:4000/api/health}"
FORCE=0
[[ "${1:-}" == "--force" ]] && FORCE=1

log() { printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*"; }

field() {
  node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(String(p[process.argv[2]]??""))' "$1" "$2"
}

healthy() {
  curl -fsS --max-time 3 "$HEALTH_URL" 2>/dev/null | grep -q '"status":"ok"'
}

wait_healthy() {
  local tries="${1:-90}" i
  for ((i = 0; i < tries; i += 1)); do
    if healthy; then return 0; fi
    sleep 1
  done
  return 1
}

minute_of() {
  local value="$1"
  printf '%s' "$((10#${value:0:2} * 60 + 10#${value:3:2}))"
}

in_window() {
  local start="$1" end="$2" now start_minute end_minute current
  start_minute="$(minute_of "$start")"
  end_minute="$(minute_of "$end")"
  current="$(minute_of "$(date +%H:%M)")"
  now="$current"
  if [[ "$start_minute" -eq "$end_minute" ]]; then return 0; fi
  if [[ "$start_minute" -lt "$end_minute" ]]; then
    [[ "$now" -ge "$start_minute" && "$now" -lt "$end_minute" ]]
  else
    [[ "$now" -ge "$start_minute" || "$now" -lt "$end_minute" ]]
  fi
}

PENDING="$UPDATE_DIR/pending.json"
CONTAINER=""
if [[ ! -f "$PENDING" && -f "$COMPOSE" ]] && command -v docker >/dev/null 2>&1; then
  CONTAINER="$(cd "$ROOT" && docker compose -f "$COMPOSE" ps -q edge 2>/dev/null || true)"
  if [[ -n "$CONTAINER" ]] && docker exec "$CONTAINER" test -f /app/apps/edge/data/updates/pending.json >/dev/null 2>&1; then
    PENDING="$(mktemp)"
    docker exec "$CONTAINER" cat /app/apps/edge/data/updates/pending.json >"$PENDING"
  fi
fi

if [[ ! -f "$PENDING" ]]; then
  log "No staged update"
  exit 0
fi

VERSION="$(field "$PENDING" version)"
TAG="$(field "$PENDING" tag)"
ARCHIVE="$(field "$PENDING" archive_path)"
SHA256="$(field "$PENDING" sha256)"
PREVIOUS="$(field "$PENDING" previous_version)"
WINDOW_START="$(field "$PENDING" window_start)"
WINDOW_END="$(field "$PENDING" window_end)"

if [[ -z "$VERSION" || -z "$ARCHIVE" || -z "$SHA256" ]]; then
  log "Staged update is incomplete"
  exit 1
fi

if [[ "$FORCE" != "1" ]] && ! in_window "$WINDOW_START" "$WINDOW_END"; then
  log "Outside update window $WINDOW_START-$WINDOW_END; leaving update staged"
  exit 0
fi

if [[ ! -f "$ARCHIVE" && -n "$CONTAINER" ]]; then
  HOST_ARCHIVE="$(mktemp --suffix=.tar.gz)"
  if ! docker cp "$CONTAINER:$ARCHIVE" "$HOST_ARCHIVE" >/dev/null 2>&1; then
    log "Could not copy staged archive from the edge container"
    exit 1
  fi
  ARCHIVE="$HOST_ARCHIVE"
fi

if [[ ! -f "$ARCHIVE" ]]; then
  log "Staged archive not found: $ARCHIVE"
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL="$(sha256sum "$ARCHIVE" | awk '{print $1}')"
else
  ACTUAL="$(shasum -a 256 "$ARCHIVE" | awk '{print $1}')"
fi
if [[ "$ACTUAL" != "$SHA256" ]]; then
  log "Checksum mismatch for $ARCHIVE"
  exit 1
fi

if ! command -v docker >/dev/null 2>&1 || [[ ! -f "$COMPOSE" ]]; then
  log "Docker Compose is required for automatic apply; run the release manually"
  exit 1
fi

log "Applying edge $VERSION (previous $PREVIOUS)"
ROLLBACK_IMAGE="hospitality-pos-edge:rollback"
if docker image inspect hospitality-pos-edge:local >/dev/null 2>&1; then
  docker tag hospitality-pos-edge:local "$ROLLBACK_IMAGE"
fi

LOADED="$(docker load -i "$ARCHIVE" 2>&1)"
log "$LOADED"
NEW_IMAGE="$(printf '%s\n' "$LOADED" | sed -n 's/^Loaded image: //p' | tail -1)"
if [[ -z "$NEW_IMAGE" ]]; then
  NEW_IMAGE="hospitality-pos-edge:$VERSION"
fi
docker tag "$NEW_IMAGE" hospitality-pos-edge:local

(cd "$ROOT" && POS_VERSION="$VERSION" docker compose -f "$COMPOSE" up -d --force-recreate)
if wait_healthy 90; then
  log "Edge $VERSION is healthy"
  if [[ -n "$CONTAINER" ]]; then
    (cd "$ROOT" && docker compose -f "$COMPOSE" exec -T edge rm -f /app/apps/edge/data/updates/pending.json) >/dev/null 2>&1 || true
  else
    rm -f "$PENDING"
  fi
  exit 0
fi

log "Edge $VERSION failed its health check; rolling back to $PREVIOUS"
if docker image inspect "$ROLLBACK_IMAGE" >/dev/null 2>&1; then
  docker tag "$ROLLBACK_IMAGE" hospitality-pos-edge:local
  (cd "$ROOT" && POS_VERSION="$PREVIOUS" docker compose -f "$COMPOSE" up -d --force-recreate)
  if wait_healthy 90; then
    log "Rollback to $PREVIOUS is healthy"
  else
    log "Rollback also failed its health check"
  fi
else
  log "No rollback image was available"
fi
if [[ -n "$CONTAINER" ]]; then
  (cd "$ROOT" && docker compose -f "$COMPOSE" exec -T edge rm -f /app/apps/edge/data/updates/pending.json) >/dev/null 2>&1 || true
else
  rm -f "$PENDING"
fi
exit 1
