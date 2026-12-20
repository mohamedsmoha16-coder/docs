import Constants from "expo-constants";
import { Platform } from "react-native";

import { serverAddress } from "@/lib/server-address";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

/** A build made for one fixed server (EXPO_PUBLIC_API_BASE_URL). Test builds leave it empty and ask on first launch. */
export const API_BASE_URL = extra.apiBaseUrl ?? process.env.EXPO_PUBLIC_API_BASE_URL ?? "";

/** Where the API is: the fixed address, else the address typed on this phone, else (web) the page's own server. */
export function getApiBaseUrl(): string {
  if (API_BASE_URL) return API_BASE_URL.replace(/\/$/, "");

  const saved = Platform.OS !== "web" ? serverAddress() : null;
  if (saved) return saved;

  if (Platform.OS === "web" && typeof window !== "undefined" && window.location) {
    const { protocol, hostname, port } = window.location;
    // Development only: Metro serves the page on :8081 and the API runs on :3000.
    const apiHostname = hostname.replace(/^8081-/, "3000-");
    if (apiHostname !== hostname) return `${protocol}//${apiHostname}`;
    if (port === "8081" && /^(localhost|127\.0\.0\.1)$/.test(hostname)) return `${protocol}//${hostname}:3000`;
  }

  // The venue server serves the web app itself: same origin, relative URLs.
  return "";
}

/** SecureStore key of the session token on phones. Never rename it: an update would sign everyone out. */
export const SESSION_TOKEN_KEY = "app_session_token";
