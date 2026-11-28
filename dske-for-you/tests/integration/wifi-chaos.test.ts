import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";

import { workspaceSessions, workspaceWifiCodes } from "../../drizzle/schema";
import { rotateRouterKey, setWifiEnabled } from "../../server/wifi/admin";
import { routerSync } from "../../server/wifi/sync";
import { clock, requireDb } from "../../server/workspace/core";
import { customerLimiter } from "../../server/workspace/rate-limit";
import { autoCloseAt } from "../../server/workspace/sessions";
import { LIMIT_SLACK_SECONDS } from "../../shared/wifi/protocol";
import { advance, callerFor, describeDb, makeUser, outcome, resetDb } from "../helpers/integration";
import { RouterSim, type Transport } from "../helpers/router-sim";

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describeDb("internet control chaos (seeded random events, invariants checked after every good sync)", () => {
  it.each([20261128, 7, 424242])("seed %i: access matches sessions after each sync, stays bounded offline, and closing clears it", async (seed) => {
    await resetDb();
    const owner = await makeUser("owner");
    const { key } = await rotateRouterKey(owner, "https://api.dske.example");
    await setWifiEnabled(owner, true);
    const router = new RouterSim();
    const link = { up: true };
    const transport: Transport = async (body) => { if (!link.up) throw new Error("ECONNREFUSED"); return routerSync(body, key); };
    const pass = (minutes: number) => { advance(minutes); router.tick(minutes * 60); };
    const apis = await Promise.all(Array.from({ length: 6 }, async () => callerFor(await makeUser())));
    const rand = seeded(seed);
    const db = await requireDb();
    const violations: string[] = [];

    for (let step = 0; step < 400; step++) {
      if (step % 40 === 0) customerLimiter.reset();
      const r = rand();
      const api = apis[Math.floor(rand() * apis.length)];
      if (r < 0.18) await outcome(api.workspace.openSession({ spaceCode: rand() < 0.5 ? "floor1" : "floor2" }));
      else if (r < 0.3) await outcome(api.workspace.closeSession());
      else if (r < 0.44) { const me = await api.workspace.me(); if (me.wifi) router.login(me.wifi.code); }
      else if (r < 0.52) link.up = !link.up;
      else if (r < 0.55) router.reboot();
      else if (r < 0.75) pass(1 + Math.floor(rand() * 8));
      else if ((await router.sync(transport)) === "applied") {
        const now = clock.now();
        const live = await db.select({ code: workspaceWifiCodes.code, session: workspaceSessions }).from(workspaceWifiCodes)
          .innerJoin(workspaceSessions, eq(workspaceSessions.id, workspaceWifiCodes.sessionId)).where(and(eq(workspaceSessions.status, "active")));
        const want = new Set(live.map((l) => l.code));
        const have = new Set([...router.users.values()].filter((u) => u.kind === "s").map((u) => u.code));
        for (const code of want) if (!have.has(code)) violations.push(`step ${step}: seated customer ${code} has no internet after a good sync`);
        for (const code of have) if (!want.has(code)) violations.push(`step ${step}: ${code} kept internet without a session after a good sync`);
        for (const { code, session } of live) {
          const u = router.users.get(code);
          const left = (autoCloseAt(session).at.getTime() - now.getTime()) / 1000;
          if (u && u.limit - u.uptime > Math.max(60, left) + LIMIT_SLACK_SECONDS) violations.push(`step ${step}: ${code} could stay online past its session's auto-close`);
        }
      }
      for (const code of router.active) { const u = router.users.get(code); if (!u || u.uptime >= u.limit) violations.push(`step ${step}: ${code} online without a valid user`); }
    }

    // Night falls with the API unreachable: the router's own guard still clears every session user.
    link.up = false;
    const toClosingGuard = Math.ceil((new Date("2026-11-26T21:05:00Z").getTime() - clock.now().getTime()) / 60_000);
    if (toClosingGuard > 0) pass(toClosingGuard);
    router.closingGuard();
    expect([...router.users.values()].filter((u) => u.kind === "s")).toEqual([]);
    expect(router.active.size).toBe(0);
    expect(violations).toEqual([]);
    expect(router.applied).toBeGreaterThan(20);
    expect(router.unreachable).toBeGreaterThan(5);
  });
});
