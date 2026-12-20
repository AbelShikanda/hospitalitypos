# Tasks

Phased roadmap. Check items off as they land. Each phase has an exit criterion.
Order is a guide, not a straitjacket — but offline-first foundations must come
before features that depend on them.

Legend: `P0` must-have for MVP · `P1` should-have · `P2` later.

**Tracking:** this is the living checklist. Tick items in the **same commit**
that completes them, and commit one small milestone at a time (see `AGENT.md`).

---

## Phase 0 — Foundation (P0)

**Exit:** `pnpm dev` boots web + edge + cloud locally; CI green; a tenant exists
and a staff member can log in.

- [x] Init pnpm workspace + Turborepo; TS strict, ESLint, Prettier, Vitest.
- [x] Create packages: `domain`, `contracts`, `db`, `ui`, `config`.
- [x] Create apps: `web` (Vite PWA shell), `edge` (Hono + Kysely + SQLite),
      `cloud` (Hono + Kysely + Postgres/MySQL).
- [x] `packages/db`: Kysely `Database` interface + `createDb()` dialect factory
      (`DB_DIALECT=postgres|mysql`) + code-based migrations.
- [x] Define core schema: tenant, venue, user, membership, role (portable types:
      ULID `char(26)`, `bigint` money, `text` JSON, UTC timestamps).
- [x] Auth: PIN (POS) with scrypt hashes, revocable tenant-scoped sessions
      (ADR-019); cloud admin email/OTP still planned.
- [x] Tenant-scoping middleware + isolation tests on SQLite (`apps/edge`).
- [x] Run the same isolation suite on Postgres **and** MySQL in the CI matrix.
- [x] PIN login rate limiting (5 failures / 60s per staff, HTTP 429).
- [x] CSRF review and full authentication security review.
- [x] Docker Compose for edge; Dockerfile for cloud; GitHub Actions CI.
- [x] CI matrix: migrations + isolation tests on Postgres **and** MySQL/MariaDB;
      edge tests on SQLite.
- [x] Run sync tests on Postgres **and** MySQL/MariaDB.
- [x] Edge serves the built web PWA at `/` with SPA fallback; launcher builds it
      on first run and resolves pnpm from a minimal desktop `PATH`.
- [x] Seed script: one tenant, one venue, default Admin owner (`1234`) with forced PIN change; no demo menu/floor/staff.
- [x] Separate idempotent sample seeder: staff, menu/modifiers, floor/tables,
      stock/suppliers/recipes, room types/rooms and bookings; never changes the
      Admin PIN or runs automatically.
- [x] Zero-cost audit: all deps OSS/self-hostable; no paid service required.
- [x] `docs/AGENT.md` commands verified against real scripts.

---

## Phase 0b — Distribution, updates and lifecycle (P0)

**Exit:** The hosted demo is live on GitHub Pages and installs as a PWA; an edge
bundle from Releases starts with one command and serves the PWA on the LAN; an
installed app detects a new version and prompts safely; splash shows on cold
start; Settings → Danger Zone can restart/shut down the edge.

- [x] Configurable Vite `base` for GitHub Pages subpaths;
      `import.meta.env.BASE_URL` used for icons; relative manifest start/scope.
- [ ] Router basename once a router lands; service-worker registration and scope
      derive from the configured Vite base.
- [x] Mode detection (`VITE_APP_MODE` + `/api/health` probe) and feature flags;
      KDS navigation is hidden in hosted mode; lifecycle controls use the same
      flags and stay hidden in hosted mode.
- [x] Hosted data adapter over IndexedDB for the demo core (menu, floor,
      tables, orders, bill, payments); edge keeps the API adapter. The adapter
      auto-signs in as a demo owner and hides edge-only navigation.
- [x] Inject `__APP_VERSION__` (semver + git SHA + build time); serve
      `/version.json` and `/api/version` (`{ app, edge, schema, build }`).
- [x] Manifest + icons (192/512/maskable) + `theme_color`/`background_color`.
- [x] iOS `apple-touch-startup-image` pipeline: generated portrait launch
      images for current iPhone/iPad sizes (`pnpm splash:generate`).
- [x] In-app splash: logo, version, status ("Starting…"/"Offline"/"Connecting"),
      min ~600 ms; offline retry state.
