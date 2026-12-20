// Router lab helper: drives the REAL app logic against the dev database (never production).
//   key <apiUrl> <outFile>   rotate the router key, turn internet control on, write the RouterOS script
//   emergency <n>            create n emergency codes (60 min)
//   open <space> | close     open/close the lab customer's session
//   code                     print the lab customer's current internet code ("-" when not seated)
import fs from "node:fs";
import { eq } from "drizzle-orm";

import { users } from "../../drizzle/schema";
import { rotateRouterKey, setWifiEnabled } from "../../server/wifi/admin";
import { createEmergencyCodes, customerWifi } from "../../server/wifi/codes";
import { requireDb } from "../../server/workspace/core";
import { closeSession, openSession } from "../../server/workspace/sessions";

async function labUser(openId: string, role: "owner" | "user") {
  const db = await requireDb();
  await db.insert(users).values({ openId, name: openId, email: `${openId}@example.invalid`, role }).onDuplicateKeyUpdate({ set: { role } });
  return (await db.select().from(users).where(eq(users.openId, openId)))[0]!;
}

async function main() {
  if (!/_dev|_test|lab/.test(process.env.DATABASE_URL ?? "")) throw new Error("router lab runs only against a *_dev, *_test or lab database");
  const [cmd, a, b] = process.argv.slice(2);
  const owner = await labUser("router-lab-owner", "owner");
  const customer = await labUser("router-lab-customer", "user");
  if (cmd === "key") {
    // Venue mode: the script carries the venue CA, exactly as Admin makes it on a venue PC.
    const caPem = process.env.LAB_MODE === "venue" ? fs.readFileSync(`${process.env.VENUE_TLS_DIR}/ca.crt`, "utf8") : undefined;
    const { script } = await rotateRouterKey(owner, a!, caPem);
    await setWifiEnabled(owner, true);
    fs.writeFileSync(b!, script);
  } else if (cmd === "emergency") {
    console.log((await createEmergencyCodes(owner, Number(a ?? 2), 60)).codes.join(" "));
  } else if (cmd === "open") {
    // Staff open it with the hours override, so the lab gives the same result at any hour (a normal open after
    // closing time is refused with outside_hours, and the lab once failed for that reason at 23:35 Cairo).
    await openSession(customer.id, a ?? "floor1", { openedById: owner.id, overrideHours: true });
  } else if (cmd === "close") {
    await closeSession(customer.id, "customer");
  }
  if (cmd !== "emergency") console.log((await customerWifi(await requireDb(), customer.id))?.code ?? "-");
  process.exit(0);
}
main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
