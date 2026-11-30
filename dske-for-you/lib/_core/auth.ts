import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { SESSION_TOKEN_KEY } from "@/constants/api";

// Phones keep the session token in the system keystore and send it as a Bearer header.
// The web app uses the server's httpOnly session cookie instead, so these do nothing there.

export async function getSessionToken(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    return await SecureStore.getItemAsync(SESSION_TOKEN_KEY);
  } catch (error) {
    console.warn(`[auth] reading the session failed: ${(error as Error).message}`);
    return null;
  }
}

export async function setSessionToken(token: string): Promise<void> {
  if (Platform.OS === "web") return;
  await SecureStore.setItemAsync(SESSION_TOKEN_KEY, token);
}

export async function removeSessionToken(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await SecureStore.deleteItemAsync(SESSION_TOKEN_KEY);
  } catch (error) {
    console.warn(`[auth] removing the session failed: ${(error as Error).message}`);
  }
}

/** Builds before 2026-11-30 also cached the signed-in user (name, role) under this key; nothing reads it now. */
const LEGACY_USER_INFO_KEY = "manus-runtime-user-info";

/** Removes that cached user once per app start (cheap when it is already gone), so no copy outlives a sign-out. */
export async function forgetLegacyUserInfo(): Promise<void> {
  try {
    if (Platform.OS === "web") window.localStorage.removeItem(LEGACY_USER_INFO_KEY);
    else await SecureStore.deleteItemAsync(LEGACY_USER_INFO_KEY);
  } catch {
    // Storage unavailable (private browsing): there is nothing to remove.
  }
}
