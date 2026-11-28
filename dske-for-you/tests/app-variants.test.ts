import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { customerAppHidesStaff, resolveVariant, staffTabsFor } from "@/shared/app-variants";

const ORIGINAL_ID = "space.manus.workspaceapp.t021972152125806";
const ORIGINAL_SCHEME = "manus021972152125806";

async function configFor(variant?: string) {
  vi.resetModules();
  if (variant === undefined) delete process.env.APP_VARIANT; else process.env.APP_VARIANT = variant;
  return (await import("../app.config")).default;
}

describe("three apps from one codebase", () => {
  afterEach(() => { delete process.env.APP_VARIANT; });

  it("keeps the customer app's identifiers exactly as they were (product.build_mode lock)", async () => {
    for (const cfg of [await configFor(), await configFor("customer")]) {
      expect(cfg.name).toBe("Dske for you");
      expect(cfg.ios?.bundleIdentifier).toBe(ORIGINAL_ID);
      expect(cfg.android?.package).toBe(ORIGINAL_ID);
      expect(cfg.scheme).toBe(ORIGINAL_SCHEME);
      expect(cfg.icon).toBe("./assets/images/icon.png");
      expect((cfg.extra as { variant: string }).variant).toBe("customer");
    }
  });

  it("gives Desk and Owner their own name, identifiers, sign-in scheme and existing icons", async () => {
    const seen = new Set([ORIGINAL_ID, ORIGINAL_SCHEME]);
    for (const [variant, name] of [["desk", "Dske Desk"], ["owner", "Dske Owner"]] as const) {
      const cfg = await configFor(variant);
      expect(cfg.name).toBe(name);
      expect(cfg.ios?.bundleIdentifier).toBe(`${ORIGINAL_ID}.${variant}`);
      expect(cfg.android?.package).toBe(cfg.ios?.bundleIdentifier);
      for (const id of [cfg.ios!.bundleIdentifier!, cfg.scheme as string]) { expect(seen.has(id)).toBe(false); seen.add(id); }
      const files = [cfg.icon!, cfg.android!.adaptiveIcon!.foregroundImage!, cfg.android!.adaptiveIcon!.backgroundImage!];
      for (const file of files) expect(fs.existsSync(path.resolve(__dirname, "..", file)), file).toBe(true);
      expect((cfg.android!.intentFilters![0].data as { scheme: string }[])[0].scheme).toBe(cfg.scheme);
    }
    await expect(configFor("kiosk")).rejects.toThrow(/Unknown APP_VARIANT/);
  });

  it("routes each app to its own screens", () => {
    expect(resolveVariant("desk")).toBe("desk");
    expect(resolveVariant(undefined)).toBe("customer");
    expect(resolveVariant("admin")).toBe("customer");
    expect(staffTabsFor("desk", true)).toEqual({ reports: false, admin: false, initial: "index" });
    expect(staffTabsFor("owner", false)).toEqual({ reports: true, admin: true, initial: "reports" }); // the server still requires admin/owner
    expect(staffTabsFor("customer", true)).toEqual({ reports: true, admin: true, initial: "index" });
    expect(customerAppHidesStaff("customer", "android")).toBe(true);
    expect(customerAppHidesStaff("customer", "web")).toBe(false);
    expect(customerAppHidesStaff("desk", "ios")).toBe(false);
  });

  it("has an EAS preview and production profile per app, and none submits to a store automatically", () => {
    const eas = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "eas.json"), "utf8")) as { build: Record<string, { env?: { APP_VARIANT?: string }; extends?: string }>; submit?: unknown };
    for (const variant of ["customer", "desk", "owner"]) {
      for (const kind of ["preview", "production"]) {
        const profile = eas.build[`${variant}-${kind}`];
        expect(profile, `${variant}-${kind}`).toBeDefined();
        expect(profile.env?.APP_VARIANT ?? eas.build[profile.extends ?? ""]?.env?.APP_VARIANT).toBe(variant);
      }
    }
    expect(eas.submit).toBeUndefined(); // release.auto_publish = off
  });
});
