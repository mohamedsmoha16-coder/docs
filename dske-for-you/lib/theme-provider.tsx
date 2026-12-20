import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Appearance, Platform, View, useColorScheme as useSystemColorScheme } from "react-native";

import type { ColorScheme } from "@/constants/theme";

const STORAGE_KEY = "dske-theme";

type ThemeContextValue = {
  colorScheme: ColorScheme;
  setColorScheme: (scheme: ColorScheme) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Light or dark: the phone's setting until the person picks one in Account; the pick is kept on this device.
 * Web pages pre-rendered at build time start light and switch after loading, so the first render always matches.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system: ColorScheme = useSystemColorScheme() === "dark" ? "dark" : "light";
  const [chosen, setChosen] = useState<ColorScheme | null>(null);
  const [mounted, setMounted] = useState(Platform.OS !== "web");

  useEffect(() => {
    setMounted(true);
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => { if (saved === "light" || saved === "dark") setChosen(saved); })
      .catch(() => undefined); // unreadable storage: follow the phone
  }, []);

  const colorScheme: ColorScheme = mounted ? (chosen ?? system) : "light";

  useEffect(() => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.documentElement.style.colorScheme = colorScheme; // the browser's own controls and scrollbars follow
    } else if (chosen) {
      Appearance.setColorScheme?.(chosen); // the keyboard and system dialogs follow the pick
    }
  }, [colorScheme, chosen]);

  const setColorScheme = useCallback((scheme: ColorScheme) => {
    setChosen(scheme);
    AsyncStorage.setItem(STORAGE_KEY, scheme).catch(() => undefined);
  }, []);

  const value = useMemo(() => ({ colorScheme, setColorScheme }), [colorScheme, setColorScheme]);
  return (
    <ThemeContext.Provider value={value}>
      <View style={{ flex: 1 }}>{children}</View>
    </ThemeContext.Provider>
  );
}

export function useThemeContext(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useThemeContext must be used within ThemeProvider");
  return ctx;
}
