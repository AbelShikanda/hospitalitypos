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
- `hospitality-pos-desktop-<version>.zip` — launcher, shortcuts, release Compose
  file, and the edge image archive.
- `changelog.json` — notes shown by the in-app update banner.
- `SHA256SUMS` — checksums for the files above.

For a quick artifact-only check without Docker:

```bash
POS_SKIP_DOCKER_IMAGE=1 POS_SKIP_INSTALL=1 pnpm release:build 0.0.1-test
```

## Automatic releases

Releases are fully automated with semantic-release on `main`:

1. A push to `main` runs lint, typecheck, unit tests, build, Playwright and the
   PostgreSQL/MySQL migration matrix.
2. If all checks pass, semantic-release reads Conventional Commits since the
   last release. `feat` creates a minor release, `fix`/`perf` a patch, and a
   `BREAKING CHANGE:` footer a major release. Docs, tests, chores and CI-only
   changes do not create a release.
3. When a release is needed, semantic-release updates `package.json`,
   `apps/web/package.json`, `CHANGELOG.md` and
   `apps/web/public/changelog.json`, builds the web/edge/desktop artifacts,
   commits the version bump with `[skip ci]`, creates the `v<version>` tag, and
   publishes the GitHub Release with all assets attached.
4. The Pages workflow runs after CI succeeds and deploys the hosted demo from
   the latest `main`.

Do not create version tags or GitHub Releases by hand. To ship, merge/push a
Conventional Commit to `main` and wait for CI. If there is no meaningful change,
no release is created.

### Commit messages

Use `feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `build:`, `ci:`,
`chore:` or `revert:`. Mark breaking changes with `!` after the type or a
`BREAKING CHANGE:` footer.

## CI setup

One-time repository settings:

- **Settings → Actions → General**: allow GitHub Actions to run.
- **Settings → Pages → Build and deployment → Source: GitHub Actions**.
  The Pages workflow also requests automatic enablement, but the repository
  setting must allow GitHub Actions to manage Pages.
- If `main` is protected, allow GitHub Actions to push the release version
  commit or exempt the release workflow. Otherwise semantic-release cannot
  commit `CHANGELOG.md` and the version files.
- Keep the default workflow permissions restrictive; the release job requests
  `contents: write`, `issues: write` and `pull-requests: write` explicitly.

No `GH_TOKEN`/`GITHUB_TOKEN` secret needs to be created manually: the workflow
uses the built-in `GITHUB_TOKEN`. For a public repository, the edge updater also
needs no token.

## Docker

```bash
docker compose -f docker/edge/docker-compose.yml up -d --build
```

The compose service uses a named `edge-data` volume for SQLite and keeps
`restart: "no"` so Settings → Shut down leaves the server stopped until an
operator starts it again.

## Before merging to `main`

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e && pnpm test:e2e:hosted && pnpm build`.
- [ ] Commit message describes the user-visible change with a Conventional
      Commit prefix so semantic-release picks it up.
- [x] Desktop shortcut installer is included in the release bundle.
- [ ] Backup/restore and lifecycle drills pass on the target edge box.
