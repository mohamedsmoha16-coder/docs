import { useState } from "react";
import { Platform } from "react-native";

import { Button, Card, Field, Notice, SectionTitle, useT } from "@/components/dske";
import * as Auth from "@/lib/_core/auth";
import { backgroundAlerts } from "@/lib/desk-alerts";
import { trpc } from "@/lib/trpc";

/** Venue accounts: change the password. The server signs out every other device and gives this one a new session. */
export function ChangePassword() {
  const { t, err } = useT();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [note, setNote] = useState<{ ok: true } | { error: unknown } | null>(null); // translated at render
  const change = trpc.auth.changePassword.useMutation({
    onSuccess: async (r) => {
      if (Platform.OS !== "web") await Auth.setSessionToken(r.sessionToken); // the web gets the new cookie
      backgroundAlerts?.updateToken(r.sessionToken); // the running alerts keep going with the new session
      setCurrent("");
      setNext("");
      setOpen(false);
      setNote({ ok: true });
    },
    onError: (e) => setNote({ error: e }),
  });
  const save = () => { if (current && next && !change.isPending) { setNote(null); change.mutate({ current, next }); } };
  return (
    <Card>
      <SectionTitle title={t("changePassword")} icon="key-outline" />
      {note ? ("ok" in note ? <Notice text={t("passwordChanged")} tone="success" /> : <Notice text={err(note.error)} tone="error" />) : null}
      {open ? (
        <>
          <Field label={t("currentPassword")} value={current} onChangeText={setCurrent} secure ltr autoComplete="password" />
          <Field label={t("newPassword")} value={next} onChangeText={setNext} secure ltr autoComplete="new-password" hint={t("accountPasswordHint")} onSubmit={save} />
          <Button label={t("save")} icon="checkmark" size="md" disabled={!current || !next} loading={change.isPending} onPress={save} />
        </>
      ) : (
        <Button label={t("changePassword")} variant="secondary" size="md" icon="key-outline" onPress={() => { setNote(null); setOpen(true); }} />
      )}
    </Card>
  );
}
