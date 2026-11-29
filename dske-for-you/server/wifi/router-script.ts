import { X509Certificate } from "node:crypto";

import { DEFAULT_HOURS } from "../../lib/workspace/utils";
import { WIFI_SYNC_SECONDS } from "../../shared/wifi/protocol";

/** Minutes after closing when the router-local guard removes every session user (works with the API down). */
export const CLOSING_GRACE_MINUTES = 5;

function closingGuardTime() {
  const latest = DEFAULT_HOURS.map((h) => h.closes).filter(Boolean).sort().pop() ?? "23:00:00";
  const total = Number(latest.slice(0, 2)) * 60 + Number(latest.slice(3, 5)) + CLOSING_GRACE_MINUTES;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}:00`;
}

/**
 * RouterOS v7 script for a MikroTik that already runs a Hotspot with local users (use-radius=no).
 * No venue computer: the router talks to the API itself, outbound HTTPS only (no port forwarding, no static IP).
 * Must be validated on the real router in Safe Mode before customers use it.
 */
/**
 * A venue server without a public domain uses its own CA (server/wifi/venue-tls.ts). The script carries that CA and
 * installs it, so certificate checking stays on. Only a well-formed PEM with our CA name is accepted: it is pasted
 * into a RouterOS string, where a quote or "$" would change the script.
 */
function trustBlock(pem: string) {
  if (!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/.test(pem)) throw new Error("router_script_bad_ca");
  const cn = /CN=(Dske Venue CA [0-9a-f]{6})/.exec(new X509Certificate(pem).subject)?.[1];
  if (!cn) throw new Error("router_script_bad_ca");
  const file = `dske-venue-ca-${cn.slice(-6)}.crt`;
  const body = pem.trim().replace(/\r/g, "").split("\n").join("\\n");
  return `
# This venue's own certificate authority (the server has no public domain). Certificate checking stays on: a server
# that is not signed by this CA is refused. An older Dske venue CA (a replaced PC) is no longer trusted.
/certificate remove [find where common-name~"^Dske Venue CA" and common-name!="${cn}"]
:if ([:len [/certificate find where common-name="${cn}"]] = 0) do={
  :if ([:len [/file find where name="${file}"]] = 0) do={ /file add name=${file} contents="${body}\\n" }
  :delay 1s
  /certificate import file-name=${file} passphrase=""
}
`;
}

export function routerScript(opts: { apiUrl: string; routerKey: string; openHosts?: string[]; trustCaPem?: string }) {
  const base = opts.apiUrl.replace(/\/+$/, "");
  const url = `${base}/api/wifi/sync`;
  // Reachable before a code is typed: the API (the app gets the code from it), plus the app and sign-in hosts.
  const hosts = [...new Set([new URL(base).hostname, ...(opts.openHosts ?? [])].filter((h) => /^[a-z0-9.-]+$/i.test(h)))];
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/api\/wifi\/sync$/.test(url)) throw new Error("router_script_needs_https_url");
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(opts.routerKey)) throw new Error("router_script_bad_key");
  return `# Dske for you - internet control for MikroTik RouterOS v7 (no venue computer needed)
# Paste in WinBox > New Terminal while in Safe Mode. Validate on this router before opening it to customers.
# Step 1 (once, in WinBox): IP > Hotspot > Hotspot Setup on the port/bridge the ceiling AP is plugged into.
# Step 2: paste this whole script. Re-pasting is safe: every "dske" item is replaced, nothing else is touched.
# dske-sync    every ${WIFI_SYNC_SECONDS}s: report our hotspot users, apply the reply only when it is complete ("end").
# dske-closing every day at ${closingGuardTime()}: removes every session user even when the API is unreachable.
# API unreachable = nothing changes: seated customers keep internet up to their limit; emergency codes keep working.

/system clock set time-zone-name=Africa/Cairo
/system ntp client set enabled=yes
${opts.trustCaPem ? trustBlock(opts.trustCaPem) : ""}
# Hotspot behaviour: code login (username = password = code), remembered for the day, one device per code.
# (Validated on RouterOS 7.16.2: "find where default=no" matches nothing, so we target each server's own profile.)
:foreach h in=[/ip hotspot find] do={ /ip hotspot profile set [/ip hotspot profile find where name=[/ip hotspot get $h profile]] login-by=http-pap,cookie http-cookie-lifetime=12h use-radius=no }
/ip hotspot user profile set [find where default] shared-users=1

