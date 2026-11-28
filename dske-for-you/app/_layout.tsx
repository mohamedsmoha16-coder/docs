import "@/global.css";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import { I18nManager, Platform } from "react-native";
import "@/lib/_core/nativewind-pressable";
import { ThemeProvider } from "@/lib/theme-provider";
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import type { EdgeInsets, Metrics, Rect } from "react-native-safe-area-context";

import { trpc, createTRPCClient } from "@/lib/trpc";
import { initManusRuntime, subscribeSafeAreaInsets } from "@/lib/_core/manus-runtime";
import { WorkspaceProvider } from "@/lib/workspace/store";
import { OfflineBar } from "@/components/dske/offline-bar";
import { ServerSetup } from "@/components/server-setup";
import { API_BASE_URL, getApiBaseUrl } from "@/constants/oauth";
import { loadServerAddress, onServerAddressChange, serverAddress } from "@/lib/server-address";

// Margins, paddings and positions keep absolute sides ("right" means right), exactly as on the web; RTL screens set
// direction themselves. (Text alignment is handled separately in useT().align: React Native flips it in RTL layouts
// regardless of this setting, as the Android 10 emulator showed.)
if (Platform.OS !== "web") I18nManager.swapLeftAndRightInRTL(false);

/** Test builds have no fixed server address: the phone asks for it once (see components/server-setup.tsx). */
const ASKS_FOR_SERVER = Platform.OS !== "web" && !API_BASE_URL;

// Any render crash below the root shows the branded bilingual recovery screen instead of a blank app.
export { CrashScreen as ErrorBoundary } from "@/components/dske/crash-screen";

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function RootLayout() {
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;

  const [insets, setInsets] = useState<EdgeInsets>(initialInsets);
  const [frame, setFrame] = useState<Rect>(initialFrame);

  // Initialize Manus runtime for cookie injection from parent container
  useEffect(() => {
    initManusRuntime();
  }, []);

  const handleSafeAreaUpdate = useCallback((metrics: Metrics) => {
    setInsets(metrics.insets);
    setFrame(metrics.frame);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const unsubscribe = subscribeSafeAreaInsets(handleSafeAreaUpdate);
    return () => unsubscribe();
  }, [handleSafeAreaUpdate]);

  // Create clients once and reuse them
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // Field diagnostics: a failed call is logged (procedure + message only, never data) so `adb logcat` shows why
        // a screen says "something went wrong" on a phone where no debugger is attached.
        queryCache: new QueryCache({ onError: (e, q) => console.warn(`[api] ${JSON.stringify(q.queryKey[0])} failed: ${e.message}`) }),
        mutationCache: new MutationCache({ onError: (e, _v, _c, m) => console.warn(`[api] ${JSON.stringify(m.options.mutationKey?.[0] ?? "mutation")} failed: ${e.message}`) }),
        defaultOptions: {
          queries: {
            // Disable automatic refetching on window focus for mobile
            refetchOnWindowFocus: false,
            // Retry failed requests once
            retry: 1,
          },
        },
      }),
  );

  // Test builds: which server this phone talks to. The address is state (never a module read during render) and the
  // cache is emptied in the change handler, not in render: the React Compiler memoizes by what a callback uses, and the
  // old `useMemo(() => { queryClient.clear(); return createTRPCClient(); }, [address])` compiled to "one client, made
  // before any address existed" + "clear the cache on every render" (Android 10 emulator, 2026-11-28).
  const [server, setServer] = useState<{ state: "loading" | "needed" | "ready"; address: string }>({ state: ASKS_FOR_SERVER ? "loading" : "ready", address: "" });
  useEffect(() => {
    if (!ASKS_FOR_SERVER) return;
    const apply = (address: string | null) => setServer({ state: address ? "ready" : "needed", address: address ?? "" });
    void loadServerAddress().then(apply);
    return onServerAddressChange(() => { queryClient.clear(); apply(serverAddress()); });
  }, [queryClient]);
  // One client per server address, so nothing from one server leaks into another.
  const trpcClient = useMemo(() => createTRPCClient(server.address || getApiBaseUrl()), [server.address]);

  // Ensure minimum 8px padding for top and bottom on mobile
  const providerInitialMetrics = useMemo(() => {
    const metrics = initialWindowMetrics ?? { insets: initialInsets, frame: initialFrame };
    return {
      ...metrics,
      insets: {
        ...metrics.insets,
        top: Math.max(metrics.insets.top, 16),
        bottom: Math.max(metrics.insets.bottom, 12),
      },
    };
  }, [initialInsets, initialFrame]);

  const content = server.state === "loading" ? null : server.state === "needed" ? <ServerSetup /> : (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          {/* Default to hiding native headers so raw route segments don't appear (e.g. "(tabs)", "products/[id]"). */}
          {/* If a screen needs the native header, explicitly enable it and set a human title via Stack.Screen options. */}
          {/* in order for ios apps tab switching to work properly, use presentation: "fullScreenModal" for login page, whenever you decide to use presentation: "modal*/}
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="staff" />
            <Stack.Screen name="reception" />
            <Stack.Screen name="oauth/callback" />
          </Stack>
          <StatusBar style="auto" />
          <OfflineBar />
        </QueryClientProvider>
      </trpc.Provider>
    </GestureHandlerRootView>
  );

  const shouldOverrideSafeArea = Platform.OS === "web";

  if (shouldOverrideSafeArea) {
    return (
      <ThemeProvider>
        <WorkspaceProvider>
          <SafeAreaProvider initialMetrics={providerInitialMetrics}>
            <SafeAreaFrameContext.Provider value={frame}>
              <SafeAreaInsetsContext.Provider value={insets}>
                {content}
              </SafeAreaInsetsContext.Provider>
            </SafeAreaFrameContext.Provider>
          </SafeAreaProvider>
        </WorkspaceProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <WorkspaceProvider>
        <SafeAreaProvider initialMetrics={providerInitialMetrics}>{content}</SafeAreaProvider>
      </WorkspaceProvider>
    </ThemeProvider>
  );
}
