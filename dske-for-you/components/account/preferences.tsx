import Constants from "expo-constants";
import { Text } from "react-native";

import { Card, Segmented, SectionTitle, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { useThemeContext } from "@/lib/theme-provider";
import { useWorkspace } from "@/lib/workspace/store";

/** Language and light/dark appearance (customer Account and staff Account & device). */
export function Preferences() {
  const { t } = useT();
  const { language, toggleLanguage } = useWorkspace();
  const { colorScheme, setColorScheme } = useThemeContext();
  return (
    <Card>
      <SectionTitle title={t("language")} icon="language-outline" />
      <Segmented value={language} onChange={(v) => v !== language && toggleLanguage()} options={[{ value: "ar", label: "العربية" }, { value: "en", label: "English" }]} />
      <SectionTitle title={t("appearance")} icon="contrast-outline" />
      <Segmented value={colorScheme} onChange={setColorScheme} options={[{ value: "light", label: t("themeLight"), icon: "sunny-outline" }, { value: "dark", label: t("themeDark"), icon: "moon-outline" }]} />
    </Card>
  );
}

/** Which build is on this phone (the owner installs many test builds). */
export function AppVersion() {
  const c = useColors();
  const { t } = useT();
  const build = Constants.expoConfig?.android?.versionCode;
  const version = Constants.expoConfig?.version ?? "1.0.0";
  return (
    <Text selectable style={{ fontSize: 12, color: c.muted, textAlign: "center" }}>
      {build && build > 1 ? t("appVersion", { version, build }) : t("appVersionOnly", { version })}
    </Text>
  );
}
