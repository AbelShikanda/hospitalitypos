# Decisions

Architecture Decision Records (ADRs). Append-only: never delete, supersede.
Format: **Context → Decision → Consequences**. Status is one of
`Proposed`, `Accepted`, `Superseded by ADR-XXX`, `Deprecated`.

---

## ADR-001 — Stack overview

**Status:** Accepted

**Context:** We need one team (small, TypeScript-leaning) to ship a PWA, a
per-venue local server, a cloud API, device integrations and payments, while
keeping shared types and fast iteration.

**Decision:**

| Layer         | Choice                                                                 | Why                                                 |
| ------------- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| Language      | TypeScript (strict)                                                    | One language across PWA, edge node, cloud           |
| Monorepo      | pnpm workspaces + Turborepo                                            | Shared types/UI, cached CI                          |
| Web app       | React 19 + Vite + TanStack Router + TanStack Query                     | SPA fits offline PWA; no SSR needed                 |
| UI            | Tailwind CSS + shadcn/ui                                               | Touch-first, fast to build                          |
| PWA/offline   | vite-plugin-pwa (Workbox) + Dexie (IndexedDB)                          | Installable, local cache, optimistic UI             |
| Edge server   | Node.js + Hono + Kysely + SQLite                                       | Small footprint, runs on venue hardware             |
| Cloud API     | Hono + Kysely + Postgres or MySQL                                      | Multi-tenant control plane; dialect via env         |
| DB drivers    | `pg`, `mysql2`, `better-sqlite3`                                       | Pure-JS cloud drivers; no native builds on host     |
| Contracts     | Zod + OpenAPI                                                          | Typed boundaries; webhook validation                |
| Auth          | Better Auth (PIN for POS, email/OTP for admin)                         | Fast terminal login + secure admin                  |
| Jobs          | DB-backed queue + cron (cloud); in-process queue (edge)                | No Redis required on VPS/shared hosts               |
| Payments      | Daraja STK Push + manual M-Pesa ref + PDQ card-terminal bridge         | Kenya-first                                         |
| Printing      | ESC/POS via edge device bridge                                         | Browsers cannot print raw ESC/POS                   |
| Barcode       | Keyboard-wedge scanner                                                 | No driver needed                                    |
| Testing       | Vitest (unit) + Playwright (e2e) + MSW                                 | Confidence on critical money paths                  |
| Observability | Pino + Sentry + append-only audit log                                  | Debugging and money traceability                    |
| CI/CD         | GitHub Actions + Docker                                                | Reproducible builds                                 |
| Hosting       | Cloud: VPS (Docker) with Postgres/MySQL; Edge: Docker on venue mini PC | Offline-capable, cloud-optional, no paid dependency |

**Consequences:** Single language simplifies hiring and sharing. Node on the
edge is heavier than Go/Rust but keeps one toolchain. We accept running Docker
on venue hardware as an operational cost.

---

## ADR-002 — Local-first architecture with a per-venue edge node

**Status:** Accepted

**Context:** Venues lose internet during service. We must keep taking orders,
printing and settling payments. A pure browser PWA stores data per-device
(IndexedDB), which breaks shared tables/orders across multiple tablets, and it
cannot drive USB/network ESC/POS printers, cash drawers or card terminals.

**Decision:** Every venue runs an **edge node** — a small always-on machine on
the venue LAN (mini PC such as Intel N100, or Raspberry Pi 5 with SSD, on a UPS).
The edge node:

1. **Serves the PWA** (same build as the cloud) over the LAN, so tablets load it
   from `http://pos.local` and install it as a PWA.
2. **Owns the local source of truth** — SQLite database for the venue.
3. **Exposes the local API** consumed by tablets/KDS (relative `/api`).
4. **Bridges hardware** — ESC/POS printers, cash drawer kick, card terminal.
5. **Runs a sync worker** that pushes/pulls via an outbox/inbox to the cloud
   whenever internet is available.

The cloud is a **control plane**: tenant/venue management, catalog publishing,
aggregated reporting, backups, remote monitoring. It is never on the critical
path for taking an order or payment.

```
Tablets / KDS ──LAN──▶ Edge node (venue)              ──internet──▶ Cloud (optional)
 (browser PWA)         • serves PWA assets               • multi-tenant control plane
                       • local API + SQLite              • sync, backups, remote reports
                       • device bridge (printer,
                         drawer, card terminal)
                       • sync worker (outbox)
```

**Consequences:**

- Offline-first and shared multi-device state both work.
- Hardware integration is reliable (native libs on the edge, not WebUSB).
- Adds per-venue hardware cost, provisioning, updates and backups — mitigated by
  Docker images, auto-update, and cloud backup on reconnect.
- The PWA must be built to talk to a **relative** `/api` so the same bundle works
  on LAN and (for admin views) in the cloud.
- A venue can operate with **zero cloud** if needed; cloud sync is additive.

---

## ADR-003 — TypeScript monorepo

**Status:** Accepted

**Context:** PWA, edge node and cloud share domain logic (money, tax, order
state machine, validation) and types.

**Decision:** pnpm workspaces + Turborepo with packages:
`apps/web`, `apps/edge`, `apps/cloud`, `packages/db` (Kysely interface +
migrations), `packages/domain` (pure logic), `packages/contracts` (Zod/OpenAPI),
`packages/ui`, `packages/config`.

**Consequences:** Shared code must stay environment-agnostic in `domain`/
`contracts`. Enforce package boundaries with lint rules. Turborepo caching
keeps CI fast.

---

## ADR-004 — PWA frontend

**Status:** Accepted

**Context:** Primary device is a tablet; we want installability and no app-store
friction.

**Decision:** React 19 + Vite SPA, `vite-plugin-pwa` for service worker and
install, TanStack Router for routing, TanStack Query with IndexedDB persistence
(Dexie) for optimistic/local caching. Offline shell served by the edge node.
WebUSB considered only as an optional Android fallback, never the primary path.

**Consequences:** No SSR (not needed for POS). Must design explicit offline/online
and sync-status UI. Cache invalidation and optimistic updates need care on money
flows.

---

## ADR-005 — Data model and sync

**Status:** Accepted

**Context:** Local-first with eventual cloud sync; must avoid lost orders and
double-charged payments across outages.

**Decision:**

- IDs are **ULIDs** generated on the edge (sortable, offline-safe).
- Orders/payments are **append-only event streams** (state transitions recorded,
  not overwritten). Catalog/config is server-authoritative with LWW on sync.
- All mutating endpoints accept an **idempotency key**; payments are idempotent
  by design.
- Edge keeps an **outbox** of local mutations; cloud applies them idempotently
  and returns an **inbox** of server changes. Track sync cursors per device/venue.
- Money stored as **integer minor units** (KES cents) — never floats.
- Every row is **tenant-scoped** (`tenant_id`), venues scoped under tenant.
- Types are **portable across SQLite/Postgres/MySQL**: ULID `char(26)`, `bigint`
  money, `text` JSON, UTC timestamps; no reliance on `RETURNING` or native enums;
  upserts via Kysely `onConflict`.
- Start with a custom outbox/inbox sync; only evaluate **self-hostable OSS**
  engines if conflict volume justifies it (no paid sync service).

**Consequences:** More upfront work than a CRUD app, but correctness under
outage is the core promise. Requires disciplined migrations across SQLite,
Postgres and MySQL/MariaDB (ADR-015). Conflict rules must be documented per
entity.

---

## ADR-006 — Money, tax and rounding

**Status:** Accepted

**Context:** Financial correctness across splits, discounts, tips and VAT.

