import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { useCallback } from "react";

import * as Auth from "@/lib/_core/auth";
import { backgroundAlerts } from "@/lib/desk-alerts";
import { trpc } from "@/lib/trpc";

export type Role = "user" | "reception" | "admin" | "owner";
export const isStaffRole = (role?: string | null) => role === "reception" || role === "admin" || role === "owner";
export const isAdminRole = (role?: string | null) => role === "admin" || role === "owner";

/** Signed-in user from the API (the server is the source of truth for the role). */
export function useAccount() {
  const me = trpc.auth.me.useQuery(undefined, { staleTime: 30_000, retry: false });
  const utils = trpc.useUtils();
  const logout = trpc.auth.logout.useMutation();
  const user = me.data ?? null;

  /** Venue account screen (mobile + password). */
  const signIn = useCallback(async () => {
    router.push("/sign-in");
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logout.mutateAsync(); // the web: the server clears its session cookie
    } finally {
      backgroundAlerts?.stop(); // no alerts for an account that signed out
      await forgetStaffDevice();
      await Auth.removeSessionToken();
      await utils.invalidate();
    }
  }, [logout, utils]);

  return {
    user,
    role: (user?.role ?? null) as Role | null,
    loading: me.isLoading,
    /** The API could not be reached (not a rejected login): auth.me answers null for guests, so an error here is the network. */
    offline: me.isError && /fetch|network|Failed to|ECONN|timeout|aborted/i.test(me.error?.message ?? ""),
    isStaff: isStaffRole(user?.role),
    isAdmin: isAdminRole(user?.role),
    signIn,
    signOut,
  };
}

/** The customer dashboard (session, dues, invoices, orders). Polls so staff actions show up without a reload. */
export function useDashboard(enabled: boolean, intervalMs = 15_000) {
  return trpc.workspace.me.useQuery(undefined, { enabled, refetchInterval: enabled ? intervalMs : false, retry: 1 });
}

export function useCatalog() {
  return trpc.workspace.catalog.useQuery(undefined, { staleTime: 60_000, refetchInterval: 60_000 });
}

// ---------- Staff device memory: lets a verified staff device keep its screens during a network outage ----------
const STAFF_DEVICE_KEY = "dske-staff-device-v1";
const STAFF_DEVICE_DAYS = 7;
export async function rememberStaffDevice(role: Role) {
  await AsyncStorage.setItem(STAFF_DEVICE_KEY, JSON.stringify({ role, at: Date.now() })).catch(() => undefined);
}
export async function forgetStaffDevice() {
  await AsyncStorage.removeItem(STAFF_DEVICE_KEY).catch(() => undefined);
}
/** The staff role this device last verified with the API, if it is recent enough. */
export async function rememberedStaffRole(): Promise<Role | null> {
  try {
    const raw = await AsyncStorage.getItem(STAFF_DEVICE_KEY);
    const saved = raw ? (JSON.parse(raw) as { role: Role; at: number }) : null;
    return saved && Date.now() - saved.at < STAFF_DEVICE_DAYS * 86400_000 && isStaffRole(saved.role) ? saved.role : null;
  } catch {
    return null;
  }
}

