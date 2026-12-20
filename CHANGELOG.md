# [1.2.0](https://github.com/AbelShikanda/hospitalitypos/compare/v1.1.2...v1.2.0) (2026-12-20)


### Features

* **db:** replace sample menu with Hyden Social House ([c8c5292](https://github.com/AbelShikanda/hospitalitypos/commit/c8c5292090ba6f83de3e376d661d24a2349a16b3))
* **edge:** improve floor, room, menu and stock management ([5bb2cc5](https://github.com/AbelShikanda/hospitalitypos/commit/5bb2cc53ed19329eb9bfb9f7fcbb01bcb0e694c3))
* **pos:** add catering levy, per-item VAT and XLSX/PDF exports ([1179f90](https://github.com/AbelShikanda/hospitalitypos/commit/1179f90dc46723c6d0a8daa2d3fb147be7343352))
* **web:** wire levy, VAT, exports and management controls ([97c3074](https://github.com/AbelShikanda/hospitalitypos/commit/97c30742fc1093473f823a12f9aa26e8c8417574))

## [1.1.2](https://github.com/AbelShikanda/hospitalitypos/compare/v1.1.1...v1.1.2) (2026-12-04)


### Bug Fixes

* **edge:** harden session and csrf handling ([4f45953](https://github.com/AbelShikanda/hospitalitypos/commit/4f45953e94322917696789951efa2fe8a56190a3))

## [1.1.1](https://github.com/AbelShikanda/hospitalitypos/compare/v1.1.0...v1.1.1) (2026-12-03)


### Bug Fixes

* **db:** support mysql upserts ([76641f7](https://github.com/AbelShikanda/hospitalitypos/commit/76641f74e265b59c6a5334d39fc6bd540affe015))

# [1.1.0](https://github.com/AbelShikanda/hospitalitypos/compare/v1.0.1...v1.1.0) (2026-12-03)


### Bug Fixes

* **db:** normalize timestamps for mysql ([20c52b2](https://github.com/AbelShikanda/hospitalitypos/commit/20c52b2ec14bd3340dfa5015f5a86d08ffe410b8))


### Features

* **billing:** split bills by seat and item ([daacabe](https://github.com/AbelShikanda/hospitalitypos/commit/daacabee1c98963e013bb65b38f226711200fd29))
* **desktop:** show LAN URL and QR code on launch ([b21b0f0](https://github.com/AbelShikanda/hospitalitypos/commit/b21b0f0923ff1f8d1b1b90f7a9c062f75fff98e3))

## [1.0.1](https://github.com/AbelShikanda/hospitalitypos/compare/v1.0.0...v1.0.1) (2026-12-02)


### Bug Fixes

* **ci:** attach release assets to GitHub releases ([a5b8964](https://github.com/AbelShikanda/hospitalitypos/commit/a5b89649cef2092bbc99b3b2d420876371f3e83e))

# 1.0.0 (2026-12-02)


### Bug Fixes

* **db:** make index migrations portable ([28897c1](https://github.com/AbelShikanda/hospitalitypos/commit/28897c1fa0465dfc4b0995082fc629e06b073ca2))
* **db:** remove MySQL-incompatible text default ([dfb3315](https://github.com/AbelShikanda/hospitalitypos/commit/dfb331573af1064fa5468a87f12d95a088aeeb59))
* **docker:** use a glibc image and reuse the mounted workspace ([6cbec2b](https://github.com/AbelShikanda/hospitalitypos/commit/6cbec2bdb4e25d46147917471e55c3d02218303c))
* **edge:** serve the web PWA at the edge root with SPA fallback ([c9a0985](https://github.com/AbelShikanda/hospitalitypos/commit/c9a098532afe557a754fff7d66336f37fbec5d55))
* **launcher:** resolve pnpm from a minimal desktop PATH and build the PWA ([a6facd8](https://github.com/AbelShikanda/hospitalitypos/commit/a6facd8bab76d38115021c4a375cb1805b2aa001))
* **security:** restrict role routes and owner clock actions ([f92b493](https://github.com/AbelShikanda/hospitalitypos/commit/f92b493f974270f72ab6c16470ad6553ee3f8b71))
* **web:** report schema 24 in version metadata ([e9baef4](https://github.com/AbelShikanda/hospitalitypos/commit/e9baef4258630ee0c30532d645ec18b8ad44074d))


### Features

* **auth:** add PIN hashing, revocable session tokens and roles ([47fe936](https://github.com/AbelShikanda/hospitalitypos/commit/47fe9366ef6984a744e40c28de6ef3d8ebd3aae4))
* **billing:** add bills, splits, receipts and print queue ([fe8b283](https://github.com/AbelShikanda/hospitalitypos/commit/fe8b283d2cbef565ba46707534807d5bc780a077))
* **cloud:** add Hono cloud API with dialect selection and cron endpoint ([d382b64](https://github.com/AbelShikanda/hospitalitypos/commit/d382b64ba893903f4c2cfe83281ee48e44c555b2))
* **cloud:** add idempotent edge sync and control plane ([4840bca](https://github.com/AbelShikanda/hospitalitypos/commit/4840bca5f2e62667291568dd74697f92ca1af934))
* **contracts:** add auth, staff and bootstrap schemas ([c59a8e9](https://github.com/AbelShikanda/hospitalitypos/commit/c59a8e94e838707dcf8c906a675fbf3d59a131e3))
* **contracts:** add Zod schemas for core API ([1387d09](https://github.com/AbelShikanda/hospitalitypos/commit/1387d0902acc68b0bed97f23b20894ab291055a2))
* **db:** add Kysely schema, dialect factory and portable migrations ([9e29b49](https://github.com/AbelShikanda/hospitalitypos/commit/9e29b49a977efd4c895dde98fa42e1a6d57c3e65))
* **db:** add sessions table and hashed demo PINs ([bf417e2](https://github.com/AbelShikanda/hospitalitypos/commit/bf417e29356c4477efc3eed7f0579bbfe57f315e))
* **db:** seed demo user and membership ([1d85453](https://github.com/AbelShikanda/hospitalitypos/commit/1d85453403725aa5a1bcaf0c29bf10aaf04c47a7))
* **desktop:** add no-console launchers and shortcuts for Linux, Windows, macOS ([48d9301](https://github.com/AbelShikanda/hospitalitypos/commit/48d9301085830bbd01023fbc37a9773b9e7365e7))
* **domain:** add money, tax and order state machine with tests ([79a4138](https://github.com/AbelShikanda/hospitalitypos/commit/79a413858d1ad3d32f3819a1141b62b215e0d1a1))
* **domain:** add ULID id generator ([77fda4a](https://github.com/AbelShikanda/hospitalitypos/commit/77fda4af52beefbcc6ffc2cdbcd88316b27d60a2))
* **edge:** add Hono edge server with health, version and tenant endpoints ([2ddaa15](https://github.com/AbelShikanda/hospitalitypos/commit/2ddaa15f298d5263947053b8e79b8d29b62b7208))
* **edge:** add PIN login and tenant-scoped routes ([d46d622](https://github.com/AbelShikanda/hospitalitypos/commit/d46d622c280624b09407526289f086c72a75c797))
* **edge:** add rooms, reservations, audit trail and shift filters ([cf85a7c](https://github.com/AbelShikanda/hospitalitypos/commit/cf85a7c680bc93f36e8acd3afc0ac11f36296bbd))
* **edge:** add shift gating, bookings, sample data and updates ([d043231](https://github.com/AbelShikanda/hospitalitypos/commit/d043231dee88f2f9b0ffea27a9e081377f6f465a))
* **edge:** capture audit field changes and revalidate shell assets ([c91b4a0](https://github.com/AbelShikanda/hospitalitypos/commit/c91b4a062bb4f99b58cc51a684d4fe1461d9a9c0))
* enforce deposits and workflow locks ([9179f1e](https://github.com/AbelShikanda/hospitalitypos/commit/9179f1e521312a323cd8a936c6b29a2ddca46df4))
* **kds:** add station routing and live tickets ([7f8114e](https://github.com/AbelShikanda/hospitalitypos/commit/7f8114ea99f16e96ed57c9d1d6ead445055e8988))
* **ops:** add guarded server lifecycle controls ([224b571](https://github.com/AbelShikanda/hospitalitypos/commit/224b571eeceb2a183ef0a32c16831e4f5249c1a3))
* **ops:** add staff admin, roles, tips and sync hardening ([1d284ae](https://github.com/AbelShikanda/hospitalitypos/commit/1d284ae8ae8ce3d7a375b03a3e4055cb664dc0c7))
* **orders:** add courses and per-course firing ([25ac276](https://github.com/AbelShikanda/hospitalitypos/commit/25ac276f8f6b54b16f24aaed02c894459b92139c))
* **orders:** add table move and merge actions ([567eacf](https://github.com/AbelShikanda/hospitalitypos/commit/567eacfe76b2bbf209575ccbc512c7fdde7f9ea2))
* **orders:** capture notes on orders and rounds ([2439c03](https://github.com/AbelShikanda/hospitalitypos/commit/2439c037633aaaaa26ab6341dda21b993941d54a))
* **orders:** make order mutations idempotent ([77b86cf](https://github.com/AbelShikanda/hospitalitypos/commit/77b86cf8cc185817446ff926b5e09822b9fdbd46))
* **orders:** support reopening tabs and appending rounds ([d6867e8](https://github.com/AbelShikanda/hospitalitypos/commit/d6867e806858696d5972fc8b0cd42efb3dd2b2b2))
* **payments:** add cash, M-Pesa manual and PDQ capture ([bc901c7](https://github.com/AbelShikanda/hospitalitypos/commit/bc901c7b0e4e6fd06bfa525798469c0d644ab8f1))
* **payments:** add Daraja STK with encrypted credentials ([d8345f5](https://github.com/AbelShikanda/hospitalitypos/commit/d8345f51f67369dc3dedef9b5f6d7c24818d7ae0))
* **payments:** add payment domain model and contracts for M-Pesa and PDQ ([2843545](https://github.com/AbelShikanda/hospitalitypos/commit/2843545b37bdd64e6242d0b94c3a4ca24b2971a6))
* **pos:** add menu, floor and order taking ([73f5359](https://github.com/AbelShikanda/hospitalitypos/commit/73f5359ed4f1d7795b91538d413e8eed3295facb))
* **pwa:** add mode flags, update prompts and iOS splash ([675e5eb](https://github.com/AbelShikanda/hospitalitypos/commit/675e5ebdf91fa6b0984f6aba0852d73c35c89178))
* **pwa:** show release notes in update banner ([bdb7170](https://github.com/AbelShikanda/hospitalitypos/commit/bdb7170a976ab653cd8b2a101fb74e8e2519ada8))
* **reports:** add sales, staff, VAT reports and CSV export ([a604e7f](https://github.com/AbelShikanda/hospitalitypos/commit/a604e7f42df596c8f0991906dbbc5ee2f2621f5f))
* **shifts:** add RBAC, discounts, clock-in and Z-reports ([160490b](https://github.com/AbelShikanda/hospitalitypos/commit/160490b4cb5d84f01161a12fb492ff9ab9f4b421))
* **stock:** add recipe depletion, counts and alerts ([f882e5e](https://github.com/AbelShikanda/hospitalitypos/commit/f882e5ec1e93ac81baae2a69641fbd3134b915ae))
* **ui:** add dark/light design tokens ([8b76c27](https://github.com/AbelShikanda/hospitalitypos/commit/8b76c27cf51a597b88dbf3d710a4fa3631cf6ec8))
* **web:** add optimistic writes and local outbox ([bf0394f](https://github.com/AbelShikanda/hospitalitypos/commit/bf0394f4334209a52929b255b7998c5bf392230c))
* **web:** add rooms, reservations and tablet-safe controls ([bed0a59](https://github.com/AbelShikanda/hospitalitypos/commit/bed0a59f710efc1af71367b53b8aa77bd2c2563f))
* **web:** add shift gate, room booking UI, hosted demo and updates ([38697f7](https://github.com/AbelShikanda/hospitalitypos/commit/38697f74b2f821c926979f082af08446486d961f))
* **web:** add staff select and PIN login with session sign-out ([1a1d30c](https://github.com/AbelShikanda/hospitalitypos/commit/1a1d30cc1fa33cb809e3bcea37e92893648ac399))
* **web:** add Vite PWA shell with splash and dark-green identity ([645495d](https://github.com/AbelShikanda/hospitalitypos/commit/645495d3857bf6c44211bc2089ccaa79b9961bd0))
* **web:** allow editing table reservations ([e6f175c](https://github.com/AbelShikanda/hospitalitypos/commit/e6f175c9313989bb46293961c9b490456b507f2b))
* **web:** mark hosted demo and hide edge-only controls ([1446b7f](https://github.com/AbelShikanda/hospitalitypos/commit/1446b7fb17ad3da7a322785ca14629c55ef6427c))
