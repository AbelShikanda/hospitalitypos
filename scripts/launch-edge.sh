#!/usr/bin/env bash
# Start the Hospitality POS edge server (or the preview fallback) and open the
# app in a chrome-less window. Designed to be run from a desktop shortcut, so it
# must never require a terminal and must never open a console window.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

# Desktop sessions often start with a minimal PATH that omits user-level
# package managers. Resolve common pnpm locations so the shortcut works.
for dir in "$HOME/.local/share/pnpm" "$HOME/.local/bin" "/usr/local/bin"; do
  if [[ -d "$dir" && ":$PATH:" != *":$dir:"* ]]; then
    PATH="$dir:$PATH"
  fi
done
export PATH

PORT="${POS_PORT:-4000}"
HOST="${POS_HOST:-127.0.0.1}"
URL="http://${HOST}:${PORT}"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/hospitality-pos"
LOG="$STATE_DIR/launcher.log"
PID_FILE="$STATE_DIR/preview.pid"
COMPOSE_FILE="$ROOT/docker/edge/docker-compose.yml"
if [[ -f "$ROOT/docker/edge/docker-compose.release.yml" ]]; then
  COMPOSE_FILE="$ROOT/docker/edge/docker-compose.release.yml"
fi
mkdir -p "$STATE_DIR"

log() { printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" >>"$LOG"; }

notify() {
  log "NOTIFY: $*"
  if command -v notify-send >/dev/null 2>&1; then
    notify-send --app-name="Hospitality POS" "Hospitality POS" "$*" >/dev/null 2>&1 || true
  elif command -v osascript >/dev/null 2>&1; then
    osascript -e "display notification \"$*\" with title \"Hospitality POS\"" >/dev/null 2>&1 || true
  fi
}

detect_lan_ip() {
  if [[ -n "${POS_LAN_IP:-}" ]]; then
    printf '%s\n' "$POS_LAN_IP"
    return 0
  fi
  if [[ -n "${POS_HOST:-}" && "$POS_HOST" != "127.0.0.1" && "$POS_HOST" != "localhost" && "$POS_HOST" != "0.0.0.0" ]]; then
    printf '%s\n' "$POS_HOST"
    return 0
  fi

  local ip=""
  if command -v ip >/dev/null 2>&1; then
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit }}')"
  fi
  if [[ -z "$ip" ]] && command -v hostname >/dev/null 2>&1; then
    ip="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' | head -n 1 || true)"
  fi
  if [[ -z "$ip" ]] && command -v ipconfig >/dev/null 2>&1; then
    ip="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
  fi

  printf '%s\n' "$ip"
}

LAN_IP="$(detect_lan_ip)"
LAN_URL="http://${LAN_IP:-$HOST}:$PORT"

announce_lan_access() {
  if [[ -z "$LAN_IP" ]]; then
    log "Could not detect a LAN IP; set POS_LAN_IP to the edge machine address"
    notify "Could not detect a LAN IP. Set POS_LAN_IP and relaunch."
    return 0
  fi

  log "LAN access: $LAN_URL"
  notify "Tablets/PCs on this Wi-Fi: $LAN_URL"
  if [[ -f "$ROOT/scripts/lan-info.mjs" ]] && command -v node >/dev/null 2>&1; then
    node "$ROOT/scripts/lan-info.mjs" "$LAN_URL" 2>&1 | tee -a "$LOG" || true
  elif command -v qrencode >/dev/null 2>&1; then
    qrencode -t ANSIUTF8 "$LAN_URL" 2>&1 | tee -a "$LOG" || true
  else
    log "Install qrencode or Node.js for a terminal QR code"
  fi
}

healthy() {
  curl -fsS --max-time 2 "$URL/api/health" 2>/dev/null | grep -q '"status":"ok"'
}

