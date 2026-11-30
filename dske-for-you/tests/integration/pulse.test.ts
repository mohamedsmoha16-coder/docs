import { beforeEach, expect, it } from "vitest";

import { staffPulse } from "../../server/workspace/pulse";
import { CASH_QR_TTL_MS } from "../../shared/workspace/checkout";
import { advance, callerFor, describeDb, makeUser, outcome, resetDb } from "../helpers/integration";

// The staff apps' background alerts (modules/desk-alerts) ring when an id appears here that was not there before.
describeDb("staff pulse: what the background order alerts watch", () => {
  beforeEach(resetDb);

  it("lists new orders and payments waiting at the desk as ids only, the same items the desk and kitchen show", async () => {
    const customer = callerFor(await makeUser("user", "Mona"));
    const staff = callerFor(await makeUser("reception"));
    await customer.workspace.openSession({ spaceCode: "floor1" });
    expect(await staff.workspace.staff.pulse()).toEqual({ orders: [], payments: [] });

    const order = await customer.workspace.createOrder({ items: [{ code: "hot-7", quantity: 1 }] });
    const pulse = await staff.workspace.staff.pulse();
    expect(pulse.orders).toEqual([order.orderId]);
    expect(JSON.stringify(pulse)).not.toContain("Mona"); // lock screens are public: no names

    await staff.workspace.staff.advanceOrder({ orderId: order.orderId, to: "preparing" });
    expect((await staff.workspace.staff.pulse()).orders).toEqual([]); // being prepared: nothing new to ring for

    advance(61);
    await customer.workspace.closeSession();
    await customer.workspace.createCheckout({ method: "cash", includeDues: true });
    const queue = await staff.workspace.staff.queue();
    const payments = (await staff.workspace.staff.pulse()).payments;
    expect(payments).toHaveLength(queue.length);
    expect(payments[0]).toMatch(/^\d+:awaiting_cash$/);
  });

  it("on a busy day the order that just arrived is always in the list (newest first)", async () => {
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const customer = callerFor(await makeUser());
      await customer.workspace.openSession({ spaceCode: "floor1" });
      ids.push((await customer.workspace.createOrder({ items: [{ code: "hot-7", quantity: 1 }] })).orderId);
    }
    expect((await staffPulse(2)).orders).toEqual([ids[2], ids[1]]); // more waiting than the limit: the newest stay
  });

  it("drops a cash code once it has expired, exactly like the desk queue", async () => {
    const customer = callerFor(await makeUser());
    const staff = callerFor(await makeUser("reception"));
    await customer.workspace.openSession({ spaceCode: "floor1" });
    advance(61);
    await customer.workspace.closeSession();
    await customer.workspace.createCheckout({ method: "cash", includeDues: true });
    expect((await staff.workspace.staff.pulse()).payments).toHaveLength(1);
    advance(CASH_QR_TTL_MS / 60_000 + 1);
    expect((await staff.workspace.staff.pulse()).payments).toEqual([]);
    expect(await staff.workspace.staff.queue()).toEqual([]);
  });

  it("is for staff only: customers and guests are refused", async () => {
    expect(await outcome(callerFor(await makeUser()).workspace.staff.pulse())).not.toBe("ok");
    expect(await outcome(callerFor(null).workspace.staff.pulse())).toMatch(/login/i);
  });
});
