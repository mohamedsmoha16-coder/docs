import { useState } from "react";
import { Text } from "react-native";

import { Badge, Button, Card, IconButton, Notice, Row, SectionTitle, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { printHtml } from "@/lib/print";
import { dayCloseHtml } from "@/lib/printouts";
import { trpc } from "@/lib/trpc";
import { cairoDate } from "@/lib/workspace/time";
import { useCatalog } from "@/lib/workspace/use-account";

/** YYYY-MM-DD moved by whole days (noon UTC, so no time zone can change the date). */
const shiftDay = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Owner/admin: one day's close (revenue by method, orders), any past day, printed or saved as PDF. */
export function DayCloseCard() {
  const c = useColors();
  const { t, money, err, lang, align, forward } = useT();
  const today = cairoDate(new Date());
  const [date, setDate] = useState(today);
  const [printError, setPrintError] = useState<unknown>(null);
  const [printing, setPrinting] = useState(false);
  const day = trpc.workspace.admin.closeDay.useQuery({ date }, { refetchInterval: 60_000 });
  const spaces = useCatalog().data?.spaces ?? [];
  const spaceName = (code: string) => { const s = spaces.find((x) => x.code === code); return s ? (lang === "ar" ? s.nameAr : s.nameEn) : code; };
  const back = forward === "chevron-back" ? "chevron-forward" : "chevron-back";

  /** Prints the day as the server has it now (fetched again), never numbers from when the tab was opened. */
  const print = async () => {
    setPrintError(null);
    setPrinting(true);
    try {
      const fresh = await day.refetch();
      if (fresh.isError || !fresh.data) throw fresh.error ?? new Error("unknown"); // a failed refetch keeps the old data: never print it
      await printHtml(dayCloseHtml(fresh.data, spaceName, lang, new Date()));
    } catch (e) {
      setPrintError(e);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Card>
      <SectionTitle title={t("dayClose")} icon="receipt-outline" />
      <Row style={{ justifyContent: "space-between" }}>
        <IconButton icon={back} label={t("dayPrev")} onPress={() => setDate(shiftDay(date, -1))} />
        <Text style={{ fontSize: 16, fontWeight: "900", color: c.foreground }}>{date === today ? `${t("dayToday")} · ${date}` : date}</Text>
        {date < today ? <IconButton icon={forward} label={t("dayNext")} onPress={() => setDate(shiftDay(date, 1))} /> : <Text style={{ width: 40 }} />}
      </Row>
      {day.error ? <Notice text={err(day.error)} tone="error" /> : null}
      {day.data ? (
        <>
          <Text style={{ fontSize: 32, lineHeight: 40, fontWeight: "900", color: c.foreground, textAlign: align }}>{money(day.data.revenue)}</Text>
          <Row style={{ flexWrap: "wrap" }} gap={8}>
            {day.data.byMethod.map((m) => <Badge key={m.method} label={`${m.method === "cash" ? t("viaCash") : t("viaWallet")} · ${money(m.total)} (${m.count})`} tone="info" />)}
            <Badge label={t("dayOrders", { n: day.data.orders })} tone="neutral" icon="cafe-outline" />
          </Row>
          <Button label={t("printPdf")} variant="secondary" size="md" icon="print-outline" loading={printing} onPress={() => void print()} />
        </>
      ) : null}
      {printError ? <Notice text={err(printError)} tone="error" /> : null}
    </Card>
  );
}
