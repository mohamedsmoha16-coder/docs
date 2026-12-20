import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { copy } from "@/lib/workspace/i18n";

import { ALLOWED } from "../scripts/android/check-permissions.mjs";

// Background order alerts: Kotlin (modules/desk-alerts/android) and TypeScript (lib/desk-alerts.ts) must agree on every
// word and file they share, because no compiler checks across that line.
const root = path.resolve(__dirname, "..");
const kotlin = (file: string) => fs.readFileSync(path.join(root, "modules/desk-alerts/android/src/main/java/expo/modules/deskalerts", file), "utf8");

vi.mock("@/modules/desk-alerts", () => ({ DeskAlerts: null }));
vi.mock("@/lib/app-variant", () => ({ APP_VARIANT: "desk" }));
vi.mock("@/lib/_core/auth", () => ({ getSessionToken: async () => null }));
vi.mock("@/constants/api", () => ({ getApiBaseUrl: () => "" }));

async function configFor(variant: string) {
  vi.resetModules();
  process.env.APP_VARIANT = variant;
  return (await import("../app.config")).default;
}

describe("background order alerts (native ↔ app)", () => {
  afterEach(() => { delete process.env.APP_VARIANT; });

  it("the app sends exactly the words the Android side reads, in Arabic and English", async () => {
    const { alertTexts } = await import("@/lib/desk-alerts");
    const keys = [...kotlin("Alerts.kt").matchAll(/val KEYS = listOf\(([^)]*)\)/g)][0][1].match(/"(\w+)"/g)!.map((k) => k.slice(1, -1));
    for (const language of ["ar", "en"] as const) {
      const texts = alertTexts(language);
      expect(Object.keys(texts).sort()).toEqual([...keys].sort());
      for (const value of Object.values(texts)) expect(value.trim()).not.toBe("");
    }
    const used = [...kotlin("DeskAlertsService.kt").matchAll(/texts\.get\("(\w+)"\)/g), ...kotlin("DeskAlertsModule.kt").matchAll(/t\.get\("(\w+)"\)/g)].map((m) => m[1]);
    for (const key of used) expect(keys).toContain(key);
    expect(alertTexts("ar").newOrders).toContain("{n}"); // the service puts the count there
    expect(copy.alertNewPayments.en).toContain("{n}");
  });

  it("plays the same chime as the app (one generator writes both copies: pnpm chime)", () => {
    const app = fs.readFileSync(path.join(root, "assets/sounds/chime.wav"));
    const android = fs.readFileSync(path.join(root, "modules/desk-alerts/android/src/main/res/raw/dske_chime.wav"));
    expect(android.equals(app)).toBe(true);
  });

  it("asks the server for the staff pulse, the only thing it polls", () => {
    expect(kotlin("DeskAlertsService.kt")).toMatch(/URL\("\$\{w\.baseUrl\}\/api\/trpc\/workspace\.staff\.pulse"\)/);
  });

  it("the customer app blocks every permission the alerts need; the staff apps keep them", async () => {
    const staffOnly = ["CAMERA", "POST_NOTIFICATIONS", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_SPECIAL_USE", "WAKE_LOCK"];
    const blocked = async (variant: string) => ((await configFor(variant)).android?.blockedPermissions ?? []).map((p) => p.replace("android.permission.", ""));
    const customer = await blocked("customer");
    for (const p of staffOnly) expect(customer).toContain(p);
    for (const variant of ["desk", "owner"]) {
      const list = await blocked(variant);
      for (const p of staffOnly) expect(list).not.toContain(p);
      for (const p of ["RECORD_AUDIO", "SYSTEM_ALERT_WINDOW", "READ_EXTERNAL_STORAGE"]) expect(list).toContain(p);
      expect((ALLOWED as Record<string, string[]>)[variant]).toEqual(expect.arrayContaining(staffOnly)); // and the build check allows them
    }
  });
});
