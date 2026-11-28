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

cp "$ROOT/apps/web/public/changelog.json" "$OUT/changelog.json"

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$OUT" && sha256sum ./* >SHA256SUMS)
else
  (cd "$OUT" && shasum -a 256 ./* >SHA256SUMS)
fi

printf 'Release %s written to %s\n' "$TAG" "$OUT"
(cd "$OUT" && ls -lh)
