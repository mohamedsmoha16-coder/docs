// Router ⇄ API protocol for internet access. Plain text so a RouterOS script can produce and apply it line by line.
//
// Router → API (POST /api/wifi/sync, header X-Dske-Router-Key):
//   DSKE-ROUTER/1
//   id <router identity>            ver <RouterOS version>
//   u <code> <uptimeSeconds> <online 0|1> <limitSeconds>   one line per hotspot user the router holds for us
//
// API → router:
//   DSKE/1 ok <unixSeconds>   |   DSKE/1 off
//   add <code> <limitSeconds> <s|e>     create the hotspot user (s = session, e = emergency)
//   set <code> <limitSeconds> -         change the user's total uptime limit
//   del <code> 000000 -                 remove the user and disconnect its device
//   end                                 the router applies NOTHING unless this last line arrived (no half updates)
// Command lines are FIXED WIDTH (21 chars: op 0-3, code 4-12, limit 13-19 zero-padded, kind 20) so the RouterOS
// script reads them by position. The router never executes text from the API: only these three operations.
//
// Fail-safe by design: when the API is unreachable the router changes nothing. Users keep the access they had,
// capped by their uptime limit, and a router-local scheduler removes every session user at closing time.

export const WIFI_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O, 1/I/L: easy to read aloud and type
export const WIFI_CODE_LENGTH = 8;
export const WIFI_SYNC_SECONDS = 15;
export const WIFI_OFFLINE_AFTER_SECONDS = 120;
export const MAX_REPORT_USERS = 2000;
/** A "set" is only sent when the limit moves by more than this, so routers are not rewritten every tick. */
export const LIMIT_SLACK_SECONDS = 60;
/** Fits the 6-digit limit field (about 11.5 days); real limits are hours. */
export const MAX_LIMIT_SECONDS = 999_999;
export const COMMAND_LINE_LENGTH = 21;

export const isWifiCode = (value: string) => value.length === WIFI_CODE_LENGTH && [...value].every((ch) => WIFI_CODE_ALPHABET.includes(ch));

export type RouterUser = { code: string; uptime: number; online: boolean; limit: number };
export type RouterReport = { id: string; version: string; users: RouterUser[] };
export type RouterCommand =
  | { op: "add"; code: string; limit: number; kind: "s" | "e" }
  | { op: "set"; code: string; limit: number }
  | { op: "del"; code: string };

/** Tolerant parser: unknown or malformed lines are skipped, never fatal. Returns null when the header is wrong. */
export function parseRouterReport(text: string): RouterReport | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines[0] !== "DSKE-ROUTER/1") return null;
  const report: RouterReport = { id: "", version: "", users: [] };
  const seen = new Set<string>();
  for (const line of lines.slice(1)) {
    const [tag, a = "", b = "", c = "", d = ""] = line.split(/\s+/);
    if (tag === "id") report.id = a.slice(0, 64);
    else if (tag === "ver") report.version = a.slice(0, 32);
    else if (tag === "u" && isWifiCode(a) && !seen.has(a) && report.users.length < MAX_REPORT_USERS) {
      const uptime = Number(b);
      if (!Number.isInteger(uptime) || uptime < 0) continue;
      seen.add(a);
      const limit = Number(d);
      report.users.push({ code: a, uptime, online: c === "1", limit: Number.isInteger(limit) && limit > 0 ? limit : 0 });
    }
  }
  return report;
}

export function formatRouterReport(report: RouterReport): string {
  return ["DSKE-ROUTER/1", `id ${report.id || "router"}`, `ver ${report.version || "unknown"}`, ...report.users.map((u) => `u ${u.code} ${u.uptime} ${u.online ? 1 : 0} ${u.limit}`)].join("\n");
}

export function formatCommands(nowSeconds: number, commands: RouterCommand[] | "off"): string {
  if (commands === "off") return "DSKE/1 off\nend\n";
  const pad = (n: number) => String(Math.min(MAX_LIMIT_SECONDS, Math.max(0, Math.floor(n)))).padStart(6, "0");
  const body = commands.map((c) => (c.op === "add" ? `add ${c.code} ${pad(c.limit)} ${c.kind}` : c.op === "set" ? `set ${c.code} ${pad(c.limit)} -` : `del ${c.code} 000000 -`));
  return [`DSKE/1 ok ${nowSeconds}`, ...body, "end"].join("\n") + "\n";
}

/** What a router does with a reply: only a complete reply (header + "end") is applied. */
export function parseCommands(text: string): { mode: "ok" | "off"; commands: RouterCommand[] } | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines[lines.length - 1] !== "end") return null;
  if (lines[0] === "DSKE/1 off") return { mode: "off", commands: [] };
  if (!/^DSKE\/1 ok \d+$/.test(lines[0] ?? "")) return null;
  const commands: RouterCommand[] = [];
  for (const line of lines.slice(1, -1)) {
    const [op, code = "", n = "", kind = ""] = line.split(/\s+/);
    if (!isWifiCode(code)) return null;
    const limit = Number(n);
    if (op === "add" && Number.isInteger(limit) && limit > 0 && (kind === "s" || kind === "e")) commands.push({ op, code, limit, kind });
    else if (op === "set" && Number.isInteger(limit) && limit > 0) commands.push({ op, code, limit });
    else if (op === "del") commands.push({ op, code });
    else return null; // an unknown line means a corrupted reply: apply nothing
  }
  return { mode: "ok", commands };
}