- [x] SW update flow (`registerType: 'prompt'`): poll on interval + focus,
      non-blocking "Update available" banner, defer reload while a bill is open,
      "Check for updates" in Settings.
- [x] SW update banner shows versioned release notes from `changelog.json`.
- [x] Edge updater: check GitHub Releases, verify SHA-256 checksums, notify
      admins through Settings/system events, configurable update window, host
      apply script with health-check rollback.
- [x] Settings → Danger Zone: Restart / Shut down server with role + PIN
      re-auth + typed confirmation + open-bill/shift guard + audit.
- [x] `POST /api/system/restart` and `/shutdown`: flush outbox sync, close
      listener, close SQLite; restart reopens the listener; shutdown exits.
      Printers open per job, so there are no persistent printer sockets to close.
- [x] Docker restart policy `no` in the edge image/release docs.
- [x] "Server stopped" screen + restart instructions; hide lifecycle in hosted.
- [x] CI: publish the hosted build to Pages on `main` with the repository
      subpath and `VITE_APP_MODE=hosted`.
- [x] CI: semantic-release on `main` creates versioned tags and GitHub Releases
      with hosted zip, edge image tar, desktop bundle, checksums and changelog.
- [x] Edge container image (`docker/edge/Dockerfile`) starts without Corepack or
      network access; Compose builds it and keeps data in `edge-data`.
- [x] CI runs the Playwright role/settings/shift smoke suite.
- [x] Edge one-command launcher (`start.sh`/`start.bat`/`start.ps1`): Docker
      check, `.env` bootstrap, seed, start, print LAN URL + QR.
- [x] Hosted-mode demo banner (sample data, not for real money, no hardware);
      KDS, lifecycle and printer/cash-drawer controls stay hidden in hosted mode.
- [x] Hosted IndexedDB demo persists menu/floor/order/payment writes across
      reloads; rooms, stock, reports, staff, settings and shifts stay edge-only.
- [x] Desktop launchers: Linux `.desktop` (`Terminal=false`), Windows `wscript` + hidden PowerShell, macOS `.app` bundle — no console windows.
- [x] Shortcut installers create Desktop + app-menu entries on all three OSes.
- [x] Launcher starts edge or preview, waits for health, opens Chrome/Edge
      app-mode window, logs to file.
- [x] **Every release includes a desktop shortcut** via
      `hospitality-pos-desktop-<version>.zip` (release checklist item).
- [x] `docs/DESKTOP.md` documents the shortcuts and the no-console rule.

---

## Phase 1 — Menu, tables and order taking (P0)

**Exit:** A waiter can open a table, build an order with modifiers, and send it;
data survives an edge-node restart.

- [x] Menu schema: categories, items, modifier groups, availability.
- [x] Per-venue pricing + tax rate per item (VAT-inclusive prices, ADR-020).
- [x] Per-item VAT applicability; owners/managers can mark items VATable or exempt.
- [x] Floor plan: areas and tables; table status (free/occupied/reserved).
- [x] Order state machine in `domain` (open → sent → preparing → served → closed)
      with unit tests.
- [x] Order taking UI: fast touch grid, modifiers, quantity; send to kitchen.
- [x] Order notes on creation and appended rounds.
- [x] Courses: menu item course and per-course firing.
- [x] Open tabs: reopen, append rounds and send new items.
- [x] Move/merge tables with table-status updates and audit events.
- [x] Settings-based floor management: add/rename/delete empty areas, add/rename/
      reseat/delete tables, duplicate-name guard, delete table only when no open
      order.
- [x] Settings-based menu management: add/rename/delete categories, add/edit/delete items, price, availability, course, VAT and station (owner/manager).
- [x] Local persistence on edge (SQLite) + restart survival.
- [x] Optimistic UI in PWA with queued-write indicator.
- [x] Idempotency keys on order creation and safe transition retries.
- [x] Outbox write on every mutation with retry on reconnect.
- [x] Audit log for order events.

---

## Phase 1b — Rooms and guest folios (P1)

**Exit:** A guest can be booked into a room, charged for kitchen orders, paid,
and checked out; housekeeping can update room status without cash access.

