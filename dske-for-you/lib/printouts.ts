// Printable pages (receipt, day close) as self-contained HTML for the system print dialog (expo-print): a printer, or
// "Save as PDF". Pure functions: every value from the database is escaped, so a name can never inject markup, and the
// page may load nothing at all (Content-Security-Policy), so even a missed escape could not run or fetch anything.
import { EGP } from "./workspace/data";
import { t, type CopyKey } from "./workspace/i18n";
import { cairoParts } from "./workspace/time";

type Lang = "ar" | "en";

export function escapeHtml(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

/** "2026-11-30 21:05" in Cairo time (summer time included), whatever the phone's own time zone. */
export function cairoStamp(at: Date): string {
  const p = cairoParts(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month)}-${two(p.day)} ${two(p.hour)}:${two(p.minute)}`;
}

/** Copy text, escaped for HTML (placeholders may carry database values). */
const tx = (key: CopyKey, lang: Lang, vars?: Record<string, string | number>) => escapeHtml(t(key, lang, vars));
const money = (n: number, lang: Lang) => escapeHtml(EGP(n, lang));

function page(lang: Lang, title: string, body: string): string {
  const dir = lang === "ar" ? "rtl" : "ltr";
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>${escapeHtml(title)}</title><style>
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

const METHOD: Record<string, CopyKey> = { cash: "viaCash", wallet: "viaWallet" };
const KIND: Record<string, CopyKey> = { session: "sessionsCount", order: "ordersCount", day_pass: "dayPasses", offer: "kindOffer", rounding: "kindRounding" };
/** A known method/kind in the page's language; an unknown one is printed as it is, never dropped. */
const label = (map: Record<string, CopyKey>, key: string, lang: Lang) => (map[key] ? tx(map[key], lang) : escapeHtml(key));

/** A customer's receipt for a payment the desk confirmed (the server's settled record). */
export function receiptHtml(r: ReceiptData, lang: Lang): string {
  const rows = r.lines.map((l) => `<tr><td>${escapeHtml(lang === "ar" ? l.labelAr : l.labelEn)}</td><td class="n">${money(l.amount, lang)}</td></tr>`).join("");
  return page(lang, t("receiptTitle", lang), `
    <div class="brand">Dske for you</div><h1>${tx("receiptTitle", lang)}</h1>
    <div class="muted">${escapeHtml(cairoStamp(r.paidAt))} · ${tx("receiptNo", lang, { no: r.checkoutId.slice(0, 8).toUpperCase() })}</div>
    <p>${tx("receiptCustomer", lang)}: <b>${escapeHtml(r.customerName)}</b><br>${tx("receiptPaidBy", lang)}: ${label(METHOD, r.method, lang)}</p>
    <table>${rows}<tr class="total"><td>${tx("receiptTotal", lang)}</td><td class="n">${money(r.total, lang)}</td></tr></table>
    <div class="foot">${tx("receiptThanks", lang)}</div>`);
}

export type DayCloseData = {
  date: string; revenue: number; orders: number;
  byMethod: { method: string; total: number; count: number }[];
  byKind: { kind: string; total: number; count: number }[];
  bySpace: { spaceCode: string; sessions: number; minutes: number; billed: number }[];
};

/** The owner's end-of-day report: revenue by payment method, by kind and by space. */
export function dayCloseHtml(d: DayCloseData, spaceName: (code: string) => string, lang: Lang, printedAt: Date): string {
  const rows = (items: string[][]) => items.map((cells) => `<tr>${cells.map((c, i) => `<td${i ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`).join("");
  const title = t("dayCloseTitle", lang, { date: d.date });
  return page(lang, title, `
    <div class="brand">Dske for you</div><h1>${escapeHtml(title)}</h1>
    <table><tr class="total"><td>${tx("dayRevenue", lang)}</td><td class="n">${money(d.revenue, lang)}</td></tr>
      <tr><td>${tx("ordersCount", lang)}</td><td class="n">${escapeHtml(d.orders)}</td></tr></table>
    <h3>${tx("byMethod", lang)}</h3><table>${rows(d.byMethod.map((m) => [label(METHOD, m.method, lang), escapeHtml(`${m.count} ×`), money(m.total, lang)]))}</table>
    <h3>${tx("byKind", lang)}</h3><table>${rows(d.byKind.map((k) => [label(KIND, k.kind, lang), escapeHtml(`${k.count} ×`), money(k.total, lang)]))}</table>
    <h3>${tx("bySpace", lang)}</h3><table>${rows(d.bySpace.map((s) => [escapeHtml(spaceName(s.spaceCode)), tx("spaceUsage", lang, { sessions: s.sessions, minutes: Math.round(s.minutes) }), money(s.billed, lang)]))}</table>
    <div class="foot">${tx("printedAt", lang, { at: cairoStamp(printedAt) })}</div>`);
}
