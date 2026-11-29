// The session signing secret. JWT_SECRET from the environment wins. A venue server started without one generates a
// random secret once and keeps it in workspace_settings, so sign-in works with zero setup and survives restarts.
// Anyone who can read that table can already change roles in it, so this adds no new trust boundary.
import { randomBytes } from "node:crypto";

import { workspaceSettings } from "../../drizzle/schema";
import { getDb } from "../db";
import { ENV } from "../_core/env";
import { getSetting, isDuplicateKey } from "../workspace/core";

export const SESSION_SECRET_SETTING = "auth.session_secret";

export async function ensureSessionSecret(): Promise<"env" | "database" | "generated" | "unavailable"> {
  if (ENV.cookieSecret) return "env";
  const db = await getDb();
  if (!db) return "unavailable";
  const saved = await getSetting(db, SESSION_SECRET_SETTING);
  if (saved) {
    ENV.cookieSecret = saved;
    return "database";
  }
  try {
    await db.insert(workspaceSettings).values({ key: SESSION_SECRET_SETTING, value: randomBytes(32).toString("base64url") });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error; // another server process wrote it first: use theirs
  }
  ENV.cookieSecret = (await getSetting(db, SESSION_SECRET_SETTING)) ?? "";
  return "generated";
}