- [x] Room types with rate, capacity, beds and kitchen/bathroom/Wi-Fi/TV flags.
- [x] Rooms with number, floor and available/occupied/cleaning/maintenance status.
- [x] Sample demo rooms: Deluxe (13, 23 at KES 2,500), Standard (11, 12, 15, 16,
      17, 21, 22, 25, 26, 27 at KES 3,000), Exec Type1 (18, 28 at KES 4,000),
      Exec Type2 (14, 19, 24, 29 at KES 5,000) and Suite at KES 10,000, with
      amenities shown on room cards.
- [x] Manual bookings: guest details, dates, rate, deposit and notes.
- [x] Role access: owner/manager/cashier manage bookings; housekeeping sees rooms
      and updates cleaning status; waiters and kitchen have no room access.
- [x] Check-in/check-out with room status updates; check-out blocks while a
      balance is outstanding.
- [x] Guest folio: room total + kitchen orders + deposit/payments; record cash,
      M-Pesa and card payments.
- [x] Room-service orders use the normal kitchen/KDS flow; kitchen and bar items
      route to their stations and are charged to the guest folio.
- [x] External booking API with venue-scoped bearer tokens, idempotent
      `external_ref`, availability lookup and cancel; webhooks remain queued.
- [x] Date-aware room availability excludes occupied, cleaning, maintenance and
      overlapping bookings; server re-checks availability on create/update.
- [x] Booking cards with guest/stay details, adults/children, source, search,
      tabs, sorting, payment progress and expandable folio details.
- [x] Booking folio and payment modals; payment notes, idempotency and
      overpayment protection; room-service orders show delivery progress.
- [x] Room-service delivery status (`out_for_delivery`, `delivered`) with a
      housekeeping delivery queue and role-aware actions.
- [x] Persisted role-targeted notifications with unread counts and SSE updates
      for check-in/out, room readiness, payments, table moves and room service.
- [x] Manager Rooms navigation; housekeeping room status actions remain limited
      to cleaning/availability/maintenance and never expose cash controls.
- [x] Settings section separators and responsive owner configuration grids
      (3/2/1 columns); table moves show free-table selection and confirmation.
- [x] Table-move selector refreshes floor availability from the API before
      moving, and the server also rejects a target with an active order.
- [x] Table reservations are separate from room bookings: date/time, party,
      table/area, create/edit, staff-visible status transitions, conflict checks
      and reserved floor status.
- [x] Append-only audit trail captures authenticated mutations with method,
      path, actor, entity, status, redacted request details and before/after
      changed fields for tracked records; Activity is owner-only.
- [x] Shift history supports date, staff, status and search filters, sorting and
      incremental loading.
- [x] Configurable venue deposit and cancellation rules; booking/reservation
      deposit ledgers, cancellation penalties and credited reservation deposits.
- [x] Check-in minimum payment and checkout balance locks, with owner/manager
      exception notes stored and audited.
- [x] KDS active/closed views with status, date and order-number filters.
- [x] Owner/manager room outstanding-balance summary; hidden from other roles.
- [x] Readable audit before/after details and append-only retention guidance.

---

## Phase 2 — Billing, splits and printing (P0)

**Exit:** Split a bill three ways, apply VAT, print a receipt, kick the drawer —
all with the internet unplugged.

- [x] Money/tax engine in `domain`: line totals, discounts, tips, VAT, rounding;
      exhaustive unit tests.
- [x] Bill view: subtotal, tax, catering levy, discount, tip, total.
- [x] Owner-configurable catering levy added across all products after discounts (ADR-050).
- [x] Tips are hidden from billing and receipts whenever the owner disables them.
- [x] Split by amount with deterministic remainder handling.
- [x] Split by item / by seat (split-by-amount and multi-payment capture ship).
- [x] Void/comp with reason + role check + audit entry.
- [x] Receipt model + 80mm ESC/POS layout (header, items, tax, totals, footer).
- [x] Edge device bridge: network printer, print queue with retry.
- [x] Cash drawer kick via printer pulse.
- [x] Send queues separate kitchen/bar station tickets; KDS filters by station and reprints per station.
- [x] Failed-print surfacing in UI (never silent).

---

## Phase 3 — Payments (P0)

**Exit:** Take cash, manual M-Pesa reference, Daraja STK Push and a PDQ card
payment; all reconcile in reports; all idempotent.

