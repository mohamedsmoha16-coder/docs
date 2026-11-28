import { useState } from "react";
import { Text } from "react-native";

import { BrandMark, Button, Card, Field, Header, Notice, Screen, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { testAndSaveServerAddress } from "@/lib/server-address";

/** First launch of a test build: where is the Dske server? Tested (/api/health) before it is saved on the phone. */
export function ServerSetup() {
  const c = useColors();
  const { t, align } = useT();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setError(null);
    const result = await testAndSaveServerAddress(value);
    setBusy(false);
    if (!result.ok) setError(result.error === "invalid" ? t("serverInvalid") : t("serverUnreachable"));
  };
  return (
    <Screen>
      <Header title={t("serverTitle")} />
      <Card>
        <BrandMark size={56} />
        <Text style={{ fontSize: 14.5, lineHeight: 22, color: c.foreground, textAlign: align }}>{t("serverHint")}</Text>
        <Field label={t("serverTitle")} value={value} onChangeText={setValue} placeholder="192.168.1.20:3000" keyboardType="url" ltr onSubmit={() => { if (value.trim() && !busy) void connect(); }} />
        {error ? <Notice text={error} tone="error" /> : null}
        <Button label={t("serverConnect")} icon="link-outline" disabled={!value.trim()} loading={busy} onPress={() => void connect()} />
      </Card>
    </Screen>
  );
}
