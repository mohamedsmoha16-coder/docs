import { describe, expect, it } from "vitest";

import { routerScript } from "@/server/wifi/router-script";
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
});
