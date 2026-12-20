// TEMPORARY lab helper (not committed): open/close a demo customer's session through the real app logic.
import { eq } from "drizzle-orm";
import { users } from "../drizzle/schema";
import { customerWifi } from "../server/wifi/codes";
import { requireDb } from "../server/workspace/core";
import { closeSession, openSession } from "../server/workspace/sessions";
async function main() {
  const [action, openId, space] = process.argv.slice(2);
  const db = await requireDb();
  const [u] = await db.select().from(users).where(eq(users.openId, openId!));
  if (action === "close") await closeSession(u!.id, "customer");
  if (action === "open") await openSession(u!.id, space ?? "floor1");
  const wifi = await customerWifi(db, u!.id);
  console.log(`${action} ${openId}: code=${wifi?.code ?? "-"}`);
  process.exit(0);
}
void main();
