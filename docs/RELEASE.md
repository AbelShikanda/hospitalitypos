# Release checklist

## Build artifacts

Run the release build locally or from CI:

```bash
pnpm release:build                  # uses package.json version, or a timestamp
pnpm release:build 1.2.3            # explicit version
POS_RELEASE_TAG=v1.2.3 pnpm release:build
```

Outputs land in `release/<tag>/`:

- `hospitality-pos-web-<version>.zip` — hosted/PWA static build.
- `hospitality-pos-edge-<version>.tar.gz` — `docker save` archive of the edge image.
- `changelog.json` — notes shown by the in-app update banner.
- `SHA256SUMS` — checksums for the files above.

For a quick artifact-only check without Docker:

```bash
POS_SKIP_DOCKER_IMAGE=1 POS_SKIP_INSTALL=1 pnpm release:build 0.0.1-test
```

## CI

Pushing a tag such as `v1.2.3` runs the full test matrix, builds the release
artifacts, uploads them as a workflow artifact, and creates a GitHub Release with
the generated notes. The release job does not publish GitHub Pages yet; the hosted
demo still needs the IndexedDB repository adapter.

## Docker

```bash
docker compose -f docker/edge/docker-compose.yml up -d --build
```

The compose service uses a named `edge-data` volume for SQLite and keeps
`restart: "no"` so Settings → Shut down leaves the server stopped until an
operator starts it again.

## Before tagging

- [ ] Version and `apps/web/public/changelog.json` agree.
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e && pnpm build`.
- [ ] Desktop shortcut installer is included in the release notes or bundle.
- [ ] Backup/restore and lifecycle drills pass on the target edge box.
