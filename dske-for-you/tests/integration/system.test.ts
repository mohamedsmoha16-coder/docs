import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, expect, it } from "vitest";

import { runBackupNow } from "../../server/system/backup";
import { callerFor, describeDb, makeUser, outcome, resetDb } from "../helpers/integration";

describeDb("developer app: the venue server's system console (owner only)", () => {
  beforeEach(resetDb);

  it("reports the real server, database, session key, backups and log problems", async () => {
    const logs = mkdtempSync(path.join(tmpdir(), "dske-logs-"));
    const today = new Date().toISOString().slice(0, 10);
    writeFileSync(path.join(logs, `dske-${today}.log`), [
      // Real lines the server and its supervisor write (server/**, scripts/venue-run.mjs).
      "2026-11-30T08:00:00.000Z [api] server listening",
      "2026-11-30T08:00:01.000Z [router] HTTPS for the venue router on :3543",
      "2026-11-30T09:00:00.000Z [supervisor] server stopped (exit 1) — restarting in 1 s",
      "2026-11-30T09:10:00.000Z [sweeper] router stopped syncing - owner alerted",
      "2026-11-30T09:20:00.000Z [wifi] sync failed: ECONNRESET",
      "2026-11-30T09:30:00.000Z [sweeper] 1 day summary(ies), 0 alert(s) forwarded",
    ].join("\n"));
    process.env.VENUE_LOG_DIR = logs;
    try {
      const status = await callerFor(await makeUser("owner")).workspace.admin.systemStatus();
      expect(status.database.version).toMatch(/\d+\.\d+/);
      expect(status.server.node).toBe(process.version);
      expect(status.server.uptimeSeconds).toBeGreaterThanOrEqual(0);
      expect(["env", "database", "missing"]).toContain(status.security.sessionSecret);
      expect(status.backups).toEqual(expect.objectContaining({ count: expect.any(Number) }));
      expect(status.problems).toEqual([ // newest first; healthy lines are left out
        "2026-11-30T09:20:00.000Z [wifi] sync failed: ECONNRESET",
        "2026-11-30T09:10:00.000Z [sweeper] router stopped syncing - owner alerted",
        "2026-11-30T09:00:00.000Z [supervisor] server stopped (exit 1) — restarting in 1 s",
      ]);
    } finally {
      delete process.env.VENUE_LOG_DIR;
    }
  });

  it("belongs to the owner alone: an admin, the desk and customers are refused", async () => {
    expect(await outcome(callerFor(await makeUser("admin")).workspace.admin.systemStatus())).toBe("owner_only");
    expect(await outcome(callerFor(await makeUser("admin")).workspace.admin.runBackup())).toBe("owner_only");
    expect(await outcome(callerFor(await makeUser("reception")).workspace.admin.systemStatus())).not.toBe("ok");
    expect(await outcome(callerFor(await makeUser()).workspace.admin.systemStatus())).not.toBe("ok");
  });
});

it("Back up now runs the backup script once at a time and returns what it printed", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dske-backup-"));
  const ok = path.join(dir, "ok.mjs");
  writeFileSync(ok, "await new Promise((r) => setTimeout(r, 300)); console.log('wrote backups/dske-test.sql.gz (1 kB)');\n");
  const bad = path.join(dir, "bad.mjs");
  writeFileSync(bad, "console.error('venue:backup: mysqldump / mariadb-dump not found on PATH'); process.exit(1);\n");

  const first = runBackupNow(ok);
  await expect(runBackupNow(ok)).rejects.toThrow("backup_running");
  expect(await first).toEqual({ ok: true, output: "wrote backups/dske-test.sql.gz (1 kB)" });
  expect(await runBackupNow(bad)).toEqual({ ok: false, output: "venue:backup: mysqldump / mariadb-dump not found on PATH" });
});