**Decision:** Integer minor units everywhere. VAT default 16% (Kenya),
configurable per venue and per item. Tax computed at bill/line level with a
documented rounding policy (round half up at the smallest unit, aggregated per
tax group). Splits allocate rounding remainder deterministically so the sum of
parts equals the whole. Tips and discounts are explicit line/bill adjustments
with audit entries.

**Consequences:** Domain package owns all arithmetic and is heavily unit-tested.
No money math in UI components.

---

## ADR-007 — Devices: printing, drawer, scanner, KDS

**Status:** Accepted

**Context:** Browsers cannot send raw ESC/POS or kick a cash drawer reliably.

**Decision:** The edge node exposes a **device bridge** (local HTTP + WebSocket):

- **Receipt printer:** ESC/POS via `node-thermal-printer` (USB/serial/network
  TCP 9100); 80mm receipts, 58mm fallback.
- **Cash drawer:** kick via printer ESC/POS pulse command.
- **Barcode scanner:** keyboard-wedge; the PWA captures keystrokes, no driver.
- **KDS:** another browser client on the LAN subscribed to the edge (WebSocket)
  for live tickets and status changes.
- **PDQ card terminal:** vendor SDK/HTTP hosted on the edge; PWA calls the bridge.

Print jobs are queued on the edge and retried; a failed print is surfaced, never
silently dropped.

**Consequences:** Device support is per-venue configuration (printer model,
connection, station routing). Need a small admin UI for device setup and test
prints.

---

## ADR-008 — Payments (Kenya-first)

**Status:** Accepted

**Context:** Most customers pay via M-Pesa; card terminals vary; internet may be
down at the venue.

**Decision:** Multiple payment methods with graceful degradation:

1. **Cash** — always works offline.
2. **Manual M-Pesa reference** — cashier records the customer's M-Pesa code;
   verification/reconciliation happens later (cloud or on reconnect). Works when
   the venue has no internet (the customer's phone does).
3. **Daraja STK Push** — Lipa na M-Pesa Online; requires the venue to reach
   Safaricom. Initiated via edge→cloud or edge→Daraja; callbacks validated and
   idempotent. Degrades to manual reference on failure.
4. **PDQ card terminal** — integrated through the edge device bridge; the
   terminal owns card capture so we stay out of PCI scope. Terminal connectivity
   is its own. Support three modes so any client terminal works: **integrated**
   (POS drives the terminal), **semi-integrated** (POS sends amount, terminal
   captures, result confirmed), and **standalone** (cashier records terminal ID,
   approval code, RRN/STAN and last4).

M-Pesa and PDQ are additive: cash and M-Pesa must keep working if the PDQ
terminal or its network is down, and vice versa. Daraja credentials and PDQ
credentials are stored per tenant, encrypted at rest, never in the client. All
payment attempts are recorded with provider refs, status and an audit trail. See
[`PAYMENTS.md`](./PAYMENTS.md) for the full method matrix and data model.

**Consequences:** Payment state machine must model pending/confirmed/failed/
cancelled/reversed. Reconciliation reports are essential. Daraja sandbox + rate
limits shape testing; PDQ settlement batches shape card reconciliation.

---

## ADR-009 — Multi-tenancy, auth and RBAC

**Status:** Accepted

**Context:** One SaaS serving many businesses, each with venues and staff.

**Decision:** Tenant → Venue → Membership model. Every query is tenant-scoped in
**app code** (mandatory) — this is the primary control. Postgres RLS is an optional
PG-only extra; MySQL has no equivalent, so never depend on it. Auth via Better
Auth: **PIN** login on POS terminals (fast), email/OTP for admins. Roles: Owner,
Manager, Cashier/Waiter, Kitchen, Platform Admin. Sensitive actions (voids,
discounts, refunds, shift close) require elevated roles and are audited.

**Consequences:** Tenant isolation must be tested explicitly on both dialects.
PIN sessions are device-bound and short-lived. Audit log is append-only.

---

## ADR-010 — Deployment, updates and backups

**Status:** Accepted

**Context:** Venues are non-technical environments; edge nodes need to be
maintained remotely.

**Decision:** Everything ships as **Docker images**. Edge node runs Docker
Compose (app + SQLite volume + watchdog). Auto-update via signed image tags with
rollback. Cloud runs on a **VPS via Docker** with Postgres or MySQL (both free);
PHP-only shared hosting is **not** a cloud target. Background work uses a
DB-backed queue triggered by cron — no Redis or WebSockets required in cloud.
Backups: local snapshot + encrypted upload to cloud on reconnect. Health/heartbeat
telemetry to cloud with venue consent. Recovery runbook documented before launch.

**Consequences:** Requires image signing, migration safety, and a remote-support
path. Edge devices must survive power loss (UPS) and reboot unattended. The only
expected recurring cost is the VPS (ADR-016).

---

## ADR-011 — Distribution: hosted demo + self-hosted edge, shippable from day one

**Status:** Accepted

**Context:** We want a public link people can try instantly, _and_ a
download-and-run bundle that works out of the box on real venue hardware. GitHub
Pages is static-only, so it cannot host the edge server, drive printers, or hold
shared multi-device state. Shipping must be a first-class concern, not a
post-launch chore.

**Decision:** One codebase, **two first-class modes**, selected at build/runtime:

1. **Hosted mode** — static build published to GitHub Pages (and any static
   host). Client-only: IndexedDB (Dexie) persistence, optional cloud API via
   config, seeded demo data. No printers, no shared LAN state, no server
   lifecycle controls — edge-only UI is feature-detected and hidden. Clearly
   labelled as a demo/standalone mode.
2. **Edge mode** — the same bundle served by the venue edge node over LAN. Full
   features (printers, drawer, KDS, shared tables, server lifecycle).

Mode detection: build-time `VITE_APP_MODE`, confirmed at runtime by probing
`/api/health` (present ⇒ edge). Data access goes through a **repository
interface** with two adapters (IndexedDB vs edge API); feature flags gate
edge-only capabilities.

**Releases (GitHub Releases) publish:**

- Hosted static zip + deployed Pages site.
- Edge bundle: Docker Compose + `start.sh` / `start.bat` / `start.ps1` launcher
  (checks Docker, bootstraps `.env`, seeds, starts, prints LAN URL + QR),
  `.env.example`, checksums, changelog.
- Optional future: single-binary edge (Bun/Node SEA) for non-Docker venues.

**Consequences:** Requires a storage abstraction and a feature-flag layer from
Phase 0. Base path must be configurable for Pages subpaths (router basename,
`import.meta.env.BASE_URL`, correct service-worker scope). Hosted mode must never
imply hardware or server controls. Test matrix covers both modes.

---

## ADR-012 — Version awareness and remote updates

**Status:** Accepted

**Context:** Installed PWAs and edge nodes go stale silently. Users must learn
about improvements and apply them safely without losing an open bill.

**Decision:**

- **Version injection:** build injects `__APP_VERSION__` = semver + git SHA +
  build time. Served at `/version.json` (static) and `/api/version`
  (`{ app, edge, schema, build }`).
- **PWA updates:** `vite-plugin-pwa` with `registerType: 'prompt'`. Poll for
  updates on an interval (default 15 min) and on focus/visibility. Show a
  **non-blocking banner** ("Update available — what's new"). **Never force a
  reload while a bill/order is open**; defer until idle, then offer
  "Update & reload". Manual "Check for updates" in Settings. Service worker
  precache keeps the splash/offline shell current.
- **Edge updates:** edge checks a signed image registry for newer tags; notifies
  admins and can auto-update in a configurable window (default: outside service
  hours) with automatic rollback on failed health checks.
- **Cloud:** signed releases, staged rollout, rollback.
- **Changelog** surfaced in the update prompt.

**Consequences:** Needs safe-reload logic tied to open orders/shifts, schema
compatibility checks between edge and app versions, and version telemetry. Update
UI must be testable in both hosted and edge modes.

---

## ADR-013 — Startup and splash experience

**Status:** Accepted

**Context:** First paint on a tablet should feel intentional and work offline,
including on cold start from the installed icon.

**Decision:**

- **OS-level splash:** web app manifest with name, icons (192/512/maskable),
  `theme_color`, `background_color`; iOS `apple-touch-startup-image` set per
  resolution plus `apple-mobile-web-app-capable`.
- **In-app splash:** logo, app version, and live status ("Starting…", "Offline",
  "Connecting to server"). Shown until local DB opens, auth is restored and the
  shell is ready; minimum ~600 ms to avoid a flash; fades out.
- Splash assets are **precached** so they render offline. If the edge is
  unreachable in edge mode, splash transitions to a retry/offline state rather
  than hanging (network probe has a timeout).

**Consequences:** Need an asset pipeline for many splash sizes; keep the splash
tiny and fast; never block startup on a network call.

---

## ADR-014 — Server lifecycle controls (restart / shut down)

**Status:** Accepted

**Context:** Operators need to stop the venue edge server deliberately (maintenance,
relocation, power-down) without exposing a dangerous control in normal UI.

**Decision:**

- Located in **Settings → Danger Zone** (deliberately out of the way), hidden in
  hosted mode: **Restart service** and **Shut down server**.
- Backed by `POST /api/system/restart` and `POST /api/system/shutdown`, which
  require **Owner** (the role with Settings access), **PIN re-authentication**,
  and a typed confirmation phrase (`RESTART` / `SHUT DOWN`).
- Blocked when there are open bills or an active shift; there is no force path.
- Shutdown is **graceful**: flush the sync outbox, close the listener, close
  SQLite, then exit. Printers open per job, so there are no persistent printer
  sockets to close.
- Docker restart policy is `no` for the app service so shutdown stays down;
  restarting requires a power cycle or `docker compose up -d`. The UI shows a
  **"Server stopped"** screen with restart instructions afterwards.
- Every lifecycle action is written to the append-only `system_events` audit
  table (schema 17).
- Endpoints are owner-only, rate-limited (5 attempts/minute/owner), and remain on
  the edge/LAN surface only. Hosted mode hides the Danger Zone.

**Consequences:** The PWA loses its backend after shutdown (expected). Remote
restart needs out-of-band access; cloud "wake" is not guaranteed. A maintenance
mode (soft stop, no process exit) may be added later.

---

## ADR-015 — Multi-dialect cloud DB (Kysely; Postgres or MySQL)

**Status:** Accepted

**Context:** A deployment may have Postgres or only MySQL/MariaDB (shared hosts
commonly ship MySQL; a VPS may run either). The edge runs SQLite. Drizzle schemas
are dialect-specific, so supporting all three would mean three schema trees and
three migration sets.

**Decision:**

- Standardize on **Kysely** for the data layer across edge (SQLite), cloud
  (Postgres) and cloud (MySQL/MariaDB).
- Cloud dialect is selected at runtime by `DB_DIALECT=postgres|mysql`; one
  `Database` interface and one set of code-based migrations.
- Drivers: `better-sqlite3` (edge), `pg` and `mysql2` (cloud) — pure-JS cloud
  drivers, no native builds on the host.
- Target **MySQL 8+ / MariaDB 10.6+**.
- **Portability rules:** ULID PKs as `char(26)` with binary/ASCII collation (or
  always uppercase); money `bigint`; JSON as `text`; UTC timestamps; no reliance
  on `RETURNING` or auto-increment; no native enums; no partial indexes; no
  `jsonb` operators; upserts via `onConflict`; normalize driver return types.
- CI runs migrations and isolation/sync tests against **both** Postgres and
  MySQL/MariaDB; edge tests on SQLite. `kysely-codegen` checks interface drift.

**Consequences:** True runtime portability with one query layer and no schema
duplication. We give up Drizzle's schema-as-code DX and must hand-maintain (or
generate) the DB types. Some PG-only niceties (RLS, `jsonb` queries) are off the
table for portable code.

