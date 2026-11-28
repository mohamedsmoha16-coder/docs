import { Ionicons } from "@expo/vector-icons";
import { Redirect, Tabs } from "expo-router";
import { Platform, View, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LiveBanner, useT } from "@/components/dske";
import { APP_VARIANT, VARIANT_HOME } from "@/lib/app-variant";
import { useCustomerAlerts } from "@/lib/workspace/use-live-alerts";
import { HapticTab } from "@/components/haptic-tab";
import { useColors } from "@/hooks/use-colors";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (active: IconName, idle: IconName) => function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
  return <Ionicons name={focused ? active : idle} size={size - 1} color={color} />;
};

/** The staff apps (Desk, Owner) never show the customer tabs. */
export default function TabLayout() {
  if (APP_VARIANT !== "customer") return <Redirect href={VARIANT_HOME[APP_VARIANT]} />;
  return <CustomerTabs />;
}

function CustomerTabs() {
  const c = useColors();
  const { t, dir } = useT();
  const insets = useSafeAreaInsets();
  const bottom = Platform.OS === "web" ? 10 : Math.max(insets.bottom, 8);
  const { flash, clear } = useCustomerAlerts();

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarActiveTintColor: c.primaryText,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { direction: dir, height: 62 + bottom, paddingTop: 8, paddingBottom: bottom, backgroundColor: c.surface, borderTopColor: c.border, borderTopWidth: 1 },
        tabBarLabelStyle: { fontSize: 11.5, fontWeight: "800" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("tabHome"), tabBarAccessibilityLabel: t("tabHome"), tabBarIcon: icon("home", "home-outline") }} />
      <Tabs.Screen name="menu" options={{ title: t("tabMenu"), tabBarAccessibilityLabel: t("tabMenu"), tabBarIcon: icon("cafe", "cafe-outline") }} />
      <Tabs.Screen name="pay" options={{ title: t("tabPay"), tabBarAccessibilityLabel: t("tabPay"), tabBarIcon: icon("wallet", "wallet-outline") }} />
      <Tabs.Screen name="bookings" options={{ title: t("tabBook"), tabBarAccessibilityLabel: t("tabBook"), tabBarIcon: icon("calendar", "calendar-outline") }} />
      <Tabs.Screen name="profile" options={{ title: t("tabAccount"), tabBarAccessibilityLabel: t("tabAccount"), tabBarIcon: icon("person-circle", "person-circle-outline") }} />
    </Tabs>
    {flash ? <LiveBanner text={flash.text} tone={flash.tone} onDismiss={clear} /> : null}
    </View>
  );
}
