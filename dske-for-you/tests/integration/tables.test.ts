import { beforeEach, expect, it } from "vitest";

import { callerFor, describeDb, makeUser, outcome, resetDb } from "../helpers/integration";

describeDb("table numbering (27 tables across both floors)", () => {
  beforeEach(resetDb);

  it("seats customers at numbered tables, lets several share one, and shows it to the kitchen and the desk", async () => {
    const mona = callerFor(await makeUser("user", "Mona Table"));
    const omar = callerFor(await makeUser("user", "Omar Table"));
    expect((await mona.workspace.catalog()).tables).toEqual({ count: 27, seated: [] });
    expect((await mona.workspace.openSession({ spaceCode: "floor1", tableNo: 5 })).tableNo).toBe(5);
    await omar.workspace.openSession({ spaceCode: "floor2", tableNo: 5 }); // a big table seats four: sharing is fine
    expect((await mona.workspace.catalog()).tables.seated).toEqual([{ tableNo: 5, people: 2 }]);
    expect((await mona.workspace.me()).session?.tableNo).toBe(5);

    await mona.workspace.createOrder({ items: [{ code: "cold-2", quantity: 1 }] });
    const desk = callerFor(await makeUser("reception"));
    expect((await desk.workspace.staff.kitchen())[0]).toMatchObject({ customerName: "Mona Table", tableNo: 5 });
    expect((await desk.workspace.staff.floor()).map((f) => [f.name, f.tableNo]).sort()).toEqual([["Mona Table", 5], ["Omar Table", 5]]);

    await mona.workspace.setTable({ tableNo: 12 }); // moved
    expect((await desk.workspace.staff.kitchen())[0].tableNo).toBe(12); // the kitchen follows the move
    await mona.workspace.setTable({ tableNo: null });
    expect((await mona.workspace.me()).session?.tableNo).toBeNull();
  });

  it("refuses table numbers outside 1..count, on rooms, and without a session", async () => {
    const api = callerFor(await makeUser());
    for (const bad of [0, 28, -3]) expect(await outcome(api.workspace.openSession({ spaceCode: "floor1", tableNo: bad }))).toBe("invalid_table");
    expect(await outcome(api.workspace.openSession({ spaceCode: "room_small", tableNo: 3 }))).toBe("invalid_table"); // classrooms have no tables
    expect(await outcome(api.workspace.setTable({ tableNo: 3 }))).toBe("no_active_session");
    await api.workspace.openSession({ spaceCode: "room_small" });
    expect(await outcome(api.workspace.setTable({ tableNo: 3 }))).toBe("invalid_table");
  });

  it("reception can seat a customer at a table, and the owner can change the number of tables", async () => {
    const customer = await makeUser();
    const api = callerFor(customer);
    const { checkinCode } = await api.workspace.me();
    const desk = callerFor(await makeUser("reception"));
    const { checkinId } = await desk.workspace.staff.customer({ code: checkinCode });
    await desk.workspace.staff.openSessionFor({ checkinId, spaceCode: "floor2", tableNo: 27 });
    expect((await api.workspace.me()).session?.tableNo).toBe(27);

    const owner = callerFor(await makeUser("owner"));
    expect(await outcome(api.workspace.setTable({ tableNo: 30 }))).toBe("invalid_table");
    await owner.workspace.admin.setTableCount({ count: 30 });
    expect(await outcome(api.workspace.setTable({ tableNo: 30 }))).toBe("ok");
    expect(await outcome(owner.workspace.admin.setTableCount({ count: 0 }))).toBe("invalid_table");
    expect((await api.workspace.catalog()).tables.count).toBe(30);
  });
});
