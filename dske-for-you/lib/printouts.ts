// Printable pages (receipt, day close) as self-contained HTML for the system print dialog (expo-print): a printer, or
// "Save as PDF". Pure functions: every value from the database is escaped, so a name can never inject markup.
import { cairoParts } from "./workspace/time";

type Lang = "ar" | "en";

export function escapeHtml(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

const money = (n: number, lang: Lang) => (lang === "ar" ? `${n.toFixed(2).replace(/\.00$/, "")} ج` : `EGP ${n.toFixed(2).replace(/\.00$/, "")}`);

/** "2026-11-30 21:05" in Cairo time, whatever the phone's own time zone. */
export function cairoStamp(at: Date): string {
  const p = cairoParts(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month)}-${two(p.day)} ${two(p.hour)}:${two(p.minute)}`;
}

function page(lang: Lang, title: string, body: string): string {
  const dir = lang === "ar" ? "rtl" : "ltr";
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
  @page { margin: 12mm; }
  body { font-family: "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif; color: #111; font-size: 13px; margin: 0; }
  h1 { font-size: 20px; margin: 0 0 2px; } .muted { color: #555; } .brand { color: #8E5530; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; } td, th { padding: 6px 4px; border-bottom: 1px solid #ddd; text-align: start; }
  td.n, th.n { text-align: end; white-space: nowrap; } tr.total td { font-weight: 800; font-size: 16px; border-bottom: 2px solid #111; }
  .foot { margin-top: 14px; font-size: 11px; color: #666; }
  @media screen { body { padding: 16px; } }
  </style></head><body>${body}</body></html>`;
}

export type ReceiptData = {
  checkoutId: string; method: "cash" | "wallet"; total: number;
  lines: { labelAr: string; labelEn: string; amount: number }[];
  customerName: string; paidAt: Date;
};

/** A customer's receipt for a payment the desk confirmed. */
export function receiptHtml(r: ReceiptData, lang: Lang): string {
  const L = lang === "ar"
    ? { title: "إيصال دفع", customer: "العميل", method: r.method === "cash" ? "كاش" : "محفظة", via: "طريقة الدفع", total: "الإجمالي", no: "رقم", thanks: "شكرًا لزيارتك." }
    : { title: "Payment receipt", customer: "Customer", method: r.method === "cash" ? "Cash" : "Wallet", via: "Paid by", total: "Total", no: "No.", thanks: "Thank you for your visit." };
  const rows = r.lines.map((l) => `<tr><td>${escapeHtml(lang === "ar" ? l.labelAr : l.labelEn)}</td><td class="n">${escapeHtml(money(l.amount, lang))}</td></tr>`).join("");
  return page(lang, L.title, `
    <div class="brand">Dske for you</div><h1>${L.title}</h1>
    <div class="muted">${escapeHtml(cairoStamp(r.paidAt))} · ${L.no} ${escapeHtml(r.checkoutId.slice(0, 8).toUpperCase())}</div>
    <p>${L.customer}: <b>${escapeHtml(r.customerName)}</b><br>${L.via}: ${L.method}</p>
    <table>${rows}<tr class="total"><td>${L.total}</td><td class="n">${escapeHtml(money(r.total, lang))}</td></tr></table>
    <div class="foot">${L.thanks}</div>`);
}

export type DayCloseData = {
  date: string; revenue: number; orders: number;
  byMethod: { method: string; total: number; count: number }[];
  byKind: { kind: string; total: number; count: number }[];
  bySpace: { spaceCode: string; sessions: number; minutes: number; billed: number }[];
};

const KIND: Record<string, { ar: string; en: string }> = {
  session: { ar: "جلسات", en: "Sessions" }, order: { ar: "طلبات", en: "Orders" }, day_pass: { ar: "باقات اليوم", en: "Day passes" },
  offer: { ar: "عروض", en: "Offers" }, rounding: { ar: "تقريب الكاش", en: "Cash rounding" },
};
const METHOD: Record<string, { ar: string; en: string }> = { cash: { ar: "كاش", en: "Cash" }, wallet: { ar: "محفظة", en: "Wallet" } };
const label = (map: Record<string, { ar: string; en: string }>, key: string, lang: Lang) => map[key]?.[lang] ?? key;

/** The owner's end-of-day report: revenue by payment method, by kind and by space. */
export function dayCloseHtml(d: DayCloseData, spaceName: (code: string) => string, lang: Lang, printedAt: Date): string {
  const ar = lang === "ar";
  const T = ar
    ? { title: `تقفيل يوم ${d.date}`, revenue: "إيراد اليوم", method: "حسب طريقة الدفع", kind: "حسب النوع", space: "حسب المكان", sessions: "جلسات", minutes: "دقيقة", orders: "طلبات", printed: "اتطبع" }
    : { title: `Day close ${d.date}`, revenue: "Revenue", method: "By payment method", kind: "By kind", space: "By space", sessions: "sessions", minutes: "min", orders: "Orders", printed: "Printed" };
  const rows = (items: string[][]) => items.map((cells) => `<tr>${cells.map((c, i) => `<td${i ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`).join("");
  return page(lang, T.title, `
    <div class="brand">Dske for you</div><h1>${escapeHtml(T.title)}</h1>
    <table><tr class="total"><td>${T.revenue}</td><td class="n">${escapeHtml(money(d.revenue, lang))}</td></tr>
      <tr><td>${T.orders}</td><td class="n">${escapeHtml(d.orders)}</td></tr></table>
    <h3>${T.method}</h3><table>${rows(d.byMethod.map((m) => [escapeHtml(label(METHOD, m.method, lang)), escapeHtml(`${m.count} ×`), escapeHtml(money(m.total, lang))]))}</table>
    <h3>${T.kind}</h3><table>${rows(d.byKind.map((k) => [escapeHtml(label(KIND, k.kind, lang)), escapeHtml(`${k.count} ×`), escapeHtml(money(k.total, lang))]))}</table>
    <h3>${T.space}</h3><table>${rows(d.bySpace.map((s) => [escapeHtml(spaceName(s.spaceCode)), escapeHtml(`${s.sessions} ${T.sessions} · ${Math.round(s.minutes)} ${T.minutes}`), escapeHtml(money(s.billed, lang))]))}</table>
    <div class="foot">${T.printed}: ${escapeHtml(cairoStamp(printedAt))} (Cairo)</div>`);
}
