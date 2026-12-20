import AsyncStorage from "@react-native-async-storage/async-storage";

import { normalizeServerAddress } from "../shared/server-address";

const KEY = "dske-server-address-v1";
let current: string | null = null;
const listeners = new Set<() => void>();

/** The address saved on this phone (test builds), loaded once at start. Null on web and in builds with a fixed address. */
export const serverAddress = () => current;

export async function loadServerAddress() {
  try { current = normalizeServerAddress(await AsyncStorage.getItem(KEY)); } catch { current = null; }
  return current;
}

export const HEALTH_TIMEOUTS_MS = [8000, 15000];

/** One /api/health try: "ok", "timeout" (no answer in time), or "unreachable" (refused, wrong address, not our server). */
async function health(address: string, ms: number): Promise<"ok" | "timeout" | "unreachable"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(`${address}/api/health`, { signal: controller.signal });
    return response.ok ? "ok" : "unreachable";
  } catch {
    return controller.signal.aborted ? "timeout" : "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks the address answers /api/health before saving it. Returns the saved address or an error code.
 * A phone that just woke up, or busy venue Wi-Fi, can make the first request slow: a timeout gets one longer try,
 * while a refused or wrong address still fails at once. (Seen on the Android lab: a cold device passed on the retry.)
 */
export async function testAndSaveServerAddress(input: string): Promise<{ ok: true; address: string } | { ok: false; error: "invalid" | "unreachable" }> {
  const address = normalizeServerAddress(input);
  if (!address) return { ok: false, error: "invalid" };
  let result: Awaited<ReturnType<typeof health>> = "timeout";
  for (const ms of HEALTH_TIMEOUTS_MS) {
    result = await health(address, ms);
    if (result !== "timeout") break;
  }
  if (result !== "ok") return { ok: false, error: "unreachable" };
  await AsyncStorage.setItem(KEY, address);
  current = address;
  listeners.forEach((fn) => fn());
  return { ok: true, address };
}

export async function forgetServerAddress() {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
  current = null;
  listeners.forEach((fn) => fn());
}

export function onServerAddressChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
