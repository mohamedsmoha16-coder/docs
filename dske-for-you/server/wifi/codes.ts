import { randomInt } from "node:crypto";
import { and, asc, desc, eq, isNull } from "drizzle-orm";

import { workspaceSessions, workspaceWifiCodes } from "../../drizzle/schema";
import { WIFI_CODE_ALPHABET, WIFI_CODE_LENGTH } from "../../shared/wifi/protocol";
import { clock, fail, getSetting, isDuplicateKey, raiseAlert, requireDb, toSecond, type Exec } from "../workspace/core";

export const WIFI_SETTINGS = {
  enabled: "wifi.enabled",
  keyHash: "wifi.router_key_hash",
  lastSync: "wifi.last_sync",
  routerId: "wifi.router_id",
  routerVersion: "wifi.router_version",
  state: "wifi.router_state",
  ssid: "wifi.ssid",
} as const;
export const DEFAULT_SSID = "Dske for you";

export function newWifiCode(): string {
  let code = "";
  for (let i = 0; i < WIFI_CODE_LENGTH; i++) code += WIFI_CODE_ALPHABET[randomInt(WIFI_CODE_ALPHABET.length)];
  return code;
}

/** Inserts a code, retrying on the (rare) random collision. A duplicate sessionId means another call already did it. */
async function insertCode(exec: Exec, values: { kind: "session" | "emergency"; sessionId?: number; minutes?: number; createdById?: number }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newWifiCode();
    try {
      await exec.insert(workspaceWifiCodes).values({ ...values, code, createdAt: toSecond(clock.now()) });
      return code;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      if (values.sessionId) {
        const [row] = await exec.select({ code: workspaceWifiCodes.code }).from(workspaceWifiCodes).where(eq(workspaceWifiCodes.sessionId, values.sessionId)).limit(1);
        if (row) return row.code;
      }
    }
  }
  throw new Error("wifi_code_generation_failed");
}

/** Every active session gets exactly one code (idempotent; safe to call from several places at once). */
export async function ensureSessionCodes(exec: Exec) {
  const missing = await exec.select({ id: workspaceSessions.id }).from(workspaceSessions)
    .leftJoin(workspaceWifiCodes, eq(workspaceWifiCodes.sessionId, workspaceSessions.id))
    .where(and(eq(workspaceSessions.status, "active"), isNull(workspaceWifiCodes.id)));
  for (const row of missing) await insertCode(exec, { kind: "session", sessionId: row.id });
  return missing.length;
}

/** The customer's internet card: shown only while the owner has Wi-Fi control on and the customer is seated. */
export async function customerWifi(exec: Exec, userId: number) {
  if ((await getSetting(exec, WIFI_SETTINGS.enabled)) !== "on") return null;
  const [session] = await exec.select({ id: workspaceSessions.id }).from(workspaceSessions).where(and(eq(workspaceSessions.userId, userId), eq(workspaceSessions.status, "active"))).limit(1);
  if (!session) return null;
  const [existing] = await exec.select({ code: workspaceWifiCodes.code }).from(workspaceWifiCodes).where(eq(workspaceWifiCodes.sessionId, session.id)).limit(1);
  const code = existing?.code ?? (await insertCode(exec, { kind: "session", sessionId: session.id }));
  return { code, ssid: (await getSetting(exec, WIFI_SETTINGS.ssid)) ?? DEFAULT_SSID };
}

export async function createEmergencyCodes(actor: { id: number }, count: number, minutes: number) {
  if (!Number.isInteger(count) || count < 1 || count > 50 || !Number.isInteger(minutes) || minutes < 30 || minutes > 720) fail("invalid_emergency_codes");
  const db = await requireDb();
  const codes: string[] = [];
  for (let i = 0; i < count; i++) codes.push(await insertCode(db, { kind: "emergency", minutes, createdById: actor.id }));
  await raiseAlert(db, "emergency_codes_created", "warn", { count, minutes, by: actor.id });
  return { codes };
}

export async function revokeEmergencyCode(actor: { id: number }, id: number) {
  const db = await requireDb();
  await db.update(workspaceWifiCodes).set({ revokedAt: toSecond(clock.now()) }).where(and(eq(workspaceWifiCodes.id, id), eq(workspaceWifiCodes.kind, "emergency"), isNull(workspaceWifiCodes.revokedAt)));
  await raiseAlert(db, "emergency_code_revoked", "info", { id, by: actor.id });
  return { id };
}

/** Live emergency codes (not revoked, not used up), newest first. Reception keeps an offline copy. */
export async function emergencyCodes(exec: Exec) {
  const rows = await exec.select().from(workspaceWifiCodes)
    .where(and(eq(workspaceWifiCodes.kind, "emergency"), isNull(workspaceWifiCodes.revokedAt), isNull(workspaceWifiCodes.exhaustedAt)))
    .orderBy(asc(workspaceWifiCodes.firstSeenAt), desc(workspaceWifiCodes.id)).limit(100);
  return rows.map((r) => ({ id: r.id, code: r.code, minutes: r.minutes ?? 0, usedAt: r.firstSeenAt }));
}
