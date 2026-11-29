#!/usr/bin/env bash
# Router lab: the real MikroTik RouterOS (CHR) in QEMU + a second CHR as a customer device, driven against the API.
# Validates the exact script the Admin screen produces. Needs: qemu-system-x86, sshpass, openssl, curl, unzip;
# DATABASE_URL pointing at a *_dev/*_test database; the API running on 127.0.0.1:3000. Usage: pnpm router:lab
# LAB_MODE=venue: a venue PC without a domain. The API runs with VENUE_TLS=on ROUTER_HTTPS_PORT=3543
# VENUE_TLS_EXTRA_IPS=10.0.2.2 VENUE_TLS_DIR=<dir>; the router trusts nothing beforehand: the script installs the venue CA.
set -uo pipefail
VER="${ROUTEROS_VERSION:-7.16.2}"
MODE="${LAB_MODE:-hosted}"
LAB="${LAB_DIR:-/tmp/dske-router-lab}"
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
mkdir -p "$LAB/files" "$LAB/tls"; rm -f "$LAB/down" "$LAB/corrupt"
PASS=0; FAIL=0
ok() { echo "PASS  $1"; PASS=$((PASS + 1)); }
bad() { echo "FAIL  $1"; FAIL=$((FAIL + 1)); }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (got '$2', want '$3')"; fi; }
ros() { sshpass -p '' ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=20 -p "$1" admin@127.0.0.1 "$2" 2>&1 | tr -d '\r'; }
R() { ros 2222 "$1"; }
C() { ros 2223 "$1"; }
act() { (cd "$ROOT" && npx tsx scripts/router-lab/act.ts "$@" 2>&1 | grep -v '^\[OAuth\]' | tail -1); }
users_named() { R "/ip hotspot user print count-only where name=\"$1\""; }
browse() { C '/tool fetch url="http://1.1.1.1/" output=none' | grep -c 'login?dst='; }
cleanup() { [ "${KEEP:-0}" = 1 ] && return; pkill -f "qemu-system-x86_64.*$LAB" 2>/dev/null; pkill -f "router-lab/proxy.mjs $LAB" 2>/dev/null; true; }
trap cleanup EXIT

curl -sf -o /dev/null http://127.0.0.1:3000/api/health || { echo "API not running on :3000 (start it with DATABASE_URL set)"; exit 2; }
[ -f "$LAB/chr-$VER.img" ] || { curl -sSf -o "$LAB/chr.zip" "https://download.mikrotik.com/routeros/$VER/chr-$VER.img.zip" && unzip -o -q "$LAB/chr.zip" -d "$LAB"; } || { echo "cannot download RouterOS $VER"; exit 2; }
cp -f "$LAB/chr-$VER.img" "$LAB/main.img"; cp -f "$LAB/chr-$VER.img" "$LAB/client.img"

# Lab TLS: the router checks certificates exactly as in production. Hosted mode: a lab CA the router is told to trust.
# Venue mode: the venue server's own certificate (SAN includes 10.0.2.2); trust must come from the script itself.
if [ "$MODE" = venue ]; then
  VT="${VENUE_TLS_DIR:-}"; [ -f "$VT/server.crt" ] && [ -f "$VT/ca.crt" ] || { echo "venue TLS not found in VENUE_TLS_DIR (start the API with VENUE_TLS=on ...)"; exit 2; }
  cp "$VT/server.crt" "$VT/server.key" "$LAB/tls/"
