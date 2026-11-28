import { createServer } from "node:http";
import express from "express";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";

import { workspaceAlerts } from "../../drizzle/schema";
import { rotateRouterKey, setWifiEnabled, wifiStatus } from "../../server/wifi/admin";
import { createEmergencyCodes, revokeEmergencyCode } from "../../server/wifi/codes";
import { registerWifiRoutes } from "../../server/wifi/http";
import { checkRouterHeartbeat, routerSync } from "../../server/wifi/sync";
import { requireDb } from "../../server/workspace/core";
import { advance, callerFor, describeDb, makeUser, outcome, resetDb, setNow } from "../helpers/integration";
import { RouterSim, type Transport } from "../helpers/router-sim";

async function venue() {
  const owner = await makeUser("owner");
  const { key } = await rotateRouterKey(owner, "https://api.dske.example");
  await setWifiEnabled(owner, true);
  const router = new RouterSim();
  const link = { up: true };
  const transport: Transport = async (body) => { if (!link.up) throw new Error("ECONNREFUSED"); return routerSync(body, key); };
  /** Server clock and router uptime move together. */
  const pass = (minutes: number) => { advance(minutes); router.tick(minutes * 60); };
  return { owner, key, router, link, transport, pass };
}
const alerts = async (kind: string) => (await (await requireDb()).select().from(workspaceAlerts).where(eq(workspaceAlerts.kind, kind))).length;

