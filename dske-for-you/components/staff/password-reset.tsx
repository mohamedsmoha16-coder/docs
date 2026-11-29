import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Button, ConfirmSheet, Notice, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";

/** Desk: a single-use recovery code for a customer who forgot their password, after staff check it is really them. */
export function PasswordReset({ checkinId, phone }: { checkinId: string; phone: string | null }) {
  const c = useColors();
  const { t, err, align } = useT();
  const [asking, setAsking] = useState(false);
  const reset = trpc.workspace.staff.recoveryCode.useMutation({ onSettled: () => setAsking(false) });
  const shown = reset.data && reset.variables?.checkinId === checkinId ? reset.data : null;
  const clear = reset.reset;
  // The code leaves the desk screen after two minutes: long enough to read it out, not left for the next person.
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(clear, 120_000);
    return () => clearTimeout(timer);
  }, [shown, clear]);
  return (
    <View style={{ gap: 10 }}>
      {shown ? (
        <View accessibilityLiveRegion="polite" style={{ gap: 6, padding: 14, borderRadius: 16, backgroundColor: c.surface }}>
          <Text style={{ color: c.muted, fontSize: 13, fontWeight: "800", textAlign: align }}>{t("resetPasswordDone", { minutes: shown.minutes })}</Text>
          <Text selectable style={{ color: c.foreground, fontSize: 28, fontWeight: "900", letterSpacing: 3, textAlign: "center", writingDirection: "ltr" }}>{shown.code}</Text>
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19, textAlign: align }}>{t("resetPasswordTell")}</Text>
        </View>
      ) : (
        <Button label={t("resetPassword")} variant="onBrand" size="md" icon="key-outline" onPress={() => setAsking(true)} />
      )}
      {reset.error ? <Notice text={err(reset.error)} tone="error" /> : null}
      <ConfirmSheet
        visible={asking}
        title={t("resetPasswordConfirm")}
        body={t("resetPasswordBody", { phone: phone ?? "—" })}
        confirmLabel={t("resetPassword")}
        cancelLabel={t("back")}
        loading={reset.isPending}
        onConfirm={() => reset.mutate({ checkinId })}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
