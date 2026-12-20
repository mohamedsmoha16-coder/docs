// Pure app-variant rules (no React Native imports, so tests and the server can use them).

/** Which of the four apps a build is (APP_VARIANT at build time, see app.config.ts). */
export type AppVariant = "customer" | "desk" | "owner" | "dev";

export function resolveVariant(raw: unknown): AppVariant {
  return raw === "desk" || raw === "owner" || raw === "dev" ? raw : "customer";
}

/** The word after "Dske" in each app's header (the installed app name is "Dske <word>", see app.config.ts). */
export const VARIANT_BRAND: Record<AppVariant, string> = { customer: "for you", desk: "Desk", owner: "Owner", dev: "Dev" };

/** Staff apps open on their own home; they never show the customer tabs. */
export const VARIANT_HOME = { customer: "/", desk: "/staff", owner: "/staff/reports", dev: "/staff/system" } as const;

/**
 * Staff tabs per app. Desk: the counter (desk, kitchen, customers). Owner: everything, reports first. Dev: the venue
 * server's system console only. The customer build (and the web app) keeps the role-based staff console it always had.
 */
export function staffTabsFor(variant: AppVariant, isAdmin: boolean) {
  const counter = variant !== "dev";
  if (variant === "dev") return { counter, reports: false, admin: false, system: true, initial: "system" as const };
  if (variant === "desk") return { counter, reports: false, admin: false, system: false, initial: "index" as const };
  if (variant === "owner") return { counter, reports: true, admin: true, system: false, initial: "reports" as const };
  return { counter, reports: isAdmin, admin: isAdmin, system: false, initial: "index" as const };
}

/** The installed customer app has no staff screens; the web app keeps them (role-gated) for desks on a PC. */
export const customerAppHidesStaff = (variant: AppVariant, os: string) => variant === "customer" && os !== "web";
