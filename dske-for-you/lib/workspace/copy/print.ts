/** Printing and files (receipts, day close, exports). */
export const printCopy = {
  dayClose: { ar: "تقفيل اليوم", en: "Day close" },
  dayToday: { ar: "النهارده", en: "Today" },
  dayPrev: { ar: "اليوم اللي قبله", en: "Previous day" },
  dayNext: { ar: "اليوم اللي بعده", en: "Next day" },
  dayOrders: { ar: "{n} طلب", en: "{n} orders" },
  printPdf: { ar: "اطبع أو احفظ PDF", en: "Print or save as PDF" },
  lastPaid: { ar: "آخر دفع اتأكد: {name} · {amount}", en: "Last confirmed payment: {name} · {amount}" },
  printReceipt: { ar: "اطبع الإيصال", en: "Print the receipt" },
} as const;
