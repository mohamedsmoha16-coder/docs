import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Button, Card, Row, SectionTitle, useT } from "@/components/dske";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { useCatalog } from "@/lib/workspace/use-account";

/** The seated customer's table: pick it after starting (one tap to start stays fast), change it if they move. */
export function TableCard({ tableNo, onError }: { tableNo: number | null; onError: (e: unknown) => void }) {
  const c = useColors();
  const { t, align } = useT();
  const utils = trpc.useUtils();
  const tables = useCatalog().data?.tables;
  const [open, setOpen] = useState(tableNo == null);
  const setTable = trpc.workspace.setTable.useMutation({
    onSuccess: () => { setOpen(false); void utils.workspace.me.invalidate(); void utils.workspace.catalog.invalidate(); },
    onError,
  });
  if (!tables) return null;
  const people = new Map(tables.seated.map((s) => [s.tableNo, s.people]));
  return (
    <Card tone={tableNo == null ? "accent" : "surface"}>
      <Row style={{ justifyContent: "space-between" }}>
        <SectionTitle title={tableNo == null ? t("tableTitle") : t("tableNumber", { n: tableNo })} icon="grid-outline" />
        {tableNo != null ? <Button label={open ? t("back") : t("tableChange")} size="sm" variant="ghost" onPress={() => setOpen((v) => !v)} /> : null}
      </Row>
      {tableNo == null ? <Text style={{ fontSize: 13.5, color: c.foreground, textAlign: align }}>{t("tablePick")}</Text> : null}
      {open ? (
        <View style={{ direction: "ltr", flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
          {Array.from({ length: tables.count }, (_, i) => i + 1).map((n) => {
            const selected = n === tableNo;
            const seated = people.get(n) ?? 0;
            return (
              <Pressable key={n} onPress={() => setTable.mutate({ tableNo: n })} disabled={setTable.isPending} accessibilityRole="button"
                accessibilityLabel={`${t("tableNumber", { n })}${seated ? `, ${t("tablePeople", { n: seated })}` : ""}`} accessibilityState={{ selected }}
                style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: selected ? c.primary : c.surface, borderWidth: 1, borderColor: selected ? c.primary : c.border, opacity: pressed ? 0.7 : 1 })}>
                <Text style={{ fontSize: 17, fontWeight: "900", color: selected ? c.onPrimary : c.foreground }}>{n}</Text>
                {seated ? <View style={{ position: "absolute", top: 5, right: 5, minWidth: 14, height: 14, borderRadius: 7, paddingHorizontal: 3, backgroundColor: selected ? c.onPrimary : c.primarySoft, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: 9.5, fontWeight: "900", color: c.primaryText }}>{seated}</Text></View> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}
