# Dske for you — locked decisions (single source of truth)

<!-- Read by: .claude/hooks/promptmaster.mjs (injected into every prompt) and the dske-ops MCP server (prices, hours). -->
<!-- Lock from a prompt (first line):   lock: some.key = value      Unlock:   unlock some.key -->
<!-- Line format the tools parse:        - key = value               Keep one decision per line. -->

## product
- product.name = Dske for you
- product.source_language = ar (Arabic is the source text; English is a translation layer)
- product.direction = rtl for ar, ltr for en; the choice is stored locally per device
- product.brand = midnight navy / ivory / copper, geometric R4 mark (TODO §9)
- product.build_mode = incremental on the existing Expo template; never recreate the project or change Expo/iOS/Android identifiers
- product.reference = reference/legacy-source is read-only audit material; never imported at runtime, never deleted
- product.apps = three apps from one codebase (APP_VARIANT): customer "Dske for you" keeps the original identifiers forever; desk "Dske Desk" (.desk); owner "Dske Owner" (.owner, admin/owner accounts only); the private developer app comes last (owner, 2026-11-28)

## stack
- stack.app = Expo + expo-router + React Native + NativeWind + TypeScript (versions: whatever package.json pins; upgrade only on request)
- stack.api = Express + tRPC 11 + superjson on port 3000
- stack.metro = port 8081
- stack.db = MySQL via Drizzle ORM (managed); Supabase is NOT connected in this project
- stack.pm = pnpm with node-linker=hoisted
- stack.dev_processes = run api and metro as two separate managed entries; never leave `pnpm dev` running as a resident process

## prices (EGP; format hourly/day-cap; "-" means none)
- price.floor1.student = 15/60
- price.floor1.non_student = 20/80
- price.floor2.student = 20/80
- price.floor2.non_student = 25/120
- price.room_small.any = 100/-
- price.room_medium.any = 120/-
- price.room_large.any = 180/-
- billing.round_minutes = 15
- billing.day_pass = the day cap of the space and customer type; floor1 and floor2 only
- billing.authority = the server recomputes every charged amount; client prices are display-only

## hours (dow 0=Sun … 5=Fri, 6=Sat)
- hours.timezone = Africa/Cairo
- hours.default = 08:30-23:00
- hours.fri = 16:00-23:00
- hours.outside = open_session is refused with outside_hours; override allowed for admin/owner only
- hours.closing = active sessions are closed at closing time

## capacity
- capacity.null_means = unlimited
- capacity.full = open_session is refused with space_full; the seat check and insert are race-safe (one lock per space)

## payments
- payments.gateway = none (owner's final decision; Paymob stays off)
- payments.methods = wallet_manual + cash_at_reception
- payments.wallet_receiver = 01158395709 (display only; a phone number is not a payment API)
- payments.fail_closed = no barcode, QR, or paid status without an authenticated server user and a persisted server record
- payments.staff_amount = staff type the received amount; it must equal the invoice exactly
- payments.reference_once = a wallet transfer reference can be used once
- payments.owner_alert = every approval raises an owner-visible alert
- payments.cash_rounding = cash invoices round UP to the next multiple of 5 EGP (43 → 45) as a recorded "rounding" line paid with the invoice; wallet transfers stay exact (owner, 2026-11-28)

## customers
- students.verification = human judgement by reception/admin on site (the verify button); no document workflow; closed topic — do not raise it again (owner, 2026-11-28)

## rooms
- rooms.classrooms = the classrooms are room_small (100/h), room_medium (120/h), room_large (180/h) in Business, floor 2; customers book a specific one; they pay the real time through the normal room session; a walk-in is refused while another customer's booking covers now (room_booked) (owner, 2026-11-28)
- rooms.generic_classroom = retired (inactive); old bookings stay visible to staff

## tables
- tables.numbering = 27 tables in total across both floors, numbered 1-27 (owner can change the count in Admin); chairs are not tracked; several customers may share a table; customers pick/change their table during a floor session; the table shows on the kitchen board and the live floor (owner, 2026-11-28)

## roles
- roles.set = customer (user), reception, admin, owner
- roles.reception = may view and confirm checkouts; admin and owner keep supervision rights
- roles.customer = may never view or confirm another customer's checkout

## integrations
- integrations.telegram = off until the owner sets secrets, a route, and a verification path
- integrations.email = off until the owner sets secrets, a route, and a verification path
- integrations.wifi = router-native MikroTik hotspot synced with the API every 15 s over outbound HTTPS (no venue computer, no RADIUS); API down = the router keeps current users within their limits, emergency codes keep working, a router-local guard clears session users at closing; built, simulated (chaos tests) and validated on real RouterOS 7.16.2 in the sandbox lab (`pnpm router:lab`, 18/18); OFF by default — the owner turns it on in Admin after pasting the script at the venue
- hardware.venue = WE fiber ONT Tianyi TG5241 (its Wi-Fi must be OFF) -> MikroTik router (RouterOS v7; exact model to confirm in WinBox) -> TP-Link EAP225(EU) v4 ceiling AP (standalone, open SSID on the hotspot network); default passwords must be changed
- integrations.wifi_payments = internet follows the active session (seat + internet are one purchase); payment rules are unchanged
- integrations.owner_push = off by default; the owner turns it on in Admin; uses only the template's built-in owner notification (BUILT_IN_FORGE_*); sends aggregates, alert kinds and staff ids — never customer names, phones, references or free text

## release
- release.claims = never say APK/AAB/iOS/TestFlight is ready before a real build succeeds
- release.auto_publish = off
- release.testing = free first: local debug-signed Android APKs built in the sandbox (`pnpm android:apk`), iPhone via the web app (Add to Home Screen); no Google Play / Apple / EAS account until the owner decides (owner, 2026-11-28)
- release.icons = six icons in assets/images, no baked rounded corners; logoUrl only as a valid HTTPS URL

## process (binding for the whole session, applied automatically, not up for discussion — owner, 2026-11-29)
- process.promptmaster = every request from the owner AND every task Claude starts for itself on this project goes through PromptMaster first (rewrite → waste → locks → receipt → execute), prepared against the latest state the hook prints (recent commits + open owner decisions); no step may skip it
- quality.no_dead_code = no padding: code, files, exports or libraries that nothing uses are replaced with what is correct, or deleted when they have no use; `pnpm gate` fails on them (knip); a flagged item is kept only when verified as used (platform variants, CLI tools) and listed with its reason in knip.jsonc

## safety
- safety.secrets = never in code, logs, commits, or prompts; never plant fake keys
- safety.pii = never log customer phone numbers or names in plain server logs
- safety.alerts = never use Alert.alert as the only confirmation (it does nothing on web)

## locked