---

## ADR-016 — Zero-cost baseline (no paid dependency to start)

**Status:** Accepted

**Context:** The project must not require a paid database, ORM, sync service or
status product to run. Drizzle and Kysely are both MIT-licensed and free; the
paid question is hosting, not the ORM.

**Decision:**

- The MVP runs with **no paid service**: OSS libraries, free DB engines
  (SQLite/Postgres/MySQL), free GitHub Pages demo, free Let's Encrypt TLS, and
  the custom outbox sync.
- No paid managed DB, hosted sync engine, or paid uptime/status service. If a
  free tier is used temporarily as a bridge, it must be documented and
  replaceable.
- The **VPS is the only expected recurring cost** (when cloud is enabled).
  Optional extras (domain, status page) use free/OSS options — e.g. self-hosted
  Uptime Kuma.
- Until the VPS exists, ship **edge-only** at zero cloud cost; cloud sync is
  additive and deferred (ADR-010).

**Consequences:** Cloud launches when the VPS is available rather than relying on
shared hosting (PHP-only hosts cannot run the Node API). Any new paid dependency
requires an ADR and explicit approval. Free-tier usage must not become a hidden
production dependency.

---

## ADR-017 — Visual identity: token-based luxury dark green (Proposed)

**Status:** Proposed (starting direction, not locked)

**Context:** The product needs a distinctive luxury hospitality look that still
serves speed, glanceability and offline operation. We want a direction that can
evolve without rewriting screens, and we want to allow restrained neon accents
without drifting into a gaming aesthetic.

**Decision:**

- Adopt a **luxury dark green** visual identity: deep forest green/charcoal
  surfaces, warm ivory text, controlled green accents, independent status
  colours. The light theme is a deliberate warm palette, not an inverted dark.
- Implement as **semantic design tokens** in `packages/ui` (CSS variables →
  Tailwind → shadcn aliases). Components never hardcode hex.
- Allow an **optional neon accent layer, dark theme only**, restricted to
  active/alert moments; never a status colour and never on large surfaces.
- No purple/violet/magenta brand colours.
- Accessibility gates: normal text ≥4.5:1, large ≥3:1, UI components ≥3:1;
  status always paired with icon/text; reduced-motion respected.
- Values are **defaults** and may be tuned; the direction is recorded here, the
  exact palette lives in `docs/VISUAL-IDENTITY.md`.

**Consequences:** Screens stay consistent and rebrandable via tokens. Design
changes need contrast checks and a doc update, not component rewrites. A future
brand overhaul supersedes this ADR.

---

## ADR-018 — Desktop distribution: PWA app window + no-console shortcuts

**Status:** Accepted

**Context:** Users must be able to start the POS from a desktop shortcut without
ever seeing a command prompt or terminal.

**Decision:**

- The desktop app is the PWA running in a Chrome/Edge **app-mode window**, served
  by the local edge. A native Tauri wrapper is optional later.
- Every release ships launchers + installers for:
  - **Linux** — `.desktop` with `Terminal=false`.
  - **Windows** — `wscript.exe` + hidden PowerShell (no console).
  - **macOS** — a `.app` bundle (no Terminal).
- The launcher starts the edge via Docker Compose, or a branded preview before
  the app exists, waits for `/api/health`, opens the app window, and logs to a
  file. It never opens a console.
- `POS_NO_OPEN=1` allows headless testing of launchers.
- The requirement is documented in `docs/DESKTOP.md` and enforced by a release
  checklist item.

