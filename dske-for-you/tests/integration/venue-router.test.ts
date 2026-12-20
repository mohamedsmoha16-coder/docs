import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { TrpcContext } from "../../server/_core/context";
import { appRouter } from "../../server/routers";
import { ensureVenueTls, setActiveVenueTls } from "../../server/wifi/venue-tls";
import { describeDb, makeUser, outcome, resetDb } from "../helpers/integration";

describeDb("router script on a venue PC: the PC's own address over HTTPS, with the venue CA", () => {
  const tls = ensureVenueTls({ dir: mkdtempSync(path.join(tmpdir(), "dske-venue-")), ips: ["127.0.0.1", "192.168.88.20"] });
  beforeEach(async () => {
    await resetDb();
    vi.stubEnv("PUBLIC_API_URL", "");
  });
  afterEach(() => {
    setActiveVenueTls(null);
    vi.unstubAllEnvs();
  });
  const rotate = async (host: string) => {
    const owner = await makeUser("owner");
    const req = { protocol: "http", headers: { host }, get: (name: string) => (name === "host" ? host : undefined) } as unknown as TrpcContext["req"];
    return appRouter.createCaller({ user: owner, req, res: {} as TrpcContext["res"] }).workspace.admin.wifiRotateKey();
  };

  it("the owner opened Admin at the PC's network address: the router calls that address on the venue HTTPS port", async () => {
    setActiveVenueTls(tls);
    const { script } = await rotate("192.168.88.20:3000");
    expect(script).toContain(':local url "https://192.168.88.20:3443/api/wifi/sync"');
    expect(script).toContain("/certificate import file-name=dske-venue-ca-");
    expect(script).toContain("/ip hotspot walled-garden ip add dst-host=192.168.88.20"); // the app on the PC, before login
  });

  it("opened as localhost: the PC's only network address is used; with several, the owner is asked to use one", async () => {
    setActiveVenueTls(tls);
    expect((await rotate("localhost:3000")).script).toContain("https://192.168.88.20:3443");
    setActiveVenueTls({ ...tls, ips: ["10.0.0.5", "127.0.0.1", "192.168.88.20"] });
    expect(await outcome(rotate("localhost:3000"))).toBe("router_address_unknown");
  });

  it("not a venue PC and not HTTPS: refused as before; a hosted server with PUBLIC_API_URL gets no venue CA", async () => {
    expect(await outcome(rotate("192.168.88.20:3000"))).toBe("api_url_not_https");
    vi.stubEnv("PUBLIC_API_URL", "https://api.dske.example");
    setActiveVenueTls(tls);
    const { script } = await rotate("192.168.88.20:3000");
    expect(script).toContain("https://api.dske.example/api/wifi/sync");
    expect(script).not.toContain("/certificate");
  });
});
