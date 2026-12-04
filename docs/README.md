# Hospitality POS — Documentation

Working name: **Hospitality POS** (rename freely).

This folder is the source of truth for _what_ we are building, _why_, _how_ we
decided to build it, and _what to do next_. It is written to be read by both
humans and AI coding agents.

## Doc map

| File                                         | Purpose                                                          | Update when                                  |
| -------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------- |
| [`GOAL.md`](./GOAL.md)                       | Vision, users, MVP scope, success metrics, non-goals             | Scope or priorities change                   |
| [`DECISIONS.md`](./DECISIONS.md)             | Architecture Decision Records (ADRs)                             | Any architectural choice is made or reversed |
| [`STACK.md`](./STACK.md)                     | Stack sheet: versions, ports, env, commands, deployment          | Tooling or versions change                   |
| [`UI.md`](./UI.md)                           | UI/layout guide + what to hand the agent                         | Design direction or screens change           |
| [`VISUAL-IDENTITY.md`](./VISUAL-IDENTITY.md) | Colour/type/depth tokens (dark, light, optional neon)            | Palette or brand direction changes           |
| [`PAYMENTS.md`](./PAYMENTS.md)               | Payment methods, M-Pesa/PDQ flows, state machine, reconciliation | Payment method or provider changes           |
| [`BOOKING-API.md`](./BOOKING-API.md)         | External booking channels, bearer tokens, availability and cancel | Booking API contract changes                 |
| [`DESKTOP.md`](./DESKTOP.md)                 | Desktop app + shortcuts, no-console launchers, installers        | Shortcut or launcher changes                 |
| [`UPDATES.md`](./UPDATES.md)                 | Edge release checks, staging, update window, host apply/rollback | Update or release changes                    |
| [`PROVISIONING.md`](./PROVISIONING.md)       | Edge box, LAN devices, printers, cloud sync and backups          | Device setup or network requirements change  |
| [`LAUNCH.md`](./LAUNCH.md)                   | Chaos, load, security, backup and pilot drills                   | Launch checklist or drill procedure changes  |
| [`SECURITY.md`](./SECURITY.md)               | Auth, session, CSRF and dependency-license review                | Auth or dependency posture changes           |
| [`TASKS.md`](./TASKS.md)                     | Phased roadmap and living checklist                              | Work starts, finishes, or is re-prioritized  |
| [`AGENT.md`](./AGENT.md)                     | Operating rules, conventions and **commit instructions**         | Conventions, commands, or guardrails change  |

## Reading order

1. `GOAL.md` — understand the product.
2. `DECISIONS.md` — understand the constraints we have locked in.
3. `STACK.md` — know the tools and environment.
4. `UI.md` — know the screens and what to provide.
5. `VISUAL-IDENTITY.md` — know the visual tokens and usage rules.
6. `PAYMENTS.md` — know how cash, M-Pesa and PDQ fit together.
7. `BOOKING-API.md` — know the external booking contract.
8. `DESKTOP.md` — every release ships a desktop shortcut.
9. `PROVISIONING.md` — prepare the edge box and venue devices.
10. `LAUNCH.md` — run the drills before a pilot.
11. `SECURITY.md` — know the auth and CSRF boundaries.
12. `TASKS.md` — pick the next task.
13. `AGENT.md` — follow the working rules while doing it.

## Ground rules for this folder

- Decisions are **append-only**. Never delete an ADR; supersede it with a new one.
- Tasks use `- [ ]` checkboxes so progress is visible in the repo.
- Commit **small milestones** with Conventional Commit messages; tick the
  matching `TASKS.md` checkbox in the same commit (see `AGENT.md`).
- If code and docs disagree, **stop and fix the docs** in the same change.
- Keep docs short enough to read in one sitting. Detail belongs in code comments
  (sparingly) or in the ADR that introduced it.

## Status

Project is at **Phase 9 — Hardening and launch** (with Phase 0b distribution
tracked alongside it). The web, edge and cloud apps run locally;
the edge serves the PWA. Edge PIN auth, revocable sessions and tenant isolation
are in place. Phase 1 core is complete: menu, floor plan, order taking and
send-to-kitchen work end to end on the local edge. Order mutations are
idempotent, open tabs support appended rounds, notes and courses, and tabs can
move or merge between tables. PWA writes are optimistic and queued locally with
automatic retry. Phase 2 adds VAT-inclusive discounts and tips, splits, void
reasons, 80mm receipts, a retryable print queue and drawer kick. Phase 3 adds
idempotent cash, manual M-Pesa and PDQ standalone capture with confirmation,
reversal and reconciliation. Daraja STK Push uses encrypted per-tenant
credentials with callback confirmation. KDS station routing uses SSE for live
tickets and supports reprints. Phase 5 adds role-gated discounts/voids,
clock-in/out, per-staff sales, Z-reports and CSV export. Phase 6 adds
recipe-based stock depletion, low-stock alerts, counts and suppliers. Phase 7
adds derived sales, payment, item, staff and VAT reports with date filters and
CSV export. Phase 8 adds edge→cloud sync with idempotent events, cursors,
heartbeats, catalog publishing and cloud aggregates. Phase 9 adds launch drills,
load/backup scripts and provisioning guides. Integrated PDQ and encrypted
backups remain queued. See `TASKS.md` for the live checklist.