**Consequences:** Users get a familiar double-click experience on every OS.
Packaging adds per-OS assets to every release. A future native wrapper only
replaces the window shell, not the launcher logic.

---

## ADR-019 — Auth: edge PIN sessions first, Better Auth later

**Status:** Accepted

**Context:** Venue staff log in with a short PIN after selecting their name on a
shared tablet. The edge must authenticate with no internet. Better Auth assumes
globally unique usernames/emails and is strongest for email/OAuth flows; staff
codes are only unique **within a tenant**, and PIN login is a tenant-scoped staff
pick, not a global account login.

**Decision:** Ship a small, auditable auth layer in `packages/auth` for the edge:

- PINs hashed with scrypt (per-user salt); 4–8 digit format.
- Login is `tenant_id` + `user_id` + PIN; the user must belong to the tenant.
- Sessions are random 256-bit tokens stored **hashed** (SHA-256) in a `sessions`
  table, with `tenant_id`, `user_id`, optional `device_id`, expiry (12h) and
  revocation. Logout revokes the row.
- Delivery is an `httpOnly`, `SameSite=Lax` cookie (Bearer accepted for API
  clients); roles come from the user's membership and are normalized
  (`owner`/`manager`/`cashier`/`waiter`/`kitchen`).
- Tenant-scoping middleware resolves the session tenant; routes never accept a
  tenant id from the request body for scoped data.

Better Auth remains the plan for **cloud admin** email/OTP and future OAuth. It
is not a dependency of the edge login path.

**Consequences:** We own rate limiting, CSRF and security review for PIN login.
No social/OAuth on the edge. The session table is portable across SQLite,
Postgres and MySQL, and can later be bridged to Better Auth for cloud admins.

---

## ADR-020 — Menu and order prices are VAT-inclusive

**Status:** Accepted

**Context:** Kenyan hospitality prices are normally displayed to the customer as
the amount to pay, including VAT. Order bills also need a subtotal/tax/total
breakdown, and different menu items may carry different tax rates later.

**Decision:**

- Menu items and per-venue price overrides are stored as **VAT-inclusive** minor
  units; each item carries a `tax_rate` (default 16).
- Order line totals and the order total are VAT-inclusive. `orderTotals()` in
  `packages/domain` derives the net and VAT components per line with
  `extractVAT()`.
- The edge stores `subtotal_minor` (net), `tax_minor` and `total_minor`
  (gross) on each order.
- No exclusive-tax display mode ships in Phase 1. If a future market needs it,
  add an explicit tax-basis field rather than reinterpreting prices.

**Consequences:** The price shown on the menu is the price charged; the bill
breakdown is derived and testable. Tax-rate changes must be explicit per item,
and rounding is handled centrally in `packages/domain`.

---

## ADR-021 — Order mutations are idempotent

**Status:** Accepted

**Context:** Tablets retry requests when the LAN drops or a response is lost.
Order creation must not create duplicate orders or double-occupy a table, and
status retries must not fail just because the first response was lost.

**Decision:**

- `POST /api/orders` accepts an optional client-generated `idempotency_key`
  (8–128 chars). The key is stored on the order and is unique per tenant.
- Replaying the same key returns the existing order instead of creating a new
  one. A key reused for another venue returns `409 idempotency_conflict`.
- `POST /api/orders/:id/send` returns the order when it is already at or beyond
  `sent`; repeating a status transition returns the order when it is already in
  that state.
- The PWA generates one key per cart and rotates it whenever the cart changes,
  so a network retry reuses the key while a genuinely new order gets a new one.

**Consequences:** Order creation is safe to retry on flaky venue WiFi. The
outbox worker can later reuse the same keys when replaying queued mutations.
The unique index allows multiple `NULL` keys for older rows and imports.

---

## ADR-022 — Open tabs append rounds; item status drives firing

**Status:** Accepted

**Context:** A table stays open across several rounds. Waiters need to reopen an
occupied table, add drinks or dessert, and fire only the new items without
resending food that is already in the kitchen.

**Decision:**

- `POST /api/orders/:id/items` appends a round to any non-closed, non-voided
  order. New lines start as `pending`.
- `POST /api/orders/:id/send` fires only `pending` items. From `open` it also
  moves the order to `sent`; from a later state it keeps the order state so a
  kitchen progress state is not regressed.
- Appends carry an optional idempotency key stored on the `items_added` event,
  unique per tenant. Replaying the same append returns the existing order.
- The PWA reopens a tab from the floor or the open-orders list, shows the
  existing bill read-only, and treats the cart as the next round.

**Consequences:** Item-level status is the source of truth for kitchen rounds;
order-level status is the overall tab state. KDS routing can consume pending
items per station without reprinting earlier rounds.

---

## ADR-023 — Courses are item metadata used for firing

**Status:** Accepted

**Context:** Restaurants and bars fire starters before mains and send drinks
separately. The kitchen needs round-level control without splitting the tab.

**Decision:**

- Each menu item has a `course` (`starter`, `main`, `dessert`, `drink`,
  `other`), defaulting to `main`. Order items snapshot it at sale time.
- `POST /api/orders/:id/send` accepts an optional `course`. With a course, only
  pending items of that course are fired; without one, all pending items fire.
- The order state transitions to `sent` on the first firing and keeps its later
  state when additional courses are fired.
- The PWA labels menu and cart items by course and exposes a “Fire course”
  selector.

**Consequences:** Kitchen rounds can be staged from one tab. Item status remains
the source of truth for what has been fired; course is immutable on the order
line so later menu edits do not reshuffle existing tickets.

---

## ADR-024 — Table moves and merges are audited mutations

**Status:** Accepted

**Context:** Guests change tables or ask to combine bills. The floor status must
stay consistent, and a retry after a dropped response must not move a tab twice
or merge it twice.

**Decision:**

- `POST /api/orders/:id/move` accepts a target table (or `null` for takeaway),
  frees the old table, occupies the new one and records a `moved` event.
- `POST /api/orders/:id/merge` moves all source items into the target order,
  recomputes the target total, closes the source order, frees its table and
  records `merged_out` / `merged_in` events.
- Both endpoints accept an optional idempotency key stored on the target event;
  replays return the resulting order.
- The PWA exposes both actions on an open tab and refreshes the floor on
  completion.

**Consequences:** The floor view can be derived from table status plus active
orders. Merged tabs keep the target order number while both original numbers
remain in the audit trail.

---

## ADR-025 — PWA writes are optimistic and queued locally

**Status:** Accepted

**Context:** Venue WiFi and the edge box can blink mid-service. A waiter must not
lose an order because a fetch failed, and creating an order then firing it in
two calls creates a dependency that is hard to replay safely.

**Decision:**

- Order creation accepts a client-generated `id`; append accepts a combined
  `send` flag plus optional `course`, so one queued mutation can both save and
  fire the right items.
- The PWA writes every order mutation to a localStorage outbox first, then
  flushes sequentially on demand, on `online`, on focus and on a timer.
- Each queued request carries an idempotency key; server replays return the
  original result, so retries never duplicate orders or rounds.
- The UI renders the resulting order optimistically and shows a queued count in
  the top bar. The floor refreshes when the queue drains.

**Consequences:** A dropped LAN response no longer blocks the waiter. The
outbox is edge-only for now; the cloud sync worker can later consume the same
records. Failed requests stay queued and are surfaced through the queued count.

---

## ADR-026 — VAT-inclusive bills, untaxed tips and queued receipts

**Status:** Accepted

**Context:** Bills need discounts, tips and splits without losing the VAT
breakdown, and printers are optional local hardware that can be offline.

**Decision:**