else
(cd "$LAB/tls" && openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 7 -subj "/CN=Dske Lab CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
  && openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=10.0.2.2" \
  && printf "subjectAltName=IP:10.0.2.2\nextendedKeyUsage=serverAuth\n" > ext.cnf \
  && openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 7 -extfile ext.cnf) >/dev/null 2>&1
cp "$LAB/tls/ca.crt" "$LAB/files/lab-ca.crt"
fi
(nohup node "$HERE/proxy.mjs" "$LAB" > "$LAB/proxy.out" 2>&1 &)

qemu-system-x86_64 -m 256 -smp 2 -nographic -monitor none -serial "file:$LAB/main.log" -drive "file=$LAB/main.img,format=raw,if=virtio" \
  -netdev user,id=wan,hostfwd=tcp:127.0.0.1:2222-:22 -device virtio-net-pci,netdev=wan -netdev socket,id=lan,listen=127.0.0.1:12345 -device virtio-net-pci,netdev=lan >/dev/null 2>&1 &
sleep 3
qemu-system-x86_64 -m 256 -smp 1 -nographic -monitor none -serial "file:$LAB/client.log" -drive "file=$LAB/client.img,format=raw,if=virtio" \
  -netdev user,id=mgmt,hostfwd=tcp:127.0.0.1:2223-:22 -device virtio-net-pci,netdev=mgmt -netdev socket,id=lan,connect=127.0.0.1:12345 -device virtio-net-pci,netdev=lan >/dev/null 2>&1 &
for port in 2222 2223; do for _ in $(seq 1 60); do ros $port ':put ok' | grep -q ok && break; sleep 5; done; done
check "RouterOS $VER boots and answers" "$(R ':put [/system resource get version]' | cut -d' ' -f1)" "$VER"

# What the WinBox Hotspot Setup wizard creates on the access point's port (ether2 here).
R '/ip address add address=10.5.50.1/24 interface=ether2; /ip pool add name=hs-pool ranges=10.5.50.2-10.5.50.254; /ip dhcp-server add name=dhcp1 interface=ether2 address-pool=hs-pool; /ip dhcp-server network add address=10.5.50.0/24 gateway=10.5.50.1 dns-server=10.5.50.1; /ip dns set allow-remote-requests=yes; /ip hotspot profile add name=hsprof1 hotspot-address=10.5.50.1 html-directory=hotspot; /ip hotspot add name=hotspot1 interface=ether2 address-pool=hs-pool profile=hsprof1 disabled=no; /ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade' >/dev/null
[ "$MODE" = venue ] || { R '/tool fetch url="http://10.0.2.2:3080/lab-ca.crt" dst-path=lab-ca.crt' >/dev/null; sleep 1; R '/certificate import file-name=lab-ca.crt passphrase=""' >/dev/null; }

# The exact script the owner pastes (Admin > New router key + script).
act key "https://10.0.2.2:3443" "$LAB/files/dske.rsc" >/dev/null
R '/tool fetch url="http://10.0.2.2:3080/dske.rsc" dst-path=dske.rsc' >/dev/null; sleep 1
check "script imports without errors" "$(R '/import file-name=dske.rsc' | grep -c 'executed successfully')" "1"
if [ "$MODE" = venue ]; then
  check "venue CA installed from the script and trusted" "$(R '/certificate print count-only where common-name~"^Dske Venue CA" and trusted')" "1"
  check "pasting the script again is clean (still one venue CA)" "$(R '/import file-name=dske.rsc' | grep -c 'executed successfully')/$(R '/certificate print count-only where common-name~"^Dske Venue CA"')" "1/1"
  check "router reaches the venue server's own HTTPS port, certificate checked" "$(R ':put ([/tool fetch url="https://10.0.2.2:3543/api/health" check-certificate=yes-without-crl output=user as-value]->"data")' | grep -c '"ok":true')" "1"
fi
check "hotspot logs in by code (http-pap)" "$(R ':put [/ip hotspot profile get [find name=hsprof1] login-by]' | grep -c 'http-pap')" "1"
check "our login page is installed" "$(R ':put [:len [/file get hotspot/login.html contents]]' | awk '$1>3000{print "yes"}')" "yes"
check "sync and closing guard are scheduled" "$(R '/system scheduler print count-only where name~"^dske-"')" "2"

C '/ip dhcp-client add interface=ether2 add-default-route=no use-peer-dns=no' >/dev/null; sleep 12
C '/ip route add dst-address=1.1.1.1/32 gateway=10.5.50.1' >/dev/null
check "customer device gets an address from the hotspot" "$(C '/ip address print count-only where interface=ether2')" "1"
check "without a session, browsing lands on the login page" "$(browse)" "1"

CODE=$(act open floor1)
check "the lab customer's session opens and gets an internet code" "$(echo "$CODE" | grep -cE '^[A-Z0-9]{8}$')" "1"
sleep 20
check "a new session's code reaches the router within one sync" "$(users_named "$CODE")" "1"
C "/tool fetch url=\"http://10.5.50.1/login\" http-method=post http-data=\"username=ZZZZ2222&password=ZZZZ2222&dst=&popup=true\" output=none" >/dev/null
check "a wrong code is refused" "$(R '/ip hotspot active print count-only')" "0"
C "/tool fetch url=\"http://10.5.50.1/login\" http-method=post http-data=\"username=$CODE&password=$CODE&dst=&popup=true\" output=none" >/dev/null
check "the right code logs the device in" "$(R '/ip hotspot active print count-only')" "1"
check "logged in, browsing is no longer caught" "$(browse)" "0"

touch "$LAB/down"; act close >/dev/null; sleep 35
check "API down: the router changes nothing" "$(users_named "$CODE")" "1"
rm -f "$LAB/down"; sleep 20
check "API back: the ended session is removed" "$(users_named "$CODE")" "0"
check "after the session, browsing lands on the login page again" "$(browse)" "1"

CODE=$(act open floor2)
check "a second session gets its own code" "$(echo "$CODE" | grep -cE '^[A-Z0-9]{8}$')" "1"
touch "$LAB/corrupt"; sleep 35
check "a damaged reply is refused as a whole" "$(users_named "$CODE")" "0"
rm -f "$LAB/corrupt"; sleep 20
check "the next clean reply is applied" "$(users_named "$CODE")" "1"

act emergency 2 >/dev/null; sleep 20; touch "$LAB/down"
R '/system script run dske-closing' >/dev/null
check "closing guard clears session users with the API down" "$(R '/ip hotspot user print count-only where comment="dske:s"')" "0"
check "closing guard keeps emergency codes" "$(R '/ip hotspot user print count-only where comment="dske:e"' | awk '$1>=2{print "yes"}')" "yes"
rm -f "$LAB/down"; act close >/dev/null

echo "router lab: $PASS passed, $FAIL failed (RouterOS $VER, $MODE mode)"
exit $((FAIL > 0))
