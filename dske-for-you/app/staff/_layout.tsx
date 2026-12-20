import { Ionicons } from "@expo/vector-icons";
import { Redirect, Tabs } from "expo-router";
import { Platform, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useT } from "@/components/dske";
import { HapticTab } from "@/components/haptic-tab";
import { StaffGate } from "@/components/staff/gate";
import { useStaffDevice } from "@/components/staff/staff-device";
import { useColors } from "@/hooks/use-colors";
import { APP_VARIANT, hidesStaff, staffTabsFor } from "@/lib/app-variant";
import { useAccount } from "@/lib/workspace/use-account";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (active: IconName, idle: IconName) => function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
  return <Ionicons name={focused ? active : idle} size={size - 1} color={color} />;
};

export default function StaffLayout() {
  if (hidesStaff) return <Redirect href="/" />; // the installed customer app has no staff screens
  return <StaffTabs />;
}

function StaffTabs() {
  const c = useColors();
  const { t, dir } = useT();
  const { isAdmin, isStaff } = useAccount();
  useStaffDevice(isStaff);
  const insets = useSafeAreaInsets();
  const tabs = staffTabsFor(APP_VARIANT, isAdmin);
  const bottom = Platform.OS === "web" ? 10 : Math.max(insets.bottom, 8);
  return (
    <StaffGate admin={APP_VARIANT === "owner" || APP_VARIANT === "dev"}>
      <Tabs
        initialRouteName={tabs.initial}
        screenOptions={{
          headerShown: false,
          tabBarButton: HapticTab,
          tabBarActiveTintColor: c.copperLight,
          tabBarInactiveTintColor: c.onBrandMuted,
          tabBarStyle: { direction: dir, height: 62 + bottom, paddingTop: 8, paddingBottom: bottom, backgroundColor: c.brand, borderTopColor: c.brandLine, borderTopWidth: 1 },
          tabBarLabelStyle: { fontSize: 11.5, fontWeight: "800" },
        }}
      >
        <Tabs.Screen name="index" options={{ title: t("tabDesk"), tabBarAccessibilityLabel: t("tabDesk"), href: tabs.counter ? undefined : null, tabBarIcon: icon("cash", "cash-outline") }} />
        <Tabs.Screen name="kitchen" options={{ title: t("tabKitchen"), tabBarAccessibilityLabel: t("tabKitchen"), href: tabs.counter ? undefined : null, tabBarIcon: icon("restaurant", "restaurant-outline") }} />
        <Tabs.Screen name="customers" options={{ title: t("tabCustomers"), tabBarAccessibilityLabel: t("tabCustomers"), href: tabs.counter ? undefined : null, tabBarIcon: icon("people", "people-outline") }} />
        <Tabs.Screen name="reports" options={{ title: t("tabReports"), tabBarAccessibilityLabel: t("tabReports"), href: tabs.reports ? undefined : null, tabBarIcon: icon("analytics", "analytics-outline") }} />
        <Tabs.Screen name="admin" options={{ title: t("tabAdmin"), tabBarAccessibilityLabel: t("tabAdmin"), href: tabs.admin ? undefined : null, tabBarIcon: icon("shield-checkmark", "shield-checkmark-outline") }} />
        <Tabs.Screen name="system" options={{ title: t("tabSystem"), tabBarAccessibilityLabel: t("tabSystem"), href: tabs.system ? undefined : null, tabBarIcon: icon("hardware-chip", "hardware-chip-outline") }} />
        {/* Staff apps only: the customer build has its own Account tab. */}
        <Tabs.Screen name="account" options={{ title: t("tabAccount"), tabBarAccessibilityLabel: t("tabAccount"), href: APP_VARIANT === "customer" ? null : undefined, tabBarIcon: icon("person-circle", "person-circle-outline") }} />
      </Tabs>
    </StaffGate>
  );
}