- Discounts are allocated across VAT-inclusive lines by gross value using a
  largest-remainder method; VAT is re-derived per discounted line in
  `packages/domain`.
- Tips are added after tax and are not taxed. Splits use deterministic
  remainder allocation so the parts always sum to the payable amount.
- Receipts are rendered as 80mm text and ESC/POS bytes in `packages/domain`.
- The edge enqueues print jobs in SQLite and sends ESC/POS bytes to a raw TCP
  printer (`PRINTER_HOST`/`PRINTER_PORT`). Drawer kick is an ESC/POS pulse.
- Failed jobs stay visible in the PWA and can be retried without reprinting
  successful jobs.

**Consequences:** Bill math is testable without a printer. A missing printer
does not block selling; it produces a visible failed job. Station routing and
item/seat splits remain open for the KDS milestone.

---

## ADR-027 — Payments are append-only attempts with idempotent transitions

**Status:** Accepted

**Context:** Cash, M-Pesa references and PDQ approvals are recorded on a venue
LAN that may lose connectivity. A retry must not charge twice or overwrite
money history.

**Decision:**

- Each attempt is an append-only `payments` row with a tenant-unique
  idempotency key; transitions are separate `payment_events` rows.
- Cash confirms immediately. Manual M-Pesa and PDQ standalone start `pending`
  and are confirmed by an owner/manager. A PDQ attempt with an approval code
  records that reference without storing card data.
- Reversals are new events with a required reason; confirmed attempts are never
  edited or deleted.
- Outstanding is derived from confirmed payments only. Reconciliation groups
  attempts by method into expected, captured, pending and reversed totals.
- The PWA queues payment writes through the same outbox as orders.

**Consequences:** Money history is auditable and retry-safe. Daraja STK and
integrated PDQ remain online-only additions behind the same model.

---

## ADR-028 — Daraja credentials are encrypted per tenant

**Status:** Accepted

**Context:** STK Push needs consumer keys/secrets, a shortcode and a passkey.
These differ per tenant and must never reach the browser or logs.

**Decision:**

- Credentials are stored in `payment_credentials` as AES-256-GCM ciphertext.
  The key comes from `POS_SECRET_KEY`; without it a process-local random key is
  used for development.
- Only metadata (provider, environment, timestamps) is returned by the API.
- STK attempts start `pending`; a validated callback confirms or fails them by
  `CheckoutRequestID`. Unknown callbacks are rejected.
- Pending STK attempts older than two minutes are queried on an interval, with
  idempotent events so a late callback cannot double-confirm.

**Consequences:** A missing or wrong `POS_SECRET_KEY` makes saved credentials
unreadable after restart; production deployments must set it. Callbacks remain
tenant-scoped through the payment attempt rather than a client-supplied tenant.

---

## ADR-029 — Live tickets use SSE instead of WebSockets

**Status:** Accepted

**Context:** KDS tickets and waiter views need sub-second updates on the venue
LAN, but the edge already speaks HTTP and the zero-cost baseline avoids extra
runtime dependencies.

**Decision:**

- The edge publishes in-memory domain events for order mutations.
- `GET /api/kds/events` exposes them as Server-Sent Events, filtered by venue
  and station, with heartbeats and cleanup on disconnect.
- The PWA uses `EventSource` to refresh KDS and floor views. Writes still go
  through the outbox, so a queued change refreshes on flush as well.
- Station routing is snapshotted onto each order item at sale time, so later
  menu edits do not move existing tickets.

**Consequences:** Live updates need no WebSocket package or proxy upgrade.
SSE is one-way, which is sufficient for notifications; mutations continue over
normal HTTP. Multi-process edge deployments would need a shared event bus.

---

## ADR-030 — Shifts scope sales attribution and cash balancing

**Status:** Accepted

**Context:** Owners need to know who sold what and whether the cash drawer
balances at the end of a service, without a cloud service or spreadsheets.

**Decision:**

- A shift is opened by one staff member per venue; the edge rejects a second
  open shift for the same user and venue.
- Orders store `opened_by` and payments store `created_by`; the Z-report scopes
  both to the shift window and the staff member.
- Discounts, order voids, payment reversals and order close are role-gated.
  Discounts persist on the order with a reason and an audit event.
- Cash variance is counted cash minus confirmed cash payments. CSV export
  includes only non-sensitive payment references.

**Consequences:** Shift reports are reproducible from append-only order and
payment history. Multi-staff venues create one shift per staff member; a
manager can close another staff member's shift.

---

## ADR-031 — Stock depletion is an audited side effect of order items

**Status:** Accepted

**Context:** Recipes must deplete stock when a sale happens, but retried writes
and voids must not double-count or leave stock silently wrong.

**Decision:**

- Recipes link a menu item to a stock item with a fixed quantity per sold unit.
- Each sale writes a `sale` movement keyed by the order item ID and stock item;
  a unique index prevents duplicates.
- Voiding an order writes a compensating `void` movement for every sale.
  Manual adjustments and counts write `adjustment` movements with a reason.
- Low stock is derived from `quantity <= par_level`; no separate alert table.

**Consequences:** Stock can be reconstructed from movements. Counts correct
drift without rewriting history. Multi-location or supplier ordering remain
outside this phase.

---

## ADR-032 — Reports are derived, not cached

**Status:** Accepted

**Context:** Owners need sales, payment, item, staff and VAT views without a
separate warehouse or paid analytics service.

**Decision:**

- Reports are derived on demand from append-only orders, order items and
  payments, filtered by venue and date range.
- Tips are stored on the payment attempt so they appear in reports and CSV.
- VAT is re-derived per tax rate from VAT-inclusive line totals using the same
  `extractVAT()` helper as billing.
- CSV exports reuse the same derived data; no report tables are persisted.
- Date ranges accept `YYYY-MM-DD` or ISO timestamps.

**Consequences:** Reports are always consistent with source records and need no
rebuild job. Per-tenant aggregation is deferred to the cloud control plane.

---

## ADR-033 — Sync uses idempotent event replay with explicit cursors

**Status:** Accepted

**Context:** Edge nodes must sync order and payment history to a cloud control
plane that is optional, may be unavailable for days, and must never double-apply
an event.

**Decision:**

- Every material mutation writes an `outbox_events` row with a tenant-unique
  idempotency key. The edge worker pushes pending rows to the cloud and marks
  them synced only after success.
- The cloud stores inbound events in `inbox_messages`, keyed by the same
  idempotency key, and enqueues `cloud_jobs` for application. No Redis or
  WebSocket is required; `/internal/cron/run` drains the queue.
- Pull uses `sync_cursors` timestamps; edge catalog messages are applied
  idempotently to local menu tables.
- Conflict rules: idempotency wins first; for duplicate entity IDs the newest
  `created_at` wins for catalog/config. Financial order and payment records are
  never overwritten by a cloud pull — the edge remains source of truth.
- Bearer API tokens are hashed with SHA-256; raw tokens are shown once.

**Consequences:** A lost response cannot duplicate money events. The cloud can
aggregate synced events without accepting writes from the cloud back into the
edge ledger. Backup uploads and SSL deployment remain separate rollout steps.

---

## ADR-034 — Launch readiness separates automated and manual drills

**Status:** Accepted

**Context:** Some hardening can be proven in CI, but power loss, real printers
and venue internet outages require a person on site.

**Decision:**

- Automated tests cover outbox retention during cloud failure, tenant isolation
  across major routes and Daraja callback validation.
- Scripts provide repeatable load (`pnpm load:test`) and backup/restore drills
  (`pnpm backup:drill`).
- `docs/PROVISIONING.md` and `docs/LAUNCH.md` separate automated evidence from
  manual pilot sign-off.
