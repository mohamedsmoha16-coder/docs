import "@/global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import { API_BASE_URL } from "@/constants/oauth";
import { loadServerAddress, onServerAddressChange, serverAddress } from "@/lib/server-address";

// Our styles use absolute sides ("right" means right), exactly as on the web, and RTL screens set direction themselves.
// React Native on Android/iOS would otherwise swap left/right inside RTL containers, so Arabic text drifted left
// (seen on the Android 15 emulator, 2026-11-28). Must run before the first layout.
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

  const [server, setServer] = useState<"loading" | "needed" | "ready">(ASKS_FOR_SERVER ? "loading" : "ready");
  useEffect(() => {
    if (!ASKS_FOR_SERVER) return;
    void loadServerAddress().then((address) => setServer(address ? "ready" : "needed"));
    return onServerAddressChange(() => setServer(serverAddress() ? "ready" : "needed"));
  }, []);

  // Create clients once and reuse them
  const [queryClient] = useState(
    () =>
      new QueryClient({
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
  // A new client per server address (and an empty cache) so nothing from one server leaks into another.
  const address = server === "ready" ? serverAddress() ?? "" : "";
  const trpcClient = useMemo(() => { queryClient.clear(); return createTRPCClient(); }, [queryClient, address]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const content = server === "loading" ? null : server === "needed" ? <ServerSetup /> : (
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