open_app() {
  announce_lan_access
  if [[ "${POS_NO_OPEN:-0}" == "1" ]]; then
    log "POS_NO_OPEN=1; not opening a browser"
    return 0
  fi

  local browser
  for browser in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge brave-browser; do
    if command -v "$browser" >/dev/null 2>&1; then
      nohup "$browser" --app="$URL" --new-window --class=HospitalityPOS >/dev/null 2>&1 &
      log "Opened $browser --app=$URL"
      return 0
    fi
  done

  if [[ "$(uname -s)" == "Darwin" ]]; then
    for app in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
      if [[ -d "/Applications/$app.app" ]]; then
        nohup open -na "$app" --args --app="$URL" >/dev/null 2>&1 &
        log "Opened $app --app=$URL"
        return 0
      fi
    done
    nohup open "$URL" >/dev/null 2>&1 &
    log "Opened default browser $URL"
    return 0
  fi

  if command -v xdg-open >/dev/null 2>&1; then
    nohup xdg-open "$URL" >/dev/null 2>&1 &
    log "Opened default browser $URL"
    return 0
  fi

  notify "No browser found to open $URL"
  return 1
}

wait_healthy() {
  local tries="${1:-60}" i
  for ((i = 0; i < tries; i++)); do
    if healthy; then return 0; fi
    sleep 1
  done
  return 1
}

stop_preview() {
  if [[ -f "$PID_FILE" ]]; then
    local pid
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "${pid:-}" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      log "Stopped preview pid $pid"
    fi
    rm -f "$PID_FILE"
  fi
}

case "${1:-}" in
  --stop)
    stop_preview
    if command -v pkill >/dev/null 2>&1; then
      pkill -f "@hpos/edge start" 2>/dev/null || true
    fi
    if command -v fuser >/dev/null 2>&1; then
      fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
    fi
    if [[ -f "$COMPOSE_FILE" ]] && command -v docker >/dev/null 2>&1; then
      (cd "$ROOT" && docker compose -f "$COMPOSE_FILE" stop >>"$LOG" 2>&1) || true
    fi
    notify "Hospitality POS stopped."
    exit 0
    ;;
  --status)
    if healthy; then echo "running: $URL"; else echo "not running"; fi
    exit 0
    ;;
esac

if healthy; then
  log "Already running at $URL"
  open_app
  exit 0
fi

# Ensure the PWA build exists so the edge can serve the UI at /.
if [[ -f "$ROOT/apps/web/package.json" ]] && command -v pnpm >/dev/null 2>&1; then
  if [[ ! -f "$ROOT/apps/web/dist/index.html" ]]; then
    log "Building web PWA"
    (cd "$ROOT" && pnpm --filter @hpos/web build >>"$LOG" 2>&1) || log "Web build failed"
  fi
fi

# 1) Local dev edge (fastest when pnpm is available).
if [[ -f "$ROOT/apps/edge/package.json" ]] && command -v pnpm >/dev/null 2>&1; then
  log "Starting edge via pnpm"
  (cd "$ROOT" && nohup pnpm --filter @hpos/edge start >>"$LOG" 2>&1 & echo $! >"$PID_FILE")
  if wait_healthy 60; then open_app; exit 0; fi
  notify "Edge server did not become healthy. See $LOG"
  exit 1
fi

# 2) Docker Compose fallback for release bundles.
if [[ -f "$COMPOSE_FILE" ]] && command -v docker >/dev/null 2>&1; then
  if [[ "$COMPOSE_FILE" == *docker-compose.release.yml ]] &&
    ! docker image inspect hospitality-pos-edge:local >/dev/null 2>&1; then
    for archive in "$ROOT"/hospitality-pos-edge-*.tar.gz; do
      if [[ -f "$archive" ]]; then
        log "Loading edge image from $archive"
        docker load -i "$archive" >>"$LOG" 2>&1 || true
      fi
    done
  fi
  log "Starting edge via docker compose"
  if ! (cd "$ROOT" && docker compose -f "$COMPOSE_FILE" up -d >>"$LOG" 2>&1); then
    notify "Failed to start the edge server. See $LOG"
    exit 1
  fi
  if wait_healthy 90; then open_app; exit 0; fi
  notify "Edge server did not become healthy. See $LOG"
  exit 1
fi

# 3) Preview fallback so the shortcut works before the app is built.
if ! command -v node >/dev/null 2>&1; then
  notify "Node.js is required to start the app."
  exit 1
fi
log "Starting preview server"
nohup node "$ROOT/scripts/preview-server.mjs" --host "$HOST" --port "$PORT" >>"$LOG" 2>&1 &
echo $! >"$PID_FILE"
if wait_healthy 20; then open_app; exit 0; fi
notify "Preview server failed to start. See $LOG"
exit 1