- Manual drills must be recorded with date, operator and result before a venue
  goes live.

**Consequences:** No claim of pilot readiness is made from code alone. Remaining
manual items are explicit rather than implied.

---

## ADR-035 — Venue settings, feedback and role-aware navigation

**Status:** Accepted

**Context:** Venues differ in operating model: some track inventory, some do not;
owners and managers need an in-app channel for bugs and improvements; staff must
not see controls they cannot use.

**Decision:**

- A per-venue `venue_settings` row stores `stock_enabled` (default `true`).
  When disabled, sales skip stock depletion and the Stock navigation item is
  hidden, while historical stock data remains intact.
- Settings endpoints are readable by any signed-in staff member and writable by
  the owner only. Writes are upserts keyed by tenant + venue.
- Floor, menu and stock management are owner-only. Table names are unique per
  venue; deletion is refused while an order is open.
- Feedback is tenant-scoped, visible to owner/manager only, and records category,
  subject, message, author and status.
- The web shell derives visible navigation from role and venue settings; direct
  API access is still role-checked server-side.
- PIN login failures are rate limited in memory per tenant + staff (5 failures
  per 60 seconds) and return `429 too_many_attempts`.

**Consequences:** Owners control configuration while managers keep day-to-day
staff and shift work. A venue can run without inventory discipline. In-memory
rate limiting is per edge process; a multi-process deployment would need shared
storage.

## ADR-036 — Operational roles, owner controls and waiter tips

**Status:** Superseded by ADR-043 for housekeeping navigation

**Context:** Venues need department-specific access (housekeeping never handles
cash), waiters must not see each other's tabs, and staff administration must not
grant configuration powers to managers. Owners also want a simple per-waiter
incentive tied to sales.

**Decision:**

- Roles are `owner`, `manager`, `cashier`, `waiter`, `kitchen`, `housekeeping`.
  Only active users are returned by bootstrap and can hold a PIN session.
  Kitchen staff get KDS and Shifts; housekeeping gets Shifts only (superseded by
  ADR-043, which adds Rooms and the room-service delivery queue).
- A dedicated Staff page lets owner and manager list/create/update staff and
  change roles. Only the owner may delete users or grant owner/manager roles.
  Self and last-owner deletion are refused. Manager navigation contains Staff
  but no Settings page.
- Owners alone may change venue settings (including tips), stock, menu, floor
  plan and tables. Managers keep reports, staff, feedback and shift operations.
- Waiters may only list/open their own orders and mutate their own open tabs;
  payment and report endpoints are similarly scoped. The owner login screen
  separates owner cards from other staff.
- Shifts record optional clock-in/out notes and automatic timestamps. Cash float
  and counted cash apply only to owner/manager/cashier; waiter, kitchen and
  housekeeping values are forced to zero. Owners review history and Z-reports
  only; they do not clock in or out.
- Waiter tips are owner-configured (`tip_enabled`, `tip_threshold_minor`,
  `tip_percent`) and computed on each waiter's net sales above the threshold
  within a shift; the result appears in the shift report. Tips are not taxed as
  sales and are applied once per bill even when the bill is split across
  payments.

- Stock navigation is visible to owner and manager only while the owner has
  stock management enabled; turning it off hides it for everyone, including the
  owner, while history remains intact.

**Consequences:** Configuration stays with the owner, department roles have
least-privilege access, and tips are explainable from shift sales. Per-bill
payment splits are visible individually while venue-wide payment mix is hidden
from waiters.

## ADR-037 — First-run Admin, station routing and accommodation

**Status:** Accepted

**Context:** A fresh venue must start with no demo data, the owner must not keep
the published default PIN, menus need clear kitchen/bar routing, and hotels need
rooms, bookings and guest folios without weakening cash controls.

**Decision:**

- A fresh database seeds one tenant, one venue, Kitchen/Bar stations and one
  `Admin` owner with PIN `1234`. The Admin has `must_change_pin = 1`; all API
  routes except auth, health and version return `pin_change_required` until
  `/api/auth/change-pin` succeeds. No demo menu, floor, tables or staff are
  seeded. Existing tenants without users receive the same Admin.
- Menu categories and items are owner CRUD. Categories cannot be deleted while
  they contain items. Item deletion removes modifier links and venue prices;
  station assignment is tenant-validated.
- Sending an order queues one kitchen ticket per assigned station and records
  station IDs on the `sent` event. KDS continues to filter tickets by station.
  The same idempotent station-ticket helper covers create-and-send and append-and-
  send, not only the explicit Send endpoint.
- Accommodation adds `room_types`, `rooms`, `bookings` and `booking_payments`.
  Orders may carry `booking_id`; kitchen charges are summed into the guest folio
  and paid at the booking level. Bar items are rejected for room charging and
  must be paid immediately. Check-out is refused while the folio balance is
  positive.
- Owner/manager/cashier manage bookings and payments; housekeeping can list rooms
  and bookings and change room status to available/cleaning/maintenance; waiters
  and kitchen have no room routes. Booking `source` is `manual` for now, leaving
  room for the external API contract.
- Shift history joins `users`/`memberships` so each row shows staff name, role,
  notes and cash amounts; role-based scoping is unchanged.

**Consequences:** A reset produces only a forced-change Admin, so demo data must
be created deliberately. Station tickets are queued automatically but physical
printer routing still depends on the configured bridge. Room folios reuse the
order/payment audit path for kitchen charges while accommodation payments have
their own append-only table.

## ADR-038 — Non-owner access requires an open shift

**Status:** Accepted

**Context:** Sales attribution and cash reports depend on an open shift, but
staff could previously browse and take orders before clocking in. The owner is a
reviewer, not an operational seller, and must not be blocked by shift state.

**Decision:**

- `requireAuth` rejects non-owner requests with `shift_required` (403) when the
  user has no open shift for the session tenant/venue context. Auth, shifts,
  health, version and bootstrap remain reachable so users can clock in or sign
  out.
- The web app shows a clock-in gate for non-owner sessions before the main
  shell. The gate captures the starting cash for cash roles and an optional
  note. Clocking out from the Shifts page returns the user to the gate.
- Owners bypass the gate and continue to review history and Z-reports without
  clocking in.

**Consequences:** Every non-owner sale is tied to an open shift, while the owner
can still operate the venue during setup. A lost session or closed shift
requires a deliberate clock-in before service resumes.

## ADR-039 — Sample data is an explicit, idempotent seeder

**Status:** Accepted

**Context:** A fresh install must not silently contain demo menu, floor, staff or
booking data, but demos and onboarding need realistic records. Running sample
data automatically on every startup would also duplicate records and mix with
real operations.

**Decision:**

- `pnpm db:seed` remains the minimal tenant/venue/default Admin seed.
- `pnpm db:seed:samples` runs the minimal seed first, then adds sample staff,
  menu categories/items/modifiers, areas/tables, stock/suppliers/recipes, room
  types/rooms and two bookings. It is idempotent by tenant-scoped names (and
  booking guest/date) and never changes the Admin PIN or forced-change flag.
- Sample staff use PIN `1234` and do not require a PIN change; the sample
  in-house booking occupies room 101 and has a fully covered deposit.
- The command is never called by startup, migrations or the E2E harness.

**Consequences:** Demos can be loaded deliberately and safely re-run, while a
production database stays empty until real data is entered.

## ADR-040 — External bookings use venue-scoped bearer tokens

**Status:** Accepted

**Context:** Channel partners need to create and cancel room bookings without a
staff session, while tenant isolation, idempotency and cash controls must stay
intact. Partner retries and duplicate submissions are normal.

**Decision:**

