import { execFile } from "node:child_process";
import path from "node:path";

import { fail } from "../workspace/core";

let running = false;

/**
 * "Back up now" from the developer app: runs the same `pnpm venue:backup` script the nightly task runs, one at a time,
 * and returns what it printed (the file it wrote, or why it could not). Owner only (checked by the caller).
 */
export async function runBackupNow(script = path.resolve("scripts/venue-backup.mjs"), timeoutMs = 5 * 60_000) {
  if (running) fail("backup_running", "CONFLICT");
  running = true;
  try {
    return await new Promise<{ ok: boolean; output: string }>((resolve) => {
      execFile(process.execPath, [script], { timeout: timeoutMs, env: process.env }, (error, stdout, stderr) => {
        const output = `${stdout}${stderr}`.trim().split("\n").slice(-4).join("\n").slice(0, 600);
        resolve({ ok: !error, output: output || (error ? error.message : "") });
      });
    });
  } finally {
    running = false;
  }
}
