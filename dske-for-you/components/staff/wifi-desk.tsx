import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Badge, Card, Row, SectionTitle, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";

const CACHE_KEY = "dske-wifi-emergency-v1";
type Emergency = { id: number; code: string; minutes: number; usedAt: Date | string | null };

/**
 * Reception's internet panel: router health plus the emergency codes. The codes are saved on the device every time
 * they load, so the desk still has them exactly when it matters: when the router (or the whole API) is unreachable.
 */
export function WifiDesk() {
  const c = useColors();
  const { t, lang, align } = useT();
  const status = trpc.workspace.staff.wifi.useQuery(undefined, { refetchInterval: 30_000, retry: 1 });
  const [saved, setSaved] = useState<Emergency[] | null>(null);
  const live = status.data?.emergency;

  useEffect(() => {
    if (live) void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(live)).catch(() => undefined);
    else if (status.isError) void AsyncStorage.getItem(CACHE_KEY).then((raw) => setSaved(raw ? (JSON.parse(raw) as Emergency[]) : [])).catch(() => setSaved([]));
  }, [live, status.isError]);

  const data = status.data;
  if (data && !data.enabled && !data.emergency.length) return null; // internet control not in use yet
  const codes: Emergency[] = live ?? saved ?? [];
  const time = (iso: string) => new Date(iso).toLocaleTimeString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" });
  const router = data?.router;
  const routerLine = !data ? null : !data.enabled ? t("wifiControlOff") : !router ? t("routerNever") : router.online ? t("routerOnline", { time: time(router.lastSync) }) : t("routerOffline", { time: time(router.lastSync) });

  return (
    <Card>
      <SectionTitle title={t("wifiTitle")} icon="wifi-outline" />
      {routerLine ? (
        <Row gap={8} style={{ alignItems: "flex-start" }}>
          <Badge label={t("routerTitle")} tone={router?.online && data?.enabled ? "success" : data?.enabled ? "error" : "neutral"} icon={router?.online ? "checkmark-circle" : "alert-circle"} />
          <Text style={{ flex: 1, fontSize: 13.5, color: c.foreground, textAlign: align }}>{routerLine}</Text>
        </Row>
      ) : null}
      <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: c.border }}>
        <Row style={{ justifyContent: "space-between" }}>
          <Text style={{ fontSize: 15, fontWeight: "900", color: c.foreground, textAlign: align }}>{t("emergencyTitle")}</Text>
          {!live && saved ? <Badge label={t("savedCopy")} tone="warning" icon="cloud-offline-outline" /> : null}
        </Row>
        <Text style={{ fontSize: 12.5, color: c.muted, textAlign: align }}>{t("emergencyHint")}</Text>
        {codes.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {codes.map((e) => (
              <View key={e.id} style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: e.usedAt ? c.surfaceAlt : c.primarySoft, gap: 2, minWidth: 130 }}>
                <Text selectable style={{ direction: "ltr", fontSize: 16, letterSpacing: 2, fontWeight: "900", color: e.usedAt ? c.muted : c.foreground, textDecorationLine: e.usedAt ? "line-through" : "none" }}>{e.code}</Text>
                <Text style={{ fontSize: 11.5, fontWeight: "700", color: c.muted }}>{e.usedAt ? t("usedBadge") : t("minutesShort", { n: e.minutes })}</Text>
              </View>
            ))}
          </View>
        ) : <Text style={{ fontSize: 13, color: c.muted, textAlign: align }}>{t("noEmergency")}</Text>}
      </View>
    </Card>
  );
}
