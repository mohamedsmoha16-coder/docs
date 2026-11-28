import { and, eq, inArray, isNull } from "drizzle-orm";

import { workspaceSessions, workspaceWifiCodes } from "../../drizzle/schema";
import { DEFAULT_HOURS, isOpen } from "../../lib/workspace/utils";
import { formatCommands, LIMIT_SLACK_SECONDS, parseRouterReport, WIFI_OFFLINE_AFTER_SECONDS, type RouterCommand } from "../../shared/wifi/protocol";
import { sha256, tokenMatches } from "../workspace/checkout";
import { clock, getSetting, putSetting, raiseAlert, requireDb, toSecond } from "../workspace/core";
import { autoCloseAt, sweepSessions } from "../workspace/sessions";
import { ensureSessionCodes, WIFI_SETTINGS } from "./codes";

const MIN_LIMIT_SECONDS = 60;

/**
 * One router round trip. The router tells us which users it holds; we answer with the difference to apply.
 * Desired state: one user per active session (limit = uptime used + seconds until the session's auto-close)
 * and one per live emergency code (limit = its minutes). Everything else the router holds is removed.
 */
export async function routerSync(body: string, key: string | undefined): Promise<{ status: number; text: string }> {
  const db = await requireDb();
  const hash = await getSetting(db, WIFI_SETTINGS.keyHash);
  if (!key || !hash || !tokenMatches(key, hash)) return { status: 401, text: "DSKE/1 denied\nend\n" };
  const report = parseRouterReport(body);
  if (!report) return { status: 400, text: "DSKE/1 bad-report\nend\n" };
  const now = toSecond(clock.now());
  const nowSeconds = Math.floor(now.getTime() / 1000);

  await putSetting(db, WIFI_SETTINGS.lastSync, now.toISOString());
  await putSetting(db, WIFI_SETTINGS.routerId, report.id || "router");
  await putSetting(db, WIFI_SETTINGS.routerVersion, report.version || "unknown");
  if ((await getSetting(db, WIFI_SETTINGS.state)) === "offline") {
    await putSetting(db, WIFI_SETTINGS.state, "online");
    await raiseAlert(db, "router_online", "info", { since: now.toISOString() });
  }
  if ((await getSetting(db, WIFI_SETTINGS.enabled)) !== "on") return { status: 200, text: formatCommands(nowSeconds, "off") };

  await sweepSessions(db, now); // close overdue sessions first so their codes drop out in this same reply
  await ensureSessionCodes(db);
  const sessionRows = await db.select({ code: workspaceWifiCodes.code, session: workspaceSessions }).from(workspaceWifiCodes)
    .innerJoin(workspaceSessions, eq(workspaceSessions.id, workspaceWifiCodes.sessionId))
    .where(and(eq(workspaceWifiCodes.kind, "session"), eq(workspaceSessions.status, "active")));
  const emergencyRows = await db.select().from(workspaceWifiCodes)
    .where(and(eq(workspaceWifiCodes.kind, "emergency"), isNull(workspaceWifiCodes.revokedAt), isNull(workspaceWifiCodes.exhaustedAt)));

  const reported = new Map(report.users.map((u) => [u.code, u]));
  const commands: RouterCommand[] = [];
  const keep = new Set<string>();

  for (const { code, session } of sessionRows) {
    keep.add(code);
    const remaining = Math.max(MIN_LIMIT_SECONDS, Math.floor((autoCloseAt(session).at.getTime() - now.getTime()) / 1000));
    const held = reported.get(code);
    const limit = (held?.uptime ?? 0) + remaining;
    if (!held) commands.push({ op: "add", code, limit, kind: "s" });
    else if (Math.abs(held.limit - limit) > LIMIT_SLACK_SECONDS) commands.push({ op: "set", code, limit });
  }

  const exhausted: number[] = [];
  for (const row of emergencyRows) {
    const limit = (row.minutes ?? 0) * 60;
    const held = reported.get(row.code);
    if (held && held.uptime > 0 && !row.firstSeenAt) {
      await db.update(workspaceWifiCodes).set({ firstSeenAt: now }).where(eq(workspaceWifiCodes.id, row.id));
      await raiseAlert(db, "emergency_code_used", "warn", { code: row.code, minutes: row.minutes });
    }
    if (held && held.uptime >= limit) { exhausted.push(row.id); continue; } // used up: drop it
    keep.add(row.code);
    if (!held) commands.push({ op: "add", code: row.code, limit, kind: "e" });
    else if (held.limit !== limit) commands.push({ op: "set", code: row.code, limit });
  }
  if (exhausted.length) await db.update(workspaceWifiCodes).set({ exhaustedAt: now }).where(inArray(workspaceWifiCodes.id, exhausted));

  for (const user of report.users) if (!keep.has(user.code)) commands.push({ op: "del", code: user.code });
  const online = report.users.filter((u) => u.online && keep.has(u.code)).map((u) => u.code);
  if (online.length) await db.update(workspaceWifiCodes).set({ lastSeenAt: now }).where(inArray(workspaceWifiCodes.code, online));
  return { status: 200, text: formatCommands(nowSeconds, commands) };
}

/** Sweeper step: one critical alert when a configured router stops syncing during opening hours, none while it stays down. */
export async function checkRouterHeartbeat(now = clock.now()) {
  const db = await requireDb();
  const [enabled, hash, last, state] = await Promise.all([WIFI_SETTINGS.enabled, WIFI_SETTINGS.keyHash, WIFI_SETTINGS.lastSync, WIFI_SETTINGS.state].map((k) => getSetting(db, k)));
  if (enabled !== "on" || !hash || !last || state === "offline" || !isOpen(DEFAULT_HOURS, now)) return false;
  if (now.getTime() - new Date(last).getTime() < WIFI_OFFLINE_AFTER_SECONDS * 1000) return false;
  await putSetting(db, WIFI_SETTINGS.state, "offline");
  await raiseAlert(db, "router_offline", "critical", { lastSync: last });
  return true;
}

export { sha256 as hashRouterKey };