- `booking_channels` stores one row per venue channel with a SHA-256 token hash,
  active flag and last-used timestamp. Tokens are generated server-side,
  prefixed `hpos_bk_`, returned only once, and sent as a bearer token. Revoking
  deactivates the channel without deleting its historical bookings.
- External bookings add `bookings.channel_id` and `bookings.external_ref`.
  `external_ref` is required and idempotent per channel. Repeating a create
  returns the existing booking. `source` is `api`.
- Partners may pass a specific `room_id` or a `room_type_id` for automatic
  allocation. Allocation respects maintenance status and overlapping
  `booked`/`checked_in` stays. Rates default to the room type base rate.
- The API supports room-type listing, availability lookup, create, read and
  cancel. Check-in, folio charges, payments and check-out remain staff-only POS
  actions. Webhooks are deliberately deferred; partners poll the booking.
- Owner-only endpoints manage channels; managers and staff cannot mint tokens.

**Consequences:** A leaked token is limited to one venue's booking creation and
can be revoked immediately. Partner retries are safe, and external inventory
cannot bypass folio or cash controls.

## ADR-041 — Hosted demo uses an IndexedDB core adapter

**Status:** Accepted

**Context:** GitHub Pages cannot run the edge server, but the public demo must
still install as a PWA and show real ordering behaviour. The edge remains the
production path, so the hosted demo must not fork the UI or pretend to support
payments, printing or hardware.

**Decision:**

- The web app routes same-origin `/api/*` calls through an adapter. In edge mode
  it uses `fetch`; in hosted mode it uses an IndexedDB-backed demo service.
- Hosted mode auto-signs in as `Demo Owner`, bypassing PIN and shift gates. A
  banner states that data is sample-only and hardware is disabled.
- The demo persists menu categories/items, floor areas/tables, orders, order
  items, notes, discounts, status changes, move/merge and payments in
  IndexedDB. A seeded menu and floor are created on first load.
- Hosted navigation is limited to Tables, Orders, Bill and Menu. KDS, rooms,
  stock, reports, shifts, staff, settings, feedback and booking-channel tools
  remain edge-only. Receipt printing, drawer kick and KDS events are not started.
- The adapter is intentionally a fetch-shaped boundary rather than a new domain
  layer, so edge API contracts remain the source of truth and can later be
  reused by a formal repository interface.

**Consequences:** The Pages demo can take orders and record demo payments across
reloads without a server. It cannot manage rooms, stock, staff or real money,
and the banner plus hidden navigation make that boundary visible.

## ADR-042 — Edge updates are staged in-app and applied by a host script

**Status:** Accepted

**Context:** The edge runs as a Docker container or a source checkout. It cannot
safely replace its own image from inside the API process: the process dies
mid-restart, so it cannot verify the new health check or roll back. The project
also has no container registry or signing key yet, but GitHub Releases already
publish a `docker save` archive and `SHA256SUMS`.

**Decision:**

- The edge checks the latest GitHub Release, finds the edge archive and
  `SHA256SUMS`, downloads the archive, verifies SHA-256, and stages it with a
  `pending.json` manifest.
- Owners configure automatic download and a local-time update window. Staging is
  blocked while bills or shifts are open.
- `scripts/apply-edge-update.sh` is the only component that applies an update.
  It runs from cron/systemd, respects the window, tags the current image for
  rollback, loads the new image, waits for `/api/health`, and restores the
  previous image if health fails.
- The API exposes check/stage/status only. There is no in-process apply endpoint.
- Signatures are deferred; checksum verification is the current integrity gate.
  The staging contract can add cosign/minisign later.

**Consequences:** Updates survive API restarts and can be rolled back. Applying
requires a host-side timer and Docker Compose. Source checkouts still apply
releases manually. The update window is enforced by the host script, not by
trusting the browser.

## ADR-043 — Room operations use explicit status transitions and per-user notifications

**Status:** Accepted

**Context:** Accommodation needs to coordinate front desk, kitchen and
housekeeping without refreshing the whole app. Rooms must not be sold while
occupied, cleaning or under maintenance, and check-out must not silently make a
room sellable before housekeeping finishes.

**Decision:**

- Room status changes are validated server-side with an explicit transition map
  (`available ↔ cleaning`, `available → maintenance`, `maintenance → available`).
  `occupied` is only set by check-in and cleared by check-out.
- Booking availability is derived from room status plus date-overlap checks and
  is re-validated when a booking is created or edited.
- Room-service orders keep the normal order status machine and add a separate
  `delivery_status` (`pending`, `preparing`, `ready`, `out_for_delivery`,
  `delivered`) for the housekeeping delivery queue.
- Notifications are persisted per recipient user, role-targeted on creation,
  scoped to tenant/venue, and streamed over SSE. The client keeps a bell with
  unread count and can deep-link to Rooms or Tables.
- Table transfers remain the same order ID and are re-checked inside the
  transaction; an occupied target is rejected and source/target table status is
  updated atomically.

**Consequences:** Front desk, kitchen and housekeeping see the same booking/room
state without polling. Notification rows grow with staff count, so the API
returns a bounded recent list and unread count. Delivery state is additive and
does not alter existing kitchen/order statuses.

## ADR-044 — Reservations are table holds, not room bookings; audit is append-only

**Status:** Accepted

**Context:** The app already has room bookings and order events, but front-of-house
needs table reservations with their own lifecycle, and operators need one
tenant-scoped record of sensitive mutations. Reusing room bookings would mix
room sales with table planning; extending order events would leave staff,
settings and stock changes invisible.

**Decision:**

- Reservations live in a dedicated `reservations` table with guest/contact,
  party size, date/time, optional table, notes and an explicit status:
  `reserved`, `confirmed`, `arrived`, `seated`, `cancelled`, `no_show`, `expired`.
- Reserving a table marks it `reserved` only while free; cancelling/expiring
  clears it only when no other active reservation exists for that table/date.
  A table conflict is rejected when another active reservation is within two
  hours on the same table/date.
- Reservations are managed only by owner/manager/cashier through the API and UI;
  they never create room bookings or occupy a table until an order is opened.
- `audit_events` is append-only. A global middleware records authenticated
  mutating requests after the handler runs, with actor, tenant, venue, method,
  path, entity, HTTP status, success flag and redacted request details. For
  tracked entities it snapshots the row before and after the mutation, derives
  the venue from the row when the request omits it, and stores only changed
  fields. Creates use the response ID as the entity ID.
- PINs, passwords, tokens, secrets and credentials are redacted from bodies and
  snapshots. Audit writes never block the primary request.
- Owners can read the audit trail from Activity with date, result, entity and
  search filters; managers and other roles cannot; no update/delete API is
  exposed.

**Consequences:** Table reservations can be planned without affecting room
availability. Audit failures never block the primary request. Tracked entities
have field-level before/after values, while untracked request types still keep
the redacted request snapshot and HTTP outcome. Money/order entities also keep
their richer order/payment event trails.

## ADR-045 — Shared control styles and revalidated shell assets

**Status:** Accepted

**Context:** Some inputs and selects looked left-aligned and unstyled after an
update on tablets. Many controls depended on page-specific class rules, so any
control rendered outside those classes fell back to browser defaults. An
installed PWA can also keep an older HTML/service-worker/CSS graph if unhashed
shell files are cached too aggressively during a partial update.

**Decision:**

- Add low-specificity global `:where(input, select, textarea)` and button rules:
  shared borders/radius/background, left-aligned input text, centered button
  text, 44px minimum targets and 16px inputs on coarse pointers/tablets.
  Existing class rules still override the shared base.
