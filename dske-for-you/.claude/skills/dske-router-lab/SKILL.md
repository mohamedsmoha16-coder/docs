---
name: dske-router-lab
description: Test anything that touches the venue internet (MikroTik router script, hotspot login pages, /api/wifi sync protocol, emergency codes, closing guard) on the REAL RouterOS in the sandbox — CHR in QEMU plus a second CHR as a customer device. Use it before committing any change under server/wifi/, shared/wifi/ or tests/helpers/router-sim.ts, and whenever someone asks whether the router setup "really works". No venue access is needed or requested.
---

# Router lab — real RouterOS, no venue access

The simulator (`tests/helpers/router-sim.ts`) proves the logic; only RouterOS itself proves the script. The lab caught
two bugs the simulator could not: `find where default=no` matches nothing on RouterOS 7 (code login was never
switched on), and the login-page download failed for the same reason.

## Run it
1. Dev database + API running on 127.0.0.1:3000 (`DATABASE_URL` must name a `*_dev`/`*_test` database).
2. `DATABASE_URL=… pnpm router:lab` (first run downloads CHR from download.mikrotik.com; `ROUTEROS_VERSION=7.x.y` to pin).
3. Read the PASS/FAIL table; exit code 0 = all passed. `KEEP=1` leaves both routers running for manual digging:
   `ssh -p 2222 admin@127.0.0.1` (venue router), `ssh -p 2223 admin@127.0.0.1` (customer device). Empty password.

## What it does
- Main CHR: ether1 = internet + our API at 10.0.2.2 (HTTPS with a lab CA the router is told to trust — certificate
  checking stays exactly as in production); ether2 = the access-point port, configured like the WinBox Hotspot Setup wizard.
- Imports the exact script Admin produces (`scripts/router-lab/act.ts key`), then checks 18 behaviours: import clean,
  http-pap login, our pages installed, schedulers, DHCP to devices, captive redirect, code reaches router within one
  sync, wrong code refused, right code online, outage changes nothing, recovery removes ended sessions, damaged reply
  refused as a whole, closing guard clears sessions and keeps emergency codes.
- Outage / damage are simulated by `scripts/router-lab/proxy.mjs`: `touch $LAB_DIR/down` or `$LAB_DIR/corrupt`.

## Venue mode (a venue PC, no public domain)
The venue server issues its own certificates (`server/wifi/venue-tls.ts`: a CA made once in `data/tls`, a server
certificate for the PC's addresses) and serves HTTPS for the router on `ROUTER_HTTPS_PORT` (3443). The router script
embeds that CA and installs it (`/file add` + `/certificate import`, once; older Dske venue CAs removed), so
`check-certificate=yes-without-crl` stays on. Run: API with `VENUE_TLS=on ROUTER_HTTPS_PORT=3543
VENUE_TLS_EXTRA_IPS=10.0.2.2 VENUE_TLS_DIR=<dir>`, then `LAB_MODE=venue VENUE_TLS_DIR=<dir> pnpm router:lab`. The router
trusts nothing beforehand; extra checks: CA installed and trusted, re-paste clean (one CA), the server's own HTTPS port
reachable with checking on. Probe on 7.16.2 also proved a server not signed by the venue CA is refused.

## Rules
- Never point the lab at a production database (`act.ts` refuses).
- A failing lab check blocks the change, same as a P0 in `dske_audit`. Fix the script, add a unit assertion in
  `tests/wifi.protocol.test.ts` for the RouterOS quirk, rerun the lab.
- Report what ran: RouterOS version, PASS/FAIL counts. Never claim venue readiness from the simulator alone.
