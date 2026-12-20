import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const fixture = path.resolve("tests/fixtures/fake-venue-server.mjs");
const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)); }); });
const running: ChildProcess[] = [];
afterEach(() => { for (const p of running.splice(0)) p.kill("SIGKILL"); });

async function supervise(mode: string, extra: Record<string, string> = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "dske-run-"));
  const port = await freePort();
  let out = "";
  const proc = spawn(process.execPath, ["scripts/venue-run.mjs"], {
    env: { ...process.env, PORT: String(port), VENUE_ENTRY: fixture, VENUE_LOG_DIR: path.join(dir, "logs"), VENUE_HEALTH_MS: "200", VENUE_HEALTH_TIMEOUT_MS: "150", VENUE_BACKOFF_MS: "100", FAKE_MODE: mode, FAKE_MARKER: path.join(dir, "started"), ...extra },
  });
  running.push(proc);
  proc.stdout!.on("data", (d) => (out += d));
  const until = async (re: RegExp, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (re.test(out)) return true;
    throw new Error(`timed out waiting for ${re} in:\n${out}`);
  };
  const healthy = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return true; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 50)); } return false; };
  return { proc, dir, port, until, healthy, output: () => out };
}

describe("venue server supervisor (pnpm venue:start)", () => {
  it("restarts the server after a crash", async () => {
    const run = await supervise("crash-first");
    await run.until(/server stopped \(exit 1\) — restarting in 0\.1 s/);
    await run.until(/fake server up \(later start\)/);
    expect(await run.healthy()).toBe(true);
  });

  it("restarts a frozen server that stays alive but stops answering /api/health", async () => {
    const run = await supervise("hang-first");
    await run.until(/fake freeze/);
    await run.until(/did not answer 3 times — restarting the server/);
    await run.until(/fake server up \(later start\)/);
    expect(await run.healthy()).toBe(true);
  });

  it("logs to one file per day and keeps only the newest days", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dske-logs-"));
    const logs = path.join(dir, "logs");
    mkdirSync(logs);
    for (let d = 1; d <= 20; d++) writeFileSync(path.join(logs, `dske-2026-01-${String(d).padStart(2, "0")}.log`), "old\n");
    const run = await supervise("ok", { VENUE_LOG_DIR: logs, VENUE_LOG_DAYS: "14" });
    await run.until(/fake server up/);
    const files = readdirSync(logs).sort();
    expect(files).toHaveLength(14);
    expect(files[0]).toBe("dske-2026-01-08.log"); // the oldest six are gone
    const today = files[files.length - 1];
    expect(readFileSync(path.join(logs, today), "utf8")).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z \[supervisor\] keeping/m);
  });

  it("stops the server and exits cleanly when asked to stop", async () => {
    const run = await supervise("ok");
    expect(await run.healthy()).toBe(true);
    const exited = new Promise<number | null>((resolve) => run.proc.once("exit", (code) => resolve(code)));
    run.proc.kill("SIGTERM");
    expect(await exited).toBe(0);
    await expect(fetch(`http://127.0.0.1:${run.port}/api/health`)).rejects.toThrow();
  });
});

describe("venue autostart (pnpm venue:autostart)", () => {
  const dry = (platform: string, ...args: string[]) =>
    execFileSync(process.execPath, ["scripts/venue-autostart.mjs", "--dry-run", ...args], { env: { ...process.env, VENUE_PLATFORM: platform, APPDATA: "C:\\Users\\owner\\AppData\\Roaming", XDG_CONFIG_HOME: "/home/owner/.config" }, encoding: "utf8" }) as string;

  it("Windows: a Startup-folder file starts the server at sign-in, and a daily task backs up at 23:30", () => {
    const out = dry("win32");
    expect(out).toContain("dry run: nothing changed");
    expect(out).toMatch(/write C:\\Users\\owner\\AppData\\Roaming[\\/]Microsoft[\\/]Windows[\\/]Start Menu[\\/]Programs[\\/]Startup[\\/]Dske Server\.cmd/);
    expect(out).toContain('start "Dske Server" /min cmd /c "pnpm venue:start"');
    expect(out).toMatch(/run schtasks \/Create \/F \/SC DAILY \/ST 23:30 \/TN "Dske Backup" \/TR "cmd \/c cd \/d .+ && pnpm venue:backup"/);
    expect(dry("win32", "--remove")).toContain('run schtasks /Delete /F /TN "Dske Backup"');
  });

  it("Linux: systemd user units restart the server and run the nightly backup", () => {
    const out = dry("linux");
    expect(out).toContain("write /home/owner/.config/systemd/user/dske.service");
    expect(out).toContain("ExecStart=/usr/bin/env pnpm venue:start");
    expect(out).toContain("Restart=always");
    expect(out).toContain("OnCalendar=*-*-* 23:30:00");
    expect(out).toContain("loginctl enable-linger");
  });
});
