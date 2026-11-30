import { describe, expect, it } from "vitest";

import { cairoStamp, dayCloseHtml, escapeHtml, receiptHtml } from "@/lib/printouts";

const receipt = {
  checkoutId: "3f2a9c1e-77aa-4b1e-9c33-000000000001", method: "cash" as const, total: 35,
  lines: [{ labelAr: "جلسة الدور الأول", labelEn: "Floor 1 session", amount: 31.25 }, { labelAr: "تقريب الكاش", labelEn: "Cash rounding", amount: 3.75 }],
  customerName: "Mona", paidAt: new Date("2026-11-30T19:05:00Z"),
};

describe("printouts (receipt and day close)", () => {
  it("never lets a name from the database inject markup into the printed page", () => {
    const html = receiptHtml({ ...receipt, customerName: `<img src=x onerror="alert(1)">` }, "ar");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(escapeHtml(`a&b'"<>`)).toBe("a&amp;b&#39;&quot;&lt;&gt;");
  });

  it("prints a receipt in the staff member's language and direction, in Cairo time", () => {
    const ar = receiptHtml(receipt, "ar");
    expect(ar).toContain('dir="rtl"');
    expect(ar).toContain("إيصال دفع");
    expect(ar).toContain("جلسة الدور الأول");
    expect(ar).toContain("31.25 ج");
    expect(ar).toContain("35 ج"); // the total, rounded cash
    expect(ar).toContain("2026-11-30 21:05"); // 19:05 UTC is 21:05 in Cairo
    expect(ar).toContain("3F2A9C1E");
    const en = receiptHtml(receipt, "en");
    expect(en).toContain('dir="ltr"');
    expect(en).toContain("Floor 1 session");
    expect(en).toContain("EGP 35");
  });

  it("prints the day close by method, kind and space with the venue's space names", () => {
    const html = dayCloseHtml({
      date: "2026-11-30", revenue: 1250, orders: 14,
      byMethod: [{ method: "cash", total: 900, count: 20 }, { method: "wallet", total: 350, count: 5 }],
      byKind: [{ kind: "session", total: 1000, count: 22 }, { kind: "mystery_kind", total: 250, count: 3 }],
      bySpace: [{ spaceCode: "floor1", sessions: 12, minutes: 900, billed: 600 }],
    }, (code) => (code === "floor1" ? "الدور الأول" : code), "ar", new Date("2026-11-30T21:30:00Z"));
    expect(html).toContain("تقفيل يوم 2026-11-30");
    expect(html).toContain("1250 ج");
    expect(html).toContain("كاش");
    expect(html).toContain("محفظة");
    expect(html).toContain("جلسات");
    expect(html).toContain("mystery_kind"); // an unknown kind is still printed, never dropped
    expect(html).toContain("الدور الأول");
    expect(html).toContain("12 جلسات · 900 دقيقة");
    expect(cairoStamp(new Date("2026-11-30T21:30:00Z"))).toBe("2026-11-30 23:30");
  });
});
