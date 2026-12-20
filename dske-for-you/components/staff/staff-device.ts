import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { backgroundAlerts, startBackgroundAlerts } from "@/lib/desk-alerts";
import { useWorkspace } from "@/lib/workspace/store";

const KEEP_AWAKE_TAG = "dske-staff";

/**
 * Mounted by the staff tabs: keeps the screen on when asked, and keeps the background alerts running while they are
 * switched on (started again when the app comes back if Android or a lost session stopped them).
 */
export function useStaffDevice(isStaff: boolean) {
  const { deskAlerts, keepAwake, language } = useWorkspace();

  useEffect(() => {
    if (!keepAwake || Platform.OS === "web") return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    return () => void deactivateKeepAwake(KEEP_AWAKE_TAG);
  }, [keepAwake]);

  useEffect(() => {
    const native = backgroundAlerts;
    if (!native || !deskAlerts || !isStaff) return;
    void startBackgroundAlerts(language); // the language is part of what the alerts say
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && !native.isRunning()) void startBackgroundAlerts(language);
    });
    return () => sub.remove();
  }, [deskAlerts, isStaff, language]);
}
