# Dske for you

Coworking app for an Egyptian workspace: customers start sessions, order from the menu, book the classroom and pay
by wallet transfer or cash at reception; staff run the desk, the kitchen and customer check-in; the owner reviews
alerts, revenue, occupancy, prices and roles. Arabic first, full English, RTL/LTR.

Expo + expo-router + React Native · Express + tRPC 11 · Drizzle (MySQL) · NativeWind · pnpm 9.

## Run locally

```bash
pnpm install                      # then set the variables in the table below
pnpm db:push                      # applies drizzle/0000…0008 (every change after 0003 is additive only)
pnpm db:seed                      # spaces, 20-item menu, wallet receiver — idempotent, never overwrites prices
pnpm dev:server                   # API on :3000 (sweeper closes overdue sessions and expires QR codes every minute)
pnpm dev:metro                    # app on :8081 (web) — run as a separate process
```

| Variable | Used for |
|---|---|
| `DATABASE_URL` | MySQL connection (required for every API call) |
| `JWT_SECRET` | session signing (optional: without it the server generates one once and keeps it in the database) |
| `TRUST_PROXY` | exact number of proxy hops in front of the API (default 0: direct connections, as on a venue PC) |
| `BUILT_IN_FORGE_API_URL`, `BUILT_IN_FORGE_API_KEY` | owner alerts outside the app (Admin → automation), off until set |
| `EXPO_PUBLIC_API_BASE_URL` | API origin for the app when it is not derived from the host name |

## Sign-in: venue accounts
Customers sign up with an Egyptian mobile number + password kept on this server (`server/auth/`; no SMS, no external
service). The owner account: `pnpm owner:create <mobile> "<name>"` on the server (an existing number needs
`--promote-existing`). Staff are promoted by the owner in Admin. Forgot password: the desk issues a single-use recovery
code (15 min); the customer types it with a new password of their own. Password changes sign out older devices.

## Venue server (one computer, one address)
`pnpm db:migrate` (apply migrations only; `db:push` also generates them and is for development), `pnpm venue:build`
(web app as a single page + server bundle), then `pnpm venue:start`: the API and the web app on :3000, so Android apps
connect to `<pc-ip>:3000` and iPhones open it in Safari. `pnpm venue:backup`: gzip SQL dump into `backups/` (newest 30;
`BACKUP_DIR`, `BACKUP_KEEP`). Step-by-step (Arabic): `VENUE_SERVER.md`.

## Checks

```bash
pnpm check        # TypeScript
pnpm lint
pnpm test         # unit tests; add TEST_DATABASE_URL=mysql://…/<name>_test for the integration suites
pnpm gate         # all of the above + MCP self-test + dske_audit, with a PASS/FAIL table
```

Integration tests run against a real MySQL/MariaDB and refuse any database whose name does not end in `_test`.

## Where things are

- `server/workspace/` — business rules: sessions, checkout + settlement, orders, bookings, customers, admin, sweeper.
- `shared/workspace/` — pure rules shared with the app (QR payload, money, phone/reference validation, error codes).
- `app/(tabs)/` customer app · `app/staff/` operations console · `components/dske/` design kit · `lib/workspace/copy/` all strings.
- `.claude/` + `CLAUDE.md` + `DSKE_MASTER.md` — the engineering kit (locked decisions, skills, `dske-ops` MCP server, hooks).
- `TODO.md` — status per area and the decisions still needed from the owner.

## Internet control (MikroTik; the router enforces it, no computer needed for that)
The router enforces access itself (Hotspot with local users) and syncs with `POST /api/wifi/sync` every 15 s over
outbound HTTPS. API unreachable = nothing changes on the router: seated customers keep internet up to their limit,
emergency codes keep working, and a router-local scheduler removes session users at closing.
1. Hosted server: set `PUBLIC_API_URL=https://…`. Venue PC (no domain): nothing to set. The PC issues its own
   certificates (`server/wifi/venue-tls.ts`, `data/tls`) and serves the router on `ROUTER_HTTPS_PORT` (3443). The
   script installs that CA on the router, so certificate checking stays on. Open Admin at the PC's network address.
2. Admin → Internet & router → "New router key + script" (owner only; the key is shown once) → paste in WinBox in Safe Mode.
3. Validate on the real router, then the owner turns internet control on. It is OFF by default.
Lab: `pnpm router:lab` (hosted) or `LAB_MODE=venue … pnpm router:lab` (see the `dske-router-lab` skill).
Protocol: `shared/wifi/protocol.ts`. Router simulator and chaos tests: `tests/helpers/router-sim.ts`, `tests/integration/wifi*.test.ts`.

## Four apps from one codebase
`APP_VARIANT` picks the app at build time (`app.config.ts`): `customer` (Dske for you, original identifiers), `desk`
(Dske Desk, `.desk`), `owner` (Dske Owner, `.owner`) and `dev` (Dske Dev, `.dev`: the owner's system console for the
venue server — server, database migrations, session key, router HTTPS and sync, backups and "back up now", log
problems; owner-only on the server; APK only, never a store build). Locally: `APP_VARIANT=desk pnpm dev:metro`. Builds (need EAS
credentials, nothing is submitted automatically): `eas build --profile desk-preview` (APK) or `desk-production` (AAB).
Icons for the staff apps: `pnpm icons` writes `assets/images/variants/<app>/` (`pnpm icons variants/dev` renders one app only).

## Free test builds (no accounts)
`pnpm android:apk customer [https://api.example.com]` → `dist/android/dske-customer-<date>.apk`, installable on any
Android phone (allow "install unknown apps"); without an address the app asks for the server on first launch. Same for
`desk`, `owner` and `dev`. Each build has a higher versionCode and installs over the previous one (same debug key), keeping
the phone's sign-in; before customers get APKs, sign with a private release key. Before sending one: `pnpm android:emulator` + `ABIS=x86_64 pnpm android:apk customer` +
`pnpm android:lab` (first launch, RTL, keyboard, sign-up, no failed API call); Desk: `pnpm android:lab:desk`
(background order alerts end to end, printed receipt); Owner: `pnpm android:lab:owner` (day close print, CSV share);
Dev: `pnpm android:lab:dev` (system console + a real backup). iPhone testing: the web app in Safari →
Share → Add to Home Screen. Store builds (EAS, Google Play, App Store) come later.

