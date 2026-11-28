import { useState } from "react";
import { Platform, Share, Text, View } from "react-native";

import { Badge, Button, Card, Chip, Field, Row, SectionTitle, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { useAccount } from "@/lib/workspace/use-account";

const DURATIONS = [60, 120, 240] as const;

/** Owner's router panel: on/off, network name, the one-time router script, and emergency codes. */
export function WifiAdmin({ onError, onSaved }: { onError: (e: unknown) => void; onSaved: () => void }) {
  const c = useColors();
  const { t, align } = useT();
  const { role } = useAccount();
  const isOwner = role === "owner";
  const utils = trpc.useUtils();
  const status = trpc.workspace.staff.wifi.useQuery(undefined, { refetchInterval: 30_000 });
  const [ssid, setSsid] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<(typeof DURATIONS)[number]>(120);
  const [script, setScript] = useState<string | null>(null);
  const refresh = () => { onSaved(); void utils.workspace.staff.wifi.invalidate(); };
  const enable = trpc.workspace.admin.wifiEnable.useMutation({ onSuccess: refresh, onError });
  const saveSsid = trpc.workspace.admin.wifiSsid.useMutation({ onSuccess: () => { setSsid(null); refresh(); }, onError });
  const rotate = trpc.workspace.admin.wifiRotateKey.useMutation({ onSuccess: (r) => setScript(r.script), onError });
  const create = trpc.workspace.admin.wifiEmergencyCreate.useMutation({ onSuccess: refresh, onError });
  const revoke = trpc.workspace.admin.wifiEmergencyRevoke.useMutation({ onSuccess: refresh, onError });
  const s = status.data;
  if (!s) return null;

  const shareScript = async () => {
    if (!script) return;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) await navigator.clipboard.writeText(script);
    else await Share.share({ message: script, title: "dske-router.rsc" });
  };

  return (
    <Card>
      <SectionTitle title={t("wifiAdminTitle")} icon="wifi-outline" />
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={{ flex: 1, fontSize: 13.5, color: c.foreground, textAlign: align }}>{t("wifiEnableHint")}</Text>
        <Badge label={s.enabled ? t("ownerPushOn") : t("ownerPushOff")} tone={s.enabled ? "success" : "neutral"} />
      </Row>
      <Row style={{ flexWrap: "wrap" }} gap={6}>
        <Badge label={s.router ? `${s.router.id} · RouterOS ${s.router.version}` : t("routerNever")} tone={s.router?.online ? "success" : "warning"} icon="hardware-chip-outline" />
        <Badge label={t("devicesSeen", { n: s.devicesSeen })} tone="info" icon="phone-portrait-outline" />
      </Row>
      {isOwner ? (
        <Button label={s.enabled ? t("turnOff") : t("turnOn")} size="md" variant={s.enabled ? "secondary" : "primary"} icon="power-outline"
          disabled={!s.enabled && !s.routerConfigured} loading={enable.isPending} onPress={() => enable.mutate({ on: !s.enabled })} />
      ) : null}

      <Row style={{ alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}><Field label={t("ssidLabel")} value={ssid ?? s.ssid} onChangeText={setSsid} /></View>
        <Button label={t("save")} size="md" variant="secondary" disabled={ssid == null || ssid.trim() === s.ssid} loading={saveSsid.isPending} onPress={() => ssid && saveSsid.mutate({ ssid })} style={{ marginBottom: 1 }} />
      </Row>

      {isOwner ? (
        <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: c.border }}>
          <Text style={{ fontSize: 12.5, color: c.muted, textAlign: align }}>{t("routerKeyWarning")}</Text>
          <Button label={t("routerKeyButton")} size="md" variant="secondary" icon="key-outline" loading={rotate.isPending} onPress={() => rotate.mutate()} />
          {script ? (
            <View style={{ gap: 8 }}>
              <Text selectable numberOfLines={8} style={{ direction: "ltr", fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }), fontSize: 11, color: c.foreground, backgroundColor: c.surfaceAlt, padding: 10, borderRadius: 12 }}>{script}</Text>
              <Button label={t("shareScript")} size="md" icon="share-outline" onPress={() => void shareScript()} />
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: c.border }}>
        <Text style={{ fontSize: 15, fontWeight: "900", color: c.foreground, textAlign: align }}>{t("emergencyTitle")}</Text>
        <Row style={{ flexWrap: "wrap" }} gap={6}>
          {DURATIONS.map((m) => <Chip key={m} label={t("minutesShort", { n: m })} selected={minutes === m} onPress={() => setMinutes(m)} />)}
        </Row>
        <Button label={t("createCodes", { n: 10, minutes: t("minutesShort", { n: minutes }) })} size="md" icon="add-circle-outline" loading={create.isPending} onPress={() => create.mutate({ count: 10, minutes })} />
        {s.emergency.map((e) => (
          <Row key={e.id} style={{ justifyContent: "space-between", paddingVertical: 4 }}>
            <Text selectable style={{ direction: "ltr", fontSize: 15, letterSpacing: 2, fontWeight: "900", color: e.usedAt ? c.muted : c.foreground }}>{e.code}</Text>
            <Row gap={6}>
              {e.usedAt ? <Badge label={t("usedBadge")} tone="warning" /> : <Badge label={t("minutesShort", { n: e.minutes })} tone="neutral" />}
              <Button label={t("revoke")} size="sm" variant="ghost" loading={revoke.isPending && revoke.variables?.id === e.id} onPress={() => revoke.mutate({ id: e.id })} />
            </Row>
          </Row>
        ))}
      </View>
    </Card>
  );
}
