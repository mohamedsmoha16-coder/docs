import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { hotspotLoggedInPage, hotspotLoginPage } from "@/server/wifi/login-page";
import { routerScript } from "@/server/wifi/router-script";
import { ensureVenueTls } from "@/server/wifi/venue-tls";
import { COMMAND_LINE_LENGTH, formatCommands, formatRouterReport, isWifiCode, parseCommands, parseRouterReport, type RouterCommand } from "@/shared/wifi/protocol";
import { RouterSim } from "./helpers/router-sim";

const commands: RouterCommand[] = [
  { op: "add", code: "ABCD2345", limit: 39600, kind: "s" },
  { op: "add", code: "EMRG7777", limit: 7200, kind: "e" },
  { op: "set", code: "ABCD2345", limit: 40000 },
  { op: "del", code: "ZZZZ9999" },
];

describe("router protocol", () => {
  it("writes fixed-width command lines that the RouterOS positional parser and the strict parser read the same way", () => {
    const reply = formatCommands(1_800_000_000, commands);
    const lines = reply.split("\n").slice(1, -2);
    expect(lines.every((l) => l.length === COMMAND_LINE_LENGTH)).toBe(true);
    expect(parseCommands(reply)).toEqual({ mode: "ok", commands });
    const router = new RouterSim();
    router.users.set("ZZZZ9999", { code: "ZZZZ9999", limit: 60, uptime: 0, kind: "s" });
    expect(router.apply(reply)).toBe(true);
    expect([...router.users.values()].map((u) => [u.code, u.limit, u.kind])).toEqual([["ABCD2345", 40000, "s"], ["EMRG7777", 7200, "e"]]);
  });

  it("applies nothing from a truncated, corrupted, denied or 'off' reply", () => {
    const reply = formatCommands(1, commands);
    for (const bad of [reply.slice(0, -4), reply.slice(0, 30), reply.replace("add ABCD2345", "rm  ABCD2345"), "DSKE/1 denied\nend\n", formatCommands(1, "off"), ""]) {
      expect(parseCommands(bad)?.mode === "ok" && bad === reply).toBe(false);
      const router = new RouterSim();
      router.apply(bad);
      expect(router.users.size, JSON.stringify(bad.slice(0, 40))).toBe(0);
    }
  });

  it("parses router reports tolerantly: bad lines are skipped, duplicates ignored, wrong header refused", () => {
    const text = formatRouterReport({ id: "gw", version: "7.16", users: [{ code: "ABCD2345", uptime: 120, online: true, limit: 3600 }] }) + "\nu ABCD2345 999 0 1\nu not-a-code 1 1 1\nu EMRG7777 -5 1 1\ngarbage line\n";
    expect(parseRouterReport(text)).toEqual({ id: "gw", version: "7.16", users: [{ code: "ABCD2345", uptime: 120, online: true, limit: 3600 }] });
    expect(parseRouterReport("HELLO\nu ABCD2345 1 1 1")).toBeNull();
  });

  it("only issues readable codes", () => {
    expect(isWifiCode("ABCD2345")).toBe(true);
    for (const bad of ["ABCD234", "ABCD23450", "ABCD0345", "abcd2345", "ABCDI345"]) expect(isWifiCode(bad)).toBe(false);
  });
});

