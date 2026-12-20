import { useState } from "react";
import { Text, View } from "react-native";

import { Badge, Button, Card, ConfirmSheet, Header, Loading, Notice, Screen, SectionTitle, useT } from "@/components/dske";
import { StaffGate } from "@/components/staff/gate";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Dske Dev: the venue server itself — is it healthy, is the database up to date, is the data backed up. Owner only. */
function SystemConsole() {
  const c = useColors();
  const { t, err, align, lang } = useT();
  const status = trpc.workspace.admin.systemStatus.useQuery(undefined, { refetchInterval: 30_000 });
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; output: string } | null>(null);
  const backup = trpc.workspace.admin.runBackup.useMutation({
    onSuccess: (r) => { setResult(r); setConfirm(false); void status.refetch(); },
    onError: (e) => { setResult({ ok: false, output: err(e) }); setConfirm(false); },
  });
  const when = (iso: string) => new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });
  const line = (text: string, tone: "muted" | "normal" = "normal") => (
    <Text selectable style={{ fontSize: 14, lineHeight: 21, color: tone === "muted" ? c.muted : c.foreground, textAlign: align }}>{text}</Text>
  );
  const s = status.data;

  return (
    <Screen onRefresh={() => void status.refetch()} refreshing={status.isRefetching}>
      <Header title={t("tabSystem")} caption={t("systemCaption")} />
      {status.error ? <Notice text={err(status.error)} tone="error" action={t("retry")} onAction={() => void status.refetch()} /> : null}
      {!s ? (status.error ? null : <Loading text={t("loading")} />) : (
        <>
          <Card>
            <SectionTitle title={t("sysServer")} icon="server-outline" />
            {line(`${s.server.host} · Node ${s.server.node} · ${s.server.platform}`)}
            {line(t("sysUptime", { time: t("sysHours", { h: Math.floor(s.server.uptimeSeconds / 3600), m: Math.floor((s.server.uptimeSeconds % 3600) / 60) }) }), "muted")}
            {line(`${t("sysMemory", { mb: s.server.memoryMb })} · ${t("sysWebApp", { state: s.server.webApp ? t("sysOn") : t("sysOff") })}`, "muted")}
          </Card>

          <Card>
            <SectionTitle title={t("sysDatabase")} icon="layers-outline" />
            {line(s.database.version)}
            {s.database.migrations.applied === null ? <Notice text={t("sysMigrationsUnknown")} tone="info" /> : (
              <>
                {line(t("sysMigrations", { applied: s.database.migrations.applied, shipped: s.database.migrations.shipped }), "muted")}
                {s.database.migrations.applied < s.database.migrations.shipped ? <Notice text={t("sysMigrationsBehind")} tone="warning" /> : null}
              </>
            )}
          </Card>

          <Card>
            <SectionTitle title={t("sysSecurity")} icon="lock-closed-outline" />
            {s.security.sessionSecret === "missing" ? <Notice text={t("sysSecretMissing")} tone="error" /> : line(s.security.sessionSecret === "env" ? t("sysSecretEnv") : t("sysSecretDb"), "muted")}
          </Card>

          <Card>
            <SectionTitle title={t("sysNetwork")} icon="wifi-outline" />
            {line(s.venueTls ? t("sysTls", { port: s.venueTls.port, addresses: s.venueTls.addresses.join(", ") }) : t("sysTlsOff"), "muted")}
            {s.router.lastSync ? (
              <View style={{ gap: 6 }}>
                {line(t("sysRouterLast", { when: when(s.router.lastSync) }), "muted")}
                <Badge label={s.router.online ? t("sysOn") : t("sysOff")} tone={s.router.online ? "success" : "warning"} icon="radio-outline" />
              </View>
            ) : line(t("sysRouterNever"), "muted")}
          </Card>

          <Card>
            <SectionTitle title={t("sysBackups")} icon="archive-outline" />
            {s.backups.latest ? line(t("sysBackupLatest", { when: when(s.backups.latest.at), size: size(s.backups.latest.bytes) })) : <Notice text={t("sysBackupNone")} tone="warning" />}
            {s.backups.count ? line(t("sysBackupCount", { n: s.backups.count, size: size(s.backups.totalBytes) }), "muted") : null}
            {result ? <Notice text={result.ok ? `${t("sysBackupDone")}\n${result.output}` : `${t("sysBackupFailed")} ${result.output}`} tone={result.ok ? "success" : "error"} /> : null}
            <Button label={t("sysBackupNow")} variant="secondary" size="md" icon="cloud-upload-outline" loading={backup.isPending} onPress={() => setConfirm(true)} />
          </Card>

          <Card>
            <SectionTitle title={t("sysProblems")} icon="pulse-outline" />
            {s.problems.length ? s.problems.map((p, i) => (
              <Text key={i} selectable style={{ fontSize: 12, lineHeight: 18, color: c.foreground, fontFamily: "monospace", textAlign: "left", writingDirection: "ltr" }}>{p}</Text>
            )) : line(t("sysProblemsNone"), "muted")}
          </Card>
        </>
      )}
      <ConfirmSheet visible={confirm} title={t("sysBackupNow")} body={t("sysBackupConfirm")} confirmLabel={t("sysBackupNow")} cancelLabel={t("cancel")}
        loading={backup.isPending} onConfirm={() => backup.mutate()} onCancel={() => setConfirm(false)} />
    </Screen>
  );
}

export default function SystemScreen() {
  return <StaffGate admin><SystemConsole /></StaffGate>;
}
