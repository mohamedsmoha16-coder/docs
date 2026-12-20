import { readdirSync, readFileSync, statSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";

import { ENV } from "../_core/env";
import { webAppDir } from "../_core/web-app";
import { activeVenueTls } from "../wifi/venue-tls";
import { wifiStatus } from "../wifi/admin";
import { requireDb } from "../workspace/core";

const startedAt = new Date();
// The server's own warning/error lines (console.warn/error in server/ and scripts/venue-run.mjs) and crashes.
const PROBLEM = /\b(warn(ing)?|error|fail(ed|s)?|refused|crash(ed)?|not started|stopped syncing|no session secret|unavailable|unreachable|cannot|did not answer)\b|\[supervisor\] server stopped/i;

const backupDir = () => path.resolve(process.env.BACKUP_DIR ?? "backups");
const logDir = () => path.resolve(process.env.VENUE_LOG_DIR ?? "logs");

/** Newest venue backup (scripts/venue-backup.mjs), how many are kept, and their total size. */
function backups() {
  try {
    const files = readdirSync(backupDir()).filter((f) => /^dske-.*\.sql\.gz$/.test(f)).map((f) => ({ f, s: statSync(path.join(backupDir(), f)) }))
      .sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
    return { count: files.length, totalBytes: files.reduce((n, x) => n + x.s.size, 0), latest: files[0] ? { name: files[0].f, at: files[0].s.mtime.toISOString(), bytes: files[0].s.size } : null };
  } catch {
    return { count: 0, totalBytes: 0, latest: null }; // no backup folder yet
  }
}

/** The last problems the server wrote to today's or yesterday's log (scripts/venue-run.mjs), newest first. */
function recentProblems(limit = 30) {
  try {
    const files = readdirSync(logDir()).filter((f) => /^dske-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().slice(-2);
    const lines = files.flatMap((f) => readFileSync(path.join(logDir(), f), "utf8").split("\n")).filter((l) => PROBLEM.test(l));
    return lines.slice(-limit).reverse().map((l) => l.slice(0, 300));
  } catch {
    return []; // not started through the supervisor: no log files
  }
}

/** Applied migrations vs the ones this code ships (drizzle/meta/_journal.json). */
async function migrations(db: Awaited<ReturnType<typeof requireDb>>) {
  let shipped = 0;
  try { shipped = (JSON.parse(readFileSync(path.resolve("drizzle/meta/_journal.json"), "utf8")) as { entries: unknown[] }).entries.length; } catch { /* not shipped with this build */ }
  try {
    const [rows] = (await db.execute(sql`SELECT COUNT(*) AS n FROM __drizzle_migrations`)) as unknown as [{ n: number }[]];
    return { applied: Number(rows[0]?.n ?? 0), shipped };
  } catch {
    return { applied: null, shipped }; // made with db:push (development), no migration table
  }
}

/** Everything the developer app shows about this venue server. Owner only (checked by the caller). */
export async function systemStatus() {
  const db = await requireDb();
  const [[versionRows], wifi, migrated] = await Promise.all([
    db.execute(sql`SELECT VERSION() AS v`) as unknown as Promise<[{ v: string }[]]>,
    wifiStatus(),
    migrations(db),
  ]);
  const tls = activeVenueTls();
  const memory = process.memoryUsage();
  return {
    server: {
      host: hostname(), node: process.version, platform: `${process.platform}-${process.arch}`, production: ENV.isProduction,
      startedAt: startedAt.toISOString(), uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(memory.rss / 1048576),
      webApp: webAppDir() !== null,
    },
    database: { version: versionRows[0]?.v ?? "unknown", migrations: migrated },
    security: { sessionSecret: process.env.JWT_SECRET ? ("env" as const) : ENV.cookieSecret ? ("database" as const) : ("missing" as const) },
    venueTls: tls ? { port: tls.port, addresses: tls.ips, caFingerprint: tls.caFingerprint.slice(0, 23) } : null,
    router: { enabled: wifi.enabled, configured: wifi.routerConfigured, lastSync: wifi.router?.lastSync ?? null, online: wifi.router?.online ?? false, version: wifi.router?.version ?? null },
    backups: backups(),
    problems: recentProblems(),
  };
}
