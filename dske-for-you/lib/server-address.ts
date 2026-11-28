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

/** Checks the address answers /api/health before saving it. Returns the saved address or an error code. */
export async function testAndSaveServerAddress(input: string): Promise<{ ok: true; address: string } | { ok: false; error: "invalid" | "unreachable" }> {
  const address = normalizeServerAddress(input);
  if (!address) return { ok: false, error: "invalid" };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const response = await fetch(`${address}/api/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return { ok: false, error: "unreachable" };
  } catch {
    return { ok: false, error: "unreachable" };
  }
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
