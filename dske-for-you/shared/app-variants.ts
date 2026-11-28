// Pure app-variant rules (no React Native imports, so tests and the server can use them).

/** Which of the three apps a build is (APP_VARIANT at build time, see app.config.ts). */
export type AppVariant = "customer" | "desk" | "owner";

export function resolveVariant(raw: unknown): AppVariant {
  return raw === "desk" || raw === "owner" ? raw : "customer";
}

/** Staff apps open on their own home; they never show the customer tabs. */
export const VARIANT_HOME = { customer: "/", desk: "/staff", owner: "/staff/reports" } as const;

/**
 * Staff tabs per app. Desk: the counter (desk, kitchen, customers). Owner: everything, reports first.
 * The customer build (and the web app) keeps the role-based staff console it always had.
 */
export function staffTabsFor(variant: AppVariant, isAdmin: boolean) {
  if (variant === "desk") return { reports: false, admin: false, initial: "index" as const };
  if (variant === "owner") return { reports: true, admin: true, initial: "reports" as const };
  return { reports: isAdmin, admin: isAdmin, initial: "index" as const };
}

/** The installed customer app has no staff screens; the web app keeps them (role-gated) for desks on a PC. */
export const customerAppHidesStaff = (variant: AppVariant, os: string) => variant === "customer" && os !== "web";
