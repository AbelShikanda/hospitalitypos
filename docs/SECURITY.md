# Security Review

Scope: edge PIN authentication, session handling, CSRF exposure, and the
zero-cost dependency baseline. Reviewed for the LAN-first MVP; this is not a
third-party penetration test.

## Authentication

- PINs are 4–8 digits, scrypt-hashed with a random salt, and compared in
  constant time (`packages/auth/src/pin.ts`).
- Failed PIN attempts are limited to 5 per staff member per 60 seconds.
  The counter is in-process, so restarting the edge clears it; this is an
  accepted LAN-only tradeoff until a persistent throttle is needed.
- Session tokens are 256-bit random values. Only a SHA-256 hash is stored.
- Sessions expire after 12 hours and are revoked on logout, staff PIN reset,
  staff deletion, and self-service PIN change (all other sessions are revoked;
  the current device stays signed in).
- Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` when
  `COOKIE_SECURE=true`. Production HTTPS deployments must set that flag.
- Every authenticated request reloads the user, membership and role, so role
  changes and deactivations take effect immediately.
- `must_change_pin` blocks all non-auth routes until the default PIN is changed.
- Authorization combines role allow-lists with per-resource tenant/venue
  scoping. Cross-tenant isolation is covered by SQLite, PostgreSQL and MySQL
  tests.

## CSRF

- Mutating cookie requests with an `Origin` header are rejected unless the
  origin host matches the request `Host` (`apps/edge/src/app.ts`). Requests
  without an `Origin` header (CLI, curl, tests) remain allowed.
- `SameSite=Lax` prevents cookies from being attached to cross-site POST,
  PUT, PATCH and DELETE requests, providing a second layer.
- Bearer-token requests are not CSRF-affected. The CORS policy uses `*` without
  credentials, so browsers do not attach the session cookie cross-origin.
- State-changing actions are not exposed as `GET` routes. Audit, lifecycle,
  sync and print endpoints are covered by the same authentication middleware.

## Known limitations

- LAN HTTP does not provide transport encryption. Keep the edge on a trusted
  venue network; use HTTPS or a VPN for remote access.
- PINs are intentionally short for shared tills. Rate limiting, forced PIN
  change and session revocation are the compensating controls.
- In-memory login throttling resets on restart and is per edge process.
- CORS is permissive for non-credentialed bearer integrations. Keep external
  booking tokens venue-scoped and rotate them if leaked.
- This review does not cover the optional cloud admin email/OTP flow, which is
  not implemented yet.

## Zero-cost and license audit

`pnpm license:check` parses `pnpm licenses list --json` and fails on licenses
outside the permissive/OSS allow-list. At v1.1.1 it checked 717 packages:
MIT (617), Apache-2.0 (29), ISC (33), BSD (19), BlueOak (10), CC (5), plus
Artistic-2.0, Python-2.0 and similar OSS licenses. No GPL/AGPL or paid runtime
dependency was found.

Runtime dependencies are all self-hostable OSS: React, Vite, Hono, Kysely,
SQLite, PostgreSQL, MySQL, Zod and the Node.js toolchain. GitHub Pages and
Releases are free for the public repository. M-Pesa/Daraja has no subscription
cost, though Safaricom transaction fees apply; the POS works without it. The
cloud control plane is optional and needs only a VPS.
