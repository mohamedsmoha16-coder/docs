import { desc, eq } from "drizzle-orm";

import { workspaceCheckouts, workspaceOrders } from "../../drizzle/schema";
import { clock, requireDb } from "./core";
import { waitingAtDesk } from "./settlement";

/**
 * What the staff apps' background alerts watch (modules/desk-alerts): new kitchen orders and payments waiting at the
 * desk, as ids only — no names, amounts or numbers, so nothing personal ever reaches a lock screen.
 * Newest first: on a busy day with more than `limit` waiting, the one that just arrived must still be in the list.
 */
export async function staffPulse(limit = 100) {
  const db = await requireDb();
  const [orders, payments] = await Promise.all([
    db.select({ id: workspaceOrders.id }).from(workspaceOrders).where(eq(workspaceOrders.status, "new")).orderBy(desc(workspaceOrders.id)).limit(limit),
    db.select({ id: workspaceCheckouts.id, status: workspaceCheckouts.status }).from(workspaceCheckouts)
      .where(waitingAtDesk(clock.now())).orderBy(desc(workspaceCheckouts.id)).limit(limit),
  ]);
  return { orders: orders.map((o) => o.id), payments: payments.map((p) => `${p.id}:${p.status}`) };
}