- Keep the PWA update prompt (`registerType: "prompt"`); do not auto-skip the
  waiting service worker while a bill is open.
- Serve hashed `/assets/*` with immutable long-lived caching, but serve `/`,
  `index.html`, `sw.js`, `version.json`, the manifest and other unhashed shell
  files with `no-cache, no-store, must-revalidate` so an update cannot leave a
  mixed old/new asset graph.

**Consequences:** New controls are usable without bespoke CSS, and installed
clients revalidate the app shell on launch. Every asset request still carries a
small revalidation cost for unhashed icons/splash images, which is acceptable
for a LAN edge node.

## ADR-046 — Deposits and workflow locks are server-enforced

**Status:** Accepted

**Context:** Deposits were optional metadata on bookings and reservations, so a
client could skip them, cancel without consequence, or check a guest into an
unpaid room. Reservation and room ledgers also mixed ad-hoc deposit fields with
payments, which made balances and history inconsistent. Kitchens needed to
separate active tickets from served/closed ones without loading the whole day.

**Decision:**

- `venue_settings` owns the money rules: reservation minimum deposit and
  cancellation percent, booking minimum deposit and cancellation percent, and
  the check-in minimum percent. Owner Settings edits them; defaults are
  non-zero.
- Bookings and reservations keep deposit fields for fast display, but every
  deposit/penalty is also written to their respective payment ledger
  (`booking_payments.kind`, `reservation_payments.kind`). Cancellation penalties
  are capped at the amount actually paid.
- The server enforces the rules: new room bookings require the booking minimum,
  confirmed table reservations require the reservation minimum, low positive
  deposits are rejected, check-in requires the configured percentage of the room
  total, and checkout requires a zero balance.
- `owner`/`manager` may record a typed check-in/checkout exception only for
  payment shortfalls; the exception and actor are stored and audited. Other
  roles cannot override.
- Cancelling a room booking records the calculated penalty and appends a
  penalty ledger row. Seating a reservation credits its deposit status without
  duplicating or losing the ledger entry.
- KDS exposes `view=open|closed|all` plus status/date/order-number filters;
  active means `open`, `sent`, `preparing`, `ready`, while served/closed are
  history.
- The owner-only Activity view renders changed audit fields as readable
  before/after values. Retain `audit_events` for the life of the venue and at
  least seven years, including in backups; there is no in-app purge. Any future
  retention/export job must be owner-approved and documented.

**Consequences:** Balances are derived from append-only ledger rows rather than
mutable deposit fields. Money rules are configurable per venue but cannot be
bypassed by the UI. Exceptions are deliberate, attributed and auditable. The
owner/manager outstanding summary stays a thin aggregate over booking totals.

---

## ADR-047 — Releases are semantic and automatic on `main`

**Status:** Accepted

**Context:** Manual version bumps and tag pushes made releases easy to forget,
easy to mismatch with the changelog, and impossible to trigger consistently from
a CI-only workflow. The project already uses Conventional Commit-style messages,
so release intent can be derived from the commits themselves.

**Decision:**

- Use semantic-release on every successful push to `main`, after lint, typecheck,
  unit tests, build, Playwright and the PostgreSQL/MySQL migration matrix.
- Conventional Commits decide the release: `feat` is minor, `fix`/`perf` is
  patch, breaking changes are major, and docs/tests/chores/CI-only commits do
  not release.
- A release updates the root and web package versions, `CHANGELOG.md` and the
  PWA `changelog.json`, commits them with `[skip ci]`, creates the `v<version>`
  tag, builds the web/edge/desktop artifacts, and publishes them on the GitHub
  Release in one workflow.
- Pages deploys after the CI workflow completes successfully, from the latest
  `main`, so the hosted demo reflects the released version metadata.
- The built-in `GITHUB_TOKEN` is used with explicit job permissions. No manual
  release token is required for the public repository.

**Consequences:** Shipping is a normal merge/push to `main`; no manual tagging
or version editing is needed. Meaningful changes produce a release, while
documentation-only changes stay quiet. If `main` is protected, the release
workflow must be allowed to push the version commit. A release build failure
blocks the release before any tag is published.

---

## ADR-048 — MySQL timestamps cross the driver boundary as ISO strings

**Status:** Accepted

**Context:** Application code uses ISO-8601 UTC strings (`2026-12-03T07:15:31.882Z`)
for all timestamps. MySQL `TIMESTAMP` columns reject that literal format, while
PostgreSQL and SQLite accept it. The dialect-isolation suite exposed the gap.

**Decision:** The MySQL connection runs with `timezone: "Z"`. A Kysely plugin
rewrites ISO timestamp parameters to `YYYY-MM-DD HH:MM:SS.mmm` before execution
and converts MySQL `Date` results back to ISO strings. PostgreSQL and SQLite are
unchanged.

**Consequences:** Application code keeps one timestamp format across dialects.
The conversion is confined to `packages/db`, and MySQL integration tests cover
inserts, login sessions and tenant-scoped reads.

---

## ADR-049 — Upserts branch on the database dialect

**Status:** Accepted

**Context:** Kysely's `onConflict(...).doNothing()` / `doUpdateSet()` SQL is
PostgreSQL/SQLite syntax. MySQL rejects it and needs `ON DUPLICATE KEY UPDATE`.
The sync, recipe and venue-settings upserts must work on all three dialects.

**Decision:** `createDb()` records the dialect for each Kysely instance via
`getDialect()`. The four edge upsert sites use `onConflict` on SQLite/Postgres
and `onDuplicateKeyUpdate` on MySQL. MySQL "do nothing" conflicts use a no-op
self-assignment on `idempotency_key`.

**Consequences:** Upsert behavior stays identical across dialects without a
query-translation layer. The dialect check is explicit at the call site and is
covered by the PostgreSQL/MySQL sync and settings integration tests.

---

## ADR-050 — Catering levy and per-item VAT

**Status:** Accepted

**Context:** The venue needs a catering levy applied to all products, while VAT
must apply only to some menu items. Prices remain VAT-inclusive, as in ADR-020.
The levy is a separate charge and must appear on bills, receipts, orders,
reports and exports.

**Decision:** Store the levy rate on `venue_settings.catering_levy_bps` (basis
points) and snapshot it on each order with `levy_bps` and `levy_minor`. The levy
is calculated on the discounted gross and added on top of the order total
(`net + VAT + levy`). Per-item VAT uses the existing `menu_items.tax_rate`
(16 for VATable, 0 for exempt) and is snapshotted onto order items. Owners and
managers can toggle VAT per item in the menu editor. Reports and receipt
printing include the levy.

**Consequences:** Existing venues default to a 0% levy until the owner sets a
rate. Historical orders keep the rate they were charged. Changing a menu item's
VAT applicability affects future orders only, never historical snapshots.

---

## Open decisions (not yet resolved)

- PDQ vendor/bank (e.g. local acquirer, Pesapal, DPO) and protocol (LAN/SDK/
  HTTP); determines whether integrated mode is feasible or standalone ships
  first. M-Pesa shortcode type (Till vs Paybill) and C2B validation.
- VPS provider + DB engine (Postgres vs MySQL); confirm MySQL 8+/MariaDB 10.6+.
- Whether KDS is in the first sellable release or phase 2 (hardware was selected,
  module routing is adjacent to ordering).
- Multi-currency and multi-language timing.
- Sync engine: custom outbox vs a self-hostable OSS engine once volume is known
  (no paid sync).
- Subscription billing for tenants (plans, trials, dunning) — later phase.
- Optional status page (self-hosted Uptime Kuma) and domain name.
- Final logo, brand font, gradient recipes and chart palette (see
  `VISUAL-IDENTITY.md`).