describeDb("internet control: router-native hotspot synced with the API (real DB + simulated MikroTik)", () => {
  beforeEach(resetDb);

  it("gives internet within one sync of starting a session and cuts it within one sync of ending", async () => {
    const { router, transport, pass } = await venue();
    const api = callerFor(await makeUser());
    expect((await api.workspace.me()).wifi).toBeNull(); // not seated: no code
    await api.workspace.openSession({ spaceCode: "floor1" });
    const code = (await api.workspace.me()).wifi!.code;
    expect(router.login(code)).toBe(false);
    expect(await router.sync(transport)).toBe("applied");
    expect(router.login(code)).toBe(true);
    expect(router.users.get(code)?.limit).toBe(11 * 3600); // 12:00 → 23:00 Cairo
    pass(30);
    await api.workspace.closeSession();
    expect(await router.sync(transport)).toBe("applied");
    expect(router.online(code)).toBe(false);
    expect(router.users.size).toBe(0);
  });

  it("keeps seated customers online while the API is down, but never past their limit or the closing guard", async () => {
    const { router, link, transport, pass } = await venue();
    const a = callerFor(await makeUser());
    const b = callerFor(await makeUser());
    for (const api of [a, b]) await api.workspace.openSession({ spaceCode: "floor1" });
    await router.sync(transport);
    const [codeA, codeB] = [(await a.workspace.me()).wifi!.code, (await b.workspace.me()).wifi!.code];
    router.login(codeA); router.login(codeB);
    link.up = false;
    pass(120);
    expect(await router.sync(transport)).toBe("unreachable");
    expect(router.online(codeA) && router.online(codeB)).toBe(true); // nobody loses paid time
    await a.workspace.closeSession(); // the app still works; only the router cannot reach the API
    expect(router.online(codeA)).toBe(true); // bounded leak until the next good sync or the limit
    pass(9 * 60);
    expect(router.online(codeB)).toBe(false); // limit reached at 23:00 Cairo without any API
    expect(router.login(codeB)).toBe(false);
    router.closingGuard();
    expect(router.users.size).toBe(0);
    link.up = true;
    expect(await router.sync(transport)).toBe("applied");
    expect(router.users.size).toBe(0); // B's session was auto-closed at closing time
  });

  it("follows the wall clock for idle devices and converges after a reboot or a factory reset", async () => {
    const { router, transport, pass } = await venue();
    const api = callerFor(await makeUser());
    await api.workspace.openSession({ spaceCode: "floor2" });
    await router.sync(transport);
    const code = (await api.workspace.me()).wifi!.code;
    pass(60); // device never connected: uptime 0, one hour less left
    await router.sync(transport);
    expect(router.users.get(code)?.limit).toBe(10 * 3600);
    router.login(code);
    router.reboot();
    expect(router.online(code)).toBe(false);
    expect(router.login(code)).toBe(true); // users are router configuration: they survive a reboot
    router.factoryReset();
    expect(router.login(code)).toBe(false);
    expect(await router.sync(transport)).toBe("applied");
    expect(router.login(code)).toBe(true);
  });

  it("refuses wrong or rotated keys and bad reports, and changes nothing while control is off", async () => {
    const { owner, key, router, transport } = await venue();
    const api = callerFor(await makeUser());
    await api.workspace.openSession({ spaceCode: "floor1" });
    expect(await router.sync(async (body) => routerSync(body, "wrong-key"))).toBe("unreachable");
    expect((await routerSync("HELLO", key)).status).toBe(400);
    await router.sync(transport);
    expect(router.users.size).toBe(1);
    const fresh = await rotateRouterKey(owner, "https://api.dske.example");
    expect(await router.sync(transport)).toBe("unreachable"); // the old key stops at once
    expect(await router.sync(async (body) => routerSync(body, fresh.key))).toBe("applied");
    await setWifiEnabled(owner, false);
    await api.workspace.closeSession();
    expect(await router.sync(async (body) => routerSync(body, fresh.key))).toBe("rejected"); // "off": router keeps what it has
    expect(router.users.size).toBe(1);
    expect(await outcome(callerFor(await makeUser("admin")).workspace.admin.wifiEnable({ on: true }))).toBe("owner_only");
  });

  it("emergency codes work with the API down, are reported once when used, expire, and can be revoked", async () => {
    const { owner, router, link, transport, pass } = await venue();
    const { codes } = await createEmergencyCodes(owner, 2, 60);
    await router.sync(transport);
    expect([...router.users.values()].map((u) => [u.kind, u.limit])).toEqual([["e", 3600], ["e", 3600]]);
    link.up = false;
    expect(router.login(codes[0])).toBe(true);
    pass(30);
    router.closingGuard(); // never removes emergency codes
    expect(router.users.size).toBe(2);
    link.up = true;
    await router.sync(transport);
    await router.sync(transport);
    expect(await alerts("emergency_code_used")).toBe(1);
    pass(31);
    expect(router.online(codes[0])).toBe(false);
    await router.sync(transport);
    expect(router.users.has(codes[0])).toBe(false);
    expect((await wifiStatus()).emergency.map((e) => e.code)).toEqual([codes[1]]);
    const id = (await wifiStatus()).emergency[0].id;
    await revokeEmergencyCode(owner, id);
    await router.sync(transport);
    expect(router.users.size).toBe(0);
  });

  it("alerts once when the router goes silent during opening hours and once when it is back", async () => {
    const { router, transport } = await venue();
    await router.sync(transport);
    advance(3);
    expect(await checkRouterHeartbeat()).toBe(true);
    expect(await checkRouterHeartbeat()).toBe(false);
    expect(await alerts("router_offline")).toBe(1);
    await router.sync(transport);
    expect(await alerts("router_online")).toBe(1);
    setNow("2026-11-26T22:30:00Z"); // 00:30 Cairo: closed, silence is expected
    expect(await checkRouterHeartbeat()).toBe(false);
  });

  it("serves the plain-text protocol over HTTP even when the router sends a form content type", async () => {
    const { key } = await venue();
    const app = express();
    registerWifiRoutes(app);
    app.use(express.urlencoded({ extended: true }));
    const server = createServer(app).listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const post = (k: string) => fetch(`http://127.0.0.1:${port}/api/wifi/sync`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Dske-Router-Key": k }, body: new RouterSim().report() });
      const ok = await post(key);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toMatch(/^DSKE\/1 ok \d+\nend\n$/);
      expect((await post("nope")).status).toBe(401);
      const login = await fetch(`http://127.0.0.1:${port}/api/wifi/login.html`);
      expect(login.status).toBe(200);
      expect(login.headers.get("content-type")).toMatch(/text\/html/);
      expect(await login.text()).toContain("$(link-login-only)");
    } finally {
      server.close();
    }
  });
});
