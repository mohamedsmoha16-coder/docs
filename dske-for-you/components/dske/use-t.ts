import { useCallback } from "react";
import { Platform } from "react-native";

import { errorText, t as translate, type CopyKey } from "@/lib/workspace/i18n";
import { EGP } from "@/lib/workspace/data";
import { useWorkspace } from "@/lib/workspace/store";

/** Language-bound helpers: t(), money(), err(), and direction-aware alignment. */
export function useT() {
  const { language, isRTL } = useWorkspace();
  const t = useCallback((key: CopyKey, vars?: Record<string, string | number>) => translate(key, language, vars), [language]);
  const money = useCallback((amount: number) => EGP(amount, language), [language]);
  const err = useCallback((error: unknown) => errorText(error, language), [language]);
  return {
    t,
    money,
    err,
    lang: language,
    isRTL,
    // Line-start alignment. React Native (Android/iOS) treats textAlign left/right as start/end inside RTL layouts
    // and flips them, so "left" is the line start in both languages there; the web uses absolute sides.
    // Verified on the Android 10 emulator (2026-11-28): "right" rendered Arabic on the left.
    align: (Platform.OS !== "web" ? "left" : isRTL ? "right" : "left") as "right" | "left",
    dir: (isRTL ? "rtl" : "ltr") as "rtl" | "ltr",
    /** Chevron that points "forward" in the current reading direction. */
    forward: (isRTL ? "chevron-back" : "chevron-forward") as "chevron-back" | "chevron-forward",
  };
}