- [x] Payment state machine (pending/confirmed/failed/reversed) in `domain`.
- [x] Cash payment + change calculation.
- [x] Manual M-Pesa reference capture (works offline at venue).
- [x] Daraja integration: OAuth, STK Push, callback validation, query/timeouts.
- [x] Per-tenant Daraja credentials, encrypted at rest, server-only.
- [ ] PDQ integrated/semi-integrated bridge (standalone capture ships first;
      vendor TBD — see Open decisions).
- [x] PDQ standalone capture: terminal ID, approval code, RRN/STAN, card brand,
      last4; reconcile against the terminal/bank settlement.
- [x] Payment audit trail + provider refs.
- [x] Reconciliation report: expected vs captured vs pending.
- [x] Split a bill across multiple payment attempts; reject overpayment; show a
      per-bill payment mix and hide venue-wide mix from waiters.

---

## Phase 4 — Kitchen display and order routing (P0)

**Exit:** Sent orders appear on KDS in <2s on LAN; status flows back to the floor.

- [x] Station config (kitchen, bar) and item→station routing.
- [x] Edge live-ticket channel using SSE (no extra dependency).
- [x] KDS UI: ticket queue, aging colors, bump/preparing/ready.
- [x] Status changes propagate to waiter view.
- [x] Reprint kitchen ticket on demand.

---

## Phase 5 — Staff, roles and shifts (P0)

**Exit:** Staff clock in, sell under their PIN, and a manager closes a shift with a
Z-report that balances.

- [x] RBAC enforcement on sensitive actions (voids, discounts, refunds, close).
- [x] Role-aware navigation; waiters see only Tables/Orders/Menu/Bill/Shifts.
- [x] Clock-in/out; active shift per staff per venue.
- [x] Per-staff sales attribution on orders and payments.
- [x] Shift close: cash counted vs expected, payment breakdown, Z-report.
- [x] Shift history + CSV/XLSX/PDF export.
- [x] Staff CRUD with owner-only deletion and privileged-role grants; only
      active users appear at login.
- [x] Housekeeping role; waiter/housekeeping shifts record time and notes only,
      cash roles record float/count.
- [x] Waiters see and mutate only their own orders; owner login cards are
      separated from other staff.
- [x] Owner-configurable waiter tips (`enabled`, threshold, percent) computed
      from net sales and shown in the shift report.
- [x] Kitchen role gets KDS + Shifts; housekeeping gets Rooms + Shifts with
      cleaning/delivery actions only.
- [x] Dedicated Staff page for adding, editing, role changes and on-duty status;
      managers have no Settings navigation.
- [x] Server-side route guard limits kitchen to KDS/shifts and housekeeping to
      rooms, room orders, notifications and shifts; owners cannot clock in or out.
- [x] Non-owner staff must have an open shift before any non-auth API route is
      allowed; the app shows a clock-in gate and returns to it after clock-out.
- [x] Owner shift view is history/Z-report only; shift history and reports show
      clock-in and clock-out notes.
- [x] Playwright E2E smoke: role navigation, Staff CRUD, Settings areas/tables,
      shift notes and the stock navigation toggle.
- [x] Tablet/desktop control pass: shared low-specificity input/button styling,
      44px targets, 16px tablet inputs, nav wrapping below 980px and bill-grid
      collapse below 1180px to prevent horizontal overflow.
- [x] App shell caching: hashed assets are immutable; HTML, service worker,
      manifest and version files revalidate so updates cannot mix old/new CSS.

---

## Phase 6 — Inventory and stock (P0)

**Exit:** Selling an item depletes linked stock; low stock alerts fire; a stock
count adjusts levels with an audit trail.

- [x] Stock items, units, par levels.
- [x] Recipe/depletion links (menu item → stock items).
- [x] Stock movements on sale, void, and manual adjustment.
- [x] Low-stock alerts.
- [x] Stock count / variance workflow.
- [x] Basic supplier records (P2 depth).
- [x] Per-venue stock opt-out; when disabled, sales do not deplete stock and
      Stock navigation is hidden.
- [x] Stock navigation is shown to owner and manager while enabled and hidden
      for everyone when the owner disables it; managers can manage stock.
- [x] Straightforward stock workflow: plain-language recipes/counts/adjust
      guidance, per-row adjust/count actions and recipe-link management.
