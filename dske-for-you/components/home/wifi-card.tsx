import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Platform, Text, View } from "react-native";

import { Button, Card, Row, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";

/** The seated customer's internet code: big, readable, copyable on web and long-press selectable on phones. */
export function WifiCard({ wifi }: { wifi: { code: string; ssid: string } }) {
  const c = useColors();
  const { t, align } = useT();
  const [copied, setCopied] = useState(false);
  const canCopy = Platform.OS === "web" && typeof navigator !== "undefined" && !!navigator.clipboard;
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Row gap={10}>
          <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: c.primarySoft }}>
            <Ionicons name="wifi" size={21} color={c.primaryText} />
          </View>
          <View style={{ gap: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: "900", color: c.foreground, textAlign: align }}>{t("wifiTitle")}</Text>
            <Text style={{ fontSize: 13, color: c.muted, textAlign: align }}>{`${t("wifiNetwork")}: ${wifi.ssid}`}</Text>
          </View>
        </Row>
        {canCopy ? <Button label={copied ? t("copied") : t("copy")} icon="copy-outline" size="sm" variant="ghost" onPress={() => { void navigator.clipboard.writeText(wifi.code); setCopied(true); }} /> : null}
      </Row>
      <View style={{ paddingVertical: 14, borderRadius: 16, alignItems: "center", backgroundColor: c.surfaceAlt, gap: 2 }}>
        <Text style={{ fontSize: 12, fontWeight: "800", color: c.muted }}>{t("wifiCode")}</Text>
        <Text selectable accessibilityLabel={`${t("wifiCode")} ${wifi.code.split("").join(" ")}`}
          style={{ direction: "ltr", fontSize: 30, letterSpacing: 5, fontWeight: "900", color: c.foreground, fontVariant: ["tabular-nums"] }}>{wifi.code}</Text>
      </View>
      <Text style={{ fontSize: 13, lineHeight: 20, color: c.muted, textAlign: align }}>{t("wifiSteps", { ssid: wifi.ssid })}</Text>
    </Card>
  );
}
