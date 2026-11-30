import { Text, View } from "react-native";

import { Badge, Button, Header, HeroCard, Row, Screen, useT } from "@/components/dske";
import { ChangePassword } from "@/components/account/change-password";
import { AppVersion, Preferences } from "@/components/account/preferences";
import { DeviceCard } from "@/components/staff/device-card";
import { useColors } from "@/hooks/use-colors";
import { forgetServerAddress, serverAddress } from "@/lib/server-address";
import { useAccount } from "@/lib/workspace/use-account";

const ROLE_KEY = { user: "roleUser", reception: "roleReception", admin: "roleAdmin", owner: "roleOwner" } as const;

/** Staff apps (Desk, Owner): who is signed in, this device's alerts, password, language, server, sign out. */
export default function StaffAccountScreen() {
  const c = useColors();
  const { t, align } = useT();
  const account = useAccount();
  const user = account.user;
  const server = serverAddress();
  return (
    <Screen>
      <Header title={t("tabAccount")} caption={t("opsTitle")} />
      {user ? (
        <HeroCard>
          <Row gap={14}>
            <View style={{ width: 54, height: 54, borderRadius: 19, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 24, fontWeight: "900", color: c.onPrimary }}>{(user.name ?? "?").trim().charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ color: c.onBrand, fontSize: 20, fontWeight: "900", textAlign: align }}>{user.name ?? "—"}</Text>
              <Badge label={t(ROLE_KEY[account.role ?? "user"])} tone="info" icon="shield-checkmark-outline" />
            </View>
          </Row>
        </HeroCard>
      ) : null}
      <DeviceCard />
      {user?.loginMethod === "phone" ? <ChangePassword /> : null}
      <Preferences />
      {server ? <Button label={`${t("serverChange")} · ${server}`} variant="secondary" size="md" icon="server-outline" onPress={() => void forgetServerAddress()} /> : null}
      <Button label={t("signOut")} variant="danger" icon="log-out-outline" onPress={() => void account.signOut()} />
      <AppVersion />
    </Screen>
  );
}
