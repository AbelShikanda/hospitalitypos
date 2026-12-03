#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
VERSION="${1:-$(node -p "require('$ROOT/package.json').version")}"
TAG="${POS_RELEASE_TAG:-v$VERSION}"
OUT="${POS_RELEASE_DIR:-$ROOT/release/$TAG}"
IMAGE="hospitality-pos-edge:$VERSION"

if [[ "$VERSION" == "0.0.0" ]]; then
  if [[ -n "${POS_RELEASE_TAG:-}" ]]; then
    VERSION="${POS_RELEASE_TAG#v}"
  else
    VERSION="$(date -u +%Y%m%d%H%M)"
  fi
  TAG="${POS_RELEASE_TAG:-v$VERSION}"
  OUT="${POS_RELEASE_DIR:-$ROOT/release/$TAG}"
  IMAGE="hospitality-pos-edge:$VERSION"
fi

if [[ "${POS_SKIP_INSTALL:-0}" != "1" ]]; then
  (cd "$ROOT" && pnpm install --frozen-lockfile)
fi

(cd "$ROOT" && pnpm --filter @hpos/web build)

rm -rf "$OUT"
mkdir -p "$OUT"
(cd "$ROOT/apps/web/dist" && zip -qr "$OUT/hospitality-pos-web-$VERSION.zip" .)

if [[ "${POS_SKIP_DOCKER_IMAGE:-0}" != "1" ]]; then
  docker build -f "$ROOT/docker/edge/Dockerfile" -t "$IMAGE" "$ROOT"
  docker save "$IMAGE" | gzip -9 >"$OUT/hospitality-pos-edge-$VERSION.tar.gz"
fi

DESKTOP_TMP="$(mktemp -d)"
mkdir -p "$DESKTOP_TMP/docker/edge" "$DESKTOP_TMP/scripts" "$DESKTOP_TMP/docs" "$DESKTOP_TMP/edge-data"
touch "$DESKTOP_TMP/edge-data/.keep"
cp -a "$ROOT/packaging/." "$DESKTOP_TMP/packaging/"
cp "$ROOT/scripts/launch-edge.sh" "$DESKTOP_TMP/scripts/"
cp "$ROOT/scripts/lan-info.mjs" "$DESKTOP_TMP/scripts/"
cp "$ROOT/scripts/apply-edge-update.sh" "$DESKTOP_TMP/scripts/"
cp "$ROOT/scripts/install-desktop-shortcut.sh" "$DESKTOP_TMP/scripts/"
mkdir -p "$DESKTOP_TMP/node_modules"
cp -aL "$ROOT/node_modules/qrcode-terminal" "$DESKTOP_TMP/node_modules/"
cp "$ROOT/docker/edge/docker-compose.release.yml" "$DESKTOP_TMP/docker/edge/"
cp "$ROOT/docs/DESKTOP.md" "$ROOT/docs/UPDATES.md" "$DESKTOP_TMP/docs/"
if [[ -f "$OUT/hospitality-pos-edge-$VERSION.tar.gz" ]]; then
  cp "$OUT/hospitality-pos-edge-$VERSION.tar.gz" "$DESKTOP_TMP/"
fi
cat >"$DESKTOP_TMP/README.txt" <<'DESKTOP_README'
Hospitality POS desktop bundle

1. Install Docker.
2. Linux: run scripts/install-desktop-shortcut.sh
   Windows: right-click packaging/windows/Install-DesktopShortcut.ps1 and Run with PowerShell.
   macOS: run packaging/macos/install-desktop-app.sh
3. Double-click the Hospitality POS shortcut. The launcher loads the bundled edge
   image, starts it, and opens the app in a chrome-less window.

The edge data directory is edge-data/ beside this README. Back it up before moving
the install. Updates are staged in Settings and applied by scripts/apply-edge-update.sh
during the configured window; see docs/UPDATES.md.
DESKTOP_README
(cd "$DESKTOP_TMP" && zip -qr "$OUT/hospitality-pos-desktop-$VERSION.zip" .)
rm -rf "$DESKTOP_TMP"

cp "$ROOT/apps/web/public/changelog.json" "$OUT/changelog.json"

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$OUT" && sha256sum ./* >SHA256SUMS)
else
  (cd "$OUT" && shasum -a 256 ./* >SHA256SUMS)
fi

printf 'Release %s written to %s\n' "$TAG" "$OUT"
(cd "$OUT" && ls -lh)
