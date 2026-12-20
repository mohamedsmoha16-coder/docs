import { router } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";

import { Button, Header, Loading, Notice, Screen, useT } from "@/components/dske";
import { APP_VARIANT } from "@/lib/app-variant";
import { isAdminRole, rememberedStaffRole, rememberStaffDevice, useAccount } from "@/lib/workspace/use-account";

/**
 * Renders children only for staff (or admins when `admin`). The API enforces the same rule on every call.
 * Outage rule: when the API cannot be reached, a device that verified a staff account in the last 7 days keeps the
 * staff screens (read-only in effect: every action still needs the API). A rejected login never gets this.
 */
export function StaffGate({ admin = false, children }: { admin?: boolean; children: ReactNode }) {
  const { t } = useT();
  const account = useAccount();
  const [remembered, setRemembered] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (account.isStaff && account.role) void rememberStaffDevice(account.role);
    else if (account.offline) void rememberedStaffRole().then(setRemembered);
  }, [account.isStaff, account.role, account.offline]);

  if (account.loading || (account.offline && remembered === undefined)) return <Screen><Loading text={t("loading")} /></Screen>;
  const allowed = admin ? account.isAdmin : account.isStaff;
  const offlineAllowed = account.offline && !!remembered && (!admin || isAdminRole(remembered));
  if (allowed || offlineAllowed) return <>{children}</>;
  return (
    <Screen>
      <Header title={t("opsTitle")} />
      <Notice text={admin ? t("adminOnly") : t("staffOnly")} tone="warning" />
      {!account.user && !account.offline ? <Button label={t("signIn")} icon="log-in-outline" onPress={() => void account.signIn()} /> : null}
      {APP_VARIANT === "customer" ? <Button label={t("backToApp")} variant="secondary" icon="arrow-undo-outline" onPress={() => router.replace("/(tabs)")} /> : null}
      {APP_VARIANT !== "customer" && account.user ? <Button label={t("signOut")} variant="secondary" icon="log-out-outline" onPress={() => void account.signOut()} /> : null}
    </Screen>
  );
}