describe("RouterOS script generator", () => {
  const key = "k".repeat(43);
  it("installs the sync and closing guard, applies only complete replies, and needs HTTPS", () => {
    const script = routerScript({ apiUrl: "https://api.dske.example/", routerKey: key });
    expect(script).toContain(':local url "https://api.dske.example/api/wifi/sync"');
    expect(script).toContain('[:pick $reply ($n - 4) $n] = "end\\n"');
    expect(script).toContain('(($n - 4 - $start) % 22) != 0'); // validates every line before applying any
    expect(script).toContain("check-certificate=yes-without-crl");
    expect(script).toContain("/system scheduler add name=dske-sync interval=15s");
    expect(script).toContain("/system scheduler add name=dske-closing interval=1d start-time=23:05:00");
    expect(script).not.toMatch(/:parse|\/system reset|\/file remove/); // never runs text from the API
    expect(() => routerScript({ apiUrl: "http://api.dske.example", routerKey: key })).toThrow();
    expect(() => routerScript({ apiUrl: "https://api.dske.example", routerKey: 'bad"key' })).toThrow();
  });

  it("sets up the hotspot: code login, one device per code, open path to the app, and the router downloads our pages", () => {
    const script = routerScript({ apiUrl: "https://api.dske.example", routerKey: key, openHosts: ["app.dske.example", "app.dske.example", "bad host;/system reset"] });
    expect(script).toContain("login-by=http-pap,cookie");
    expect(script).toContain("use-radius=no");
    expect(script).toContain("shared-users=1");
    const garden = script.split("\n").filter((l) => l.startsWith("/ip hotspot walled-garden add"));
    expect(garden).toEqual(["/ip hotspot walled-garden add dst-host=api.dske.example comment=\"dske\"", "/ip hotspot walled-garden add dst-host=app.dske.example comment=\"dske\""]); // de-duplicated, junk dropped
    expect(script.indexOf('walled-garden remove [find where comment="dske"]')).toBeLessThan(script.indexOf("walled-garden add")); // re-run safe
    expect(script).toContain('/tool fetch url="https://api.dske.example/api/wifi/login.html"');
    expect(script).not.toContain("/system reset");
    // RouterOS 7.16.2 (lab): "find where default=no" matches nothing; every hotspot server's own profile is targeted.
    expect(script.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n")).not.toMatch(/default=(no|yes)/);
    expect(script).toContain(":foreach h in=[/ip hotspot find] do={ /ip hotspot profile set");
  });
});

describe("router script on a venue PC (own certificate authority, no public domain)", () => {
  const key = "k".repeat(43);
  const tls = ensureVenueTls({ dir: mkdtempSync(path.join(tmpdir(), "dske-ca-")), ips: ["127.0.0.1", "192.168.88.20"] });
  const cn = /CN=(Dske Venue CA [0-9a-f]{6})/.exec(new (require("node:crypto").X509Certificate)(tls.caPem).subject)![1];

  it("installs the venue CA from inside the script, once, and keeps certificate checking on", () => {
    const script = routerScript({ apiUrl: "https://192.168.88.20:3443", routerKey: key, trustCaPem: tls.caPem });
    const add = script.split("\n").find((l) => l.includes("/file add name=dske-venue-ca-"))!;
    expect(add).toContain(`contents="-----BEGIN CERTIFICATE-----\\n`); // one script line; RouterOS turns \n into new lines
    for (const line of tls.caPem.trim().split(/\r?\n/)) expect(add).toContain(line); // forge writes \r\n; the script drops \r
    expect(add).not.toMatch(/\r/);
    expect(script).toContain(`:if ([:len [/certificate find where common-name="${cn}"]] = 0) do={`); // re-pasting is safe
    expect(script).toContain(`/certificate remove [find where common-name~"^Dske Venue CA" and common-name!="${cn}"]`); // a replaced PC's CA
    expect(script).toContain("check-certificate=yes-without-crl");
    expect(script.indexOf("/certificate import")).toBeLessThan(script.indexOf("/tool fetch")); // trusted before first use
    expect(script).not.toMatch(/:parse|\/system reset|\/file remove|check-certificate=no/);
  });

  it("refuses certificate text that could change the script, or a CA that is not ours", () => {
    const bad = [tls.caPem.replace("MII", 'M"II'), tls.caPem.replace("MII", "$MII"), "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n", tls.certPem.replace(/[\s\S]*/, tls.certPem)];
    for (const pem of bad) expect(() => routerScript({ apiUrl: "https://192.168.88.20:3443", routerKey: key, trustCaPem: pem })).toThrow();
    expect(routerScript({ apiUrl: "https://api.dske.example", routerKey: key })).not.toContain("/certificate"); // hosted: public CA
  });
});

describe("hotspot login pages", () => {
  it("post the code as username and password to the router, show its error, and load nothing from outside", () => {
    const page = hotspotLoginPage("https://app.dske.example");
    expect(page).toContain('action="$(link-login-only)"');
    expect(page).toMatch(/name="username"[\s\S]*name="password"/);
    expect(page).toContain("$(if error)");
    expect(page).toContain('href="https://app.dske.example"');
    expect(page).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import|url\(http/); // works before login
    expect(page).toMatch(/[\u0600-\u06FF]/);
    expect(Buffer.byteLength(page)).toBeLessThan(20_000);
    expect(page).not.toContain("maxlength"); // a length cap cut pasted codes ("ABCD-2345") before the clean-up ran
    expect(hotspotLoginPage()).not.toContain('class="alt" href=');
    expect(hotspotLoggedInPage()).toContain("$(link-redirect)");
  });
});

