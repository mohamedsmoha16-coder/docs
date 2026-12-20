export const ENV = {
  /** Signs session tokens. Optional: without it the server makes one on first start and keeps it in the database. */
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  isProduction: process.env.NODE_ENV === "production",
  /** Owner alerts outside the app (Admin → automation): the template's owner-notification service (locked decision). */
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
};