- [x] Sample menu seeded with the full restaurant menu, base-unit stock items
      and recipes (Choma, breakfast, beverages, vegetarian, soups,
      accompaniments, chicken, fish, meat, pork and snacks).

---

## Phase 7 — Reports and analytics (P0)

**Exit:** Owner can see today's sales, payment mix, top items and tax summary.

- [x] Daily sales summary (gross, net, tax, levy, discounts, tips, voids).
- [x] Payment mix (cash / M-Pesa manual / Daraja / card).
- [x] Top items and category performance.
- [x] Staff performance.
- [x] Tax (VAT) summary + export (CSV/XLSX/PDF).
- [x] Catering levy summary in reports.
- [x] Date-range filters on the edge (per-tenant views arrive with cloud sync).

---

## Phase 8 — Cloud sync and SaaS control plane (P1)

**Depends on:** a VPS (Docker) with Postgres or MySQL. Until then the product
runs edge-only at zero cloud cost.

**Exit:** An edge node syncs to cloud on reconnect with no data loss; platform
admin can onboard a tenant end-to-end; sync verified on **both** Postgres and
MySQL/MariaDB.

- [x] Sync worker: outbox push, inbox pull, cursors, idempotent apply.
- [x] Conflict rules per entity (documented and tested).
- [x] Cloud tenant/venue management + catalog publishing to edge.
- [x] Aggregated cloud reporting.
- [ ] Encrypted backup upload on reconnect; restore runbook.
- [x] Heartbeat/health telemetry.
- [x] DB-backed job queue + cron-triggered worker (no Redis/WebSockets in cloud).
- [ ] Deploy cloud on VPS via Docker; SSL via Let's Encrypt; verify DB engine.
- [x] Tenant subscription plans/trials (P2 depth).

---

## Phase 9 — Hardening and launch (P0)

**Exit:** A pilot venue runs a full week including an internet outage with no lost
orders or double charges.

- [x] Chaos test: outbox sync stays intact when the cloud is unavailable.
- [ ] Manual chaos: unplug internet mid-service and verify sync recovery.
- [ ] Manual chaos: edge power loss mid-order; verify no corruption.
- [x] Load test script for 10 concurrent orders (`pnpm load:test`).
- [x] Security review: automated tenant isolation and Daraja callback checks.
- [x] Owner/manager feedback inbox (bugs, improvements, questions) with role
      isolation and tenant scoping.
- [x] Backup/restore drill script (`pnpm backup:drill`).
- [x] Device provisioning guide (edge box, printers, drawer, scanner).
- [ ] Remote-support path + update/rollback drill.
- [ ] Pilot with one real venue; collect feedback.
- [ ] Update drill: publish a release; verify PWA prompt, deferred reload with an
      open bill, edge auto-update window, and rollback on failed health check.
- [ ] Lifecycle drill: restart and shut down from Settings; verify graceful
      flush, "Server stopped" screen, and recovery after power cycle.
- [x] Hosted-mode audit: no edge-only controls exposed; works offline from the
      installed icon; Pages subpath + service-worker scope correct.

---

## Open questions (track in DECISIONS.md too)

- [ ] Card terminal vendor + LAN/SDK bridge feasibility.
- [ ] VPS provider + DB engine (Postgres vs MySQL); confirm MySQL 8+/MariaDB 10.6+.
- [ ] KDS in first sellable release vs phase 2.
- [ ] Tip and service-charge rules.
- [ ] Sync engine: custom outbox vs self-hostable OSS (no paid sync).
- [ ] Multi-currency / multi-language timing.
- [ ] Edge packaging: Docker-only vs optional single binary (Bun/Node SEA) for
      non-technical venues.
- [x] Hosted demo scope: menu, floor, tables, orders, bill and payments run on
      IndexedDB; other modules remain edge-only.
- [ ] Optional status page (self-hosted Uptime Kuma) and domain name.

## Definition of done (per task)

- Code + tests pass (`pnpm lint`, `pnpm typecheck`, `pnpm test`).
- Tenant scoping and idempotency verified where money/orders are involved.
- Dialect portability: migrations/queries pass on Postgres and MySQL/MariaDB.
- No paid dependency introduced; all new deps OSS/self-hostable.
- Docs (`DECISIONS.md` / `TASKS.md`) updated in the same change.
- No secrets committed; money math lives in `packages/domain`.