# Walled garden: open before login so customers can get their code from the app.
/ip hotspot walled-garden remove [find where comment="dske"]
/ip hotspot walled-garden ip remove [find where comment="dske"]
${hosts.map((h) => `/ip hotspot walled-garden add dst-host=${h} comment="dske"
/ip hotspot walled-garden ip add dst-host=${h} action=accept comment="dske"`).join("\n")}

# Our Arabic/English login pages, downloaded from the API (re-run to refresh them).
:foreach h in=[/ip hotspot find] do={
  :local dir [/ip hotspot profile get [/ip hotspot profile find where name=[/ip hotspot get $h profile]] html-directory]
  /tool fetch url="${base}/api/wifi/login.html" check-certificate=yes-without-crl dst-path=($dir . "/login.html")
  /tool fetch url="${base}/api/wifi/alogin.html" check-certificate=yes-without-crl dst-path=($dir . "/alogin.html")
}
/system scheduler remove [find where name~"^dske-"]
/system script remove [find where name~"^dske-"]

/system script add name=dske-sync policy=read,write,test source={
:local url "${url}"
:local key "${opts.routerKey}"
:local body ("DSKE-ROUTER/1\\nid " . [/system identity get name] . "\\nver " . [/system resource get version] . "\\n")
:foreach u in=[/ip hotspot user find where comment~"^dske:"] do={
  :local n [/ip hotspot user get $u name]
  :local on 0
  :if ([:len [/ip hotspot active find where user=$n]] > 0) do={ :set on 1 }
  :set body ($body . "u " . $n . " " . [:tonum [/ip hotspot user get $u uptime]] . " " . $on . " " . [:tonum [/ip hotspot user get $u limit-uptime]] . "\\n")
}
:local reply ""
:local ok false
:do {
  :set reply ([/tool fetch url=$url http-method=post check-certificate=yes-without-crl http-header-field=("Content-Type: text/plain,X-Dske-Router-Key: " . $key) http-data=$body output=user as-value]->"data")
  :set ok true
} on-error={ :log warning "dske: API unreachable - nothing changed" }
:local n [:len $reply]
:local valid ($ok && [:pick $reply 0 9] = "DSKE/1 ok" && [:pick $reply ($n - 4) $n] = "end\\n")
:local start 0
:if ($valid) do={
  :set start ([:find $reply "\\n"] + 1)
  :if ((($n - 4 - $start) % 22) != 0) do={ :set valid false }
  :local j $start
  :while ($valid && $j < ($n - 4)) do={
    :local op [:pick $reply $j ($j + 3)]
    :if (!($op = "add" || $op = "set" || $op = "del") || [:pick $reply ($j + 3) ($j + 4)] != " " || [:pick $reply ($j + 12) ($j + 13)] != " " || [:pick $reply ($j + 19) ($j + 20)] != " " || [:pick $reply ($j + 21) ($j + 22)] != "\\n") do={ :set valid false }
    :set j ($j + 22)
  }
}
:if ($valid) do={
  :local i $start
  :while ($i < ($n - 4)) do={
    :local op [:pick $reply $i ($i + 3)]
    :local code [:pick $reply ($i + 4) ($i + 12)]
    :local lim [:totime ([:tonum [:pick $reply ($i + 13) ($i + 19)]] . "s")]
    :local kind [:pick $reply ($i + 20) ($i + 21)]
    :if ($op = "add") do={
      :if ([:len [/ip hotspot user find where name=$code]] = 0) do={
        /ip hotspot user add name=$code password=$code limit-uptime=$lim comment=("dske:" . $kind)
      } else={ /ip hotspot user set [find where name=$code] limit-uptime=$lim }
    }
    :if ($op = "set") do={ /ip hotspot user set [find where name=$code] limit-uptime=$lim }
    :if ($op = "del") do={
      /ip hotspot active remove [find where user=$code]
      /ip hotspot user remove [find where name=$code]
    }
    :set i ($i + 22)
  }
} else={ :if ($ok) do={ :log warning "dske: reply not applied (off, denied, incomplete or malformed)" } }
}

/system script add name=dske-closing policy=read,write,test source={
:foreach u in=[/ip hotspot user find where comment="dske:s"] do={
  :local n [/ip hotspot user get $u name]
  /ip hotspot active remove [find where user=$n]
  /ip hotspot user remove $u
}
:log info "dske: closing guard removed session users"
}

/system scheduler add name=dske-sync interval=${WIFI_SYNC_SECONDS}s start-time=startup on-event="/system script run dske-sync"
/system scheduler add name=dske-closing interval=1d start-time=${closingGuardTime()} on-event="/system script run dske-closing"
`;
}
