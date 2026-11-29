import { randomBytes } from "node:crypto";
import { and, count, isNotNull, isNull } from "drizzle-orm";

import { workspaceWifiCodes } from "../../drizzle/schema";
import { WIFI_OFFLINE_AFTER_SECONDS } from "../../shared/wifi/protocol";
import { sha256 } from "../workspace/checkout";
import { clock, fail, getSetting, putSetting, raiseAlert, requireDb } from "../workspace/core";
import { DEFAULT_SSID, emergencyCodes, WIFI_SETTINGS } from "./codes";
import { routerScript } from "./router-script";

/** What reception and the owner see: is the router talking to us, and the offline emergency codes. */
export async function wifiStatus() {
  const db = await requireDb();
  const [enabled, hash, last, routerId, version, ssid] = await Promise.all(
    [WIFI_SETTINGS.enabled, WIFI_SETTINGS.keyHash, WIFI_SETTINGS.lastSync, WIFI_SETTINGS.routerId, WIFI_SETTINGS.routerVersion, WIFI_SETTINGS.ssid].map((k) => getSetting(db, k)),
  );
  const fresh = last ? clock.now().getTime() - new Date(last).getTime() < WIFI_OFFLINE_AFTER_SECONDS * 1000 : false;
  const [online] = await db.select({ n: count() }).from(workspaceWifiCodes)
    .where(and(isNotNull(workspaceWifiCodes.lastSeenAt), isNull(workspaceWifiCodes.revokedAt)));
  return {
    enabled: enabled === "on",
    routerConfigured: !!hash,
    router: last ? { id: routerId ?? "router", version: version ?? "unknown", lastSync: last, online: fresh } : null,
    ssid: ssid ?? DEFAULT_SSID,
    devicesSeen: Number(online?.n ?? 0),
    emergency: await emergencyCodes(db),
  };
}

export async function setWifiEnabled(actor: { id: number }, on: boolean) {
  const db = await requireDb();
  if (on && !(await getSetting(db, WIFI_SETTINGS.keyHash))) fail("router_not_configured", "PRECONDITION_FAILED");
  await putSetting(db, WIFI_SETTINGS.enabled, on ? "on" : "off", actor.id);
  await raiseAlert(db, "wifi_control_changed", "critical", { on, by: actor.id });
  return { enabled: on };
}

export async function setWifiSsid(actor: { id: number }, ssid: string) {
  const name = ssid.trim();
  if (name.length < 2 || name.length > 32) fail("invalid_ssid");
  const db = await requireDb();
  await putSetting(db, WIFI_SETTINGS.ssid, name, actor.id);
  return { ssid: name };
}

/** New router key (the old one stops working at once). The key is shown once, inside the ready-to-paste script. */
export async function rotateRouterKey(actor: { id: number }, apiUrl: string, trustCaPem?: string) {
  const key = randomBytes(32).toString("base64url");
  const openHosts = [process.env.PUBLIC_APP_URL, process.env.MANUS_OAUTH_PORTAL_URL ?? process.env.VITE_OAUTH_PORTAL_URL, process.env.MANUS_OAUTH_API_URL ?? process.env.OAUTH_SERVER_URL]
    .flatMap((u) => { try { return u ? [new URL(u).hostname] : []; } catch { return []; } });
  const script = routerScript({ apiUrl, routerKey: key, openHosts, trustCaPem });
  const db = await requireDb();
  await putSetting(db, WIFI_SETTINGS.keyHash, sha256(key), actor.id);
  await raiseAlert(db, "router_key_rotated", "critical", { by: actor.id });
  return { key, script };
}

export const wifiEnabledFor = async () => (await getSetting(await requireDb(), WIFI_SETTINGS.enabled)) === "on";

