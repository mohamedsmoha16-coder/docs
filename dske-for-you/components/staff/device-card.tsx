import { useEffect, useState } from "react";
import { AppState, Platform, Text } from "react-native";

import { Badge, Button, Card, Notice, Row, Segmented, SectionTitle, useT } from "@/components/dske";
import { alertTarget, alertTexts, backgroundAlerts } from "@/lib/desk-alerts";
import { useColors } from "@/hooks/use-colors";
import { useWorkspace } from "@/lib/workspace/store";

/** What Android allows right now. */
const readSystem = () => ({
  notifications: backgroundAlerts?.notificationsEnabled() ?? true,
  battery: backgroundAlerts?.batteryRestricted() ?? false,
  running: backgroundAlerts?.isRunning() ?? false,
});

/** Read again whenever the staff member comes back from the system settings. */
function useSystemState() {
  const [state, setState] = useState(readSystem);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") setState(readSystem()); });
    return () => sub.remove();
  }, []);
  return [state, () => setState(readSystem())] as const;
}

/** Staff "This device" card: background order alerts (Android), test alert, system settings, keep the screen on. */
export function DeviceCard() {
  const c = useColors();
  const { t, align, lang } = useT();
  const { deskAlerts, setDeskAlerts, keepAwake, setKeepAwake } = useWorkspace();
  const [system, refresh] = useSystemState();
  const [problem, setProblem] = useState<"noServer" | null>(null);
  const native = backgroundAlerts; // null on web, iPhone and in the customer app

  const turnOn = async () => {
    if (!native) return;
    const { granted } = await native.requestNotificationsAsync();
    if (!granted) return refresh();
    if (!(await alertTarget())) return setProblem("noServer");
    setProblem(null);
    setDeskAlerts(true); // the staff tabs (useStaffDevice) start the watch: one start, one place
    for (const ms of [800, 2500]) setTimeout(refresh, ms); // the service reports itself running once Android has started it
  };
  const turnOff = () => {
    native?.stop();
    setDeskAlerts(false);
    refresh();
  };

  return (
    <Card>
      <SectionTitle title={t("thisDevice")} icon="phone-portrait-outline" />
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: "800", color: c.foreground, textAlign: align }}>{t("bgAlerts")}</Text>
        {native ? <Badge label={deskAlerts && system.running ? t("bgAlertsOn") : t("bgAlertsOff")} tone={deskAlerts && system.running ? "success" : "neutral"} /> : null}
      </Row>
      {native ? (
        <>
          <Text style={{ fontSize: 13, lineHeight: 20, color: c.muted, textAlign: align }}>{t("bgAlertsHint")}</Text>
          {!system.notifications ? (
            <>
              <Notice text={t("bgNotificationsOff")} tone="warning" />
              <Button label={t("bgOpenNotifications")} variant="secondary" size="md" icon="notifications-outline" onPress={() => native.openNotificationSettings()} />
            </>
          ) : null}
          {problem === "noServer" ? <Notice text={t("bgNoServer")} tone="warning" /> : null}
          {deskAlerts ? (
            <Button label={t("bgStop")} variant="secondary" size="md" icon="notifications-off-outline" onPress={turnOff} />
          ) : (
            <Button label={t("bgStart")} size="md" icon="notifications-outline" onPress={() => void turnOn()} />
          )}
          <Button label={t("bgTest")} variant="secondary" size="md" icon="musical-note-outline" onPress={() => native.testAlert(alertTexts(lang))} />
          {deskAlerts && system.battery ? (
            <>
              <Notice text={t("bgBattery")} tone="info" />
              <Button label={t("bgOpenBattery")} variant="secondary" size="md" icon="battery-charging-outline" onPress={() => native.openBatterySettings()} />
            </>
          ) : null}
        </>
      ) : (
        <Text style={{ fontSize: 13, lineHeight: 20, color: c.muted, textAlign: align }}>{t("bgUnavailable")}</Text>
      )}
      {Platform.OS !== "web" ? (
        <>
          <Text style={{ fontSize: 15, fontWeight: "800", color: c.foreground, textAlign: align }}>{t("keepAwake")}</Text>
          <Segmented value={keepAwake ? "on" : "off"} onChange={(v) => setKeepAwake(v === "on")} options={[{ value: "on", label: t("keepAwakeOn"), icon: "sunny-outline" }, { value: "off", label: t("keepAwakeOff") }]} />
        </>
      ) : null}
    </Card>
  );
}
