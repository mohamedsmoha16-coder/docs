#!/usr/bin/env node
// Venue server supervisor (`pnpm venue:start`): keeps the API running on the venue PC without anyone watching it.
// - Restarts the server when it exits or crashes (waits 1 s, 2 s, 4 s … 30 s; back to 1 s after a healthy minute).
// - Restarts it when /api/health stops answering 3 times in a row (a frozen process that never exits).
// - Writes everything to logs/dske-YYYY-MM-DD.log (one file per venue day, the newest 14 kept).
// - Ctrl+C or a service stop: stops the server cleanly, then exits.
import "dotenv/config";
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const entry = process.env.VENUE_ENTRY ?? "dist/index.mjs";
const port = Number(process.env.PORT || 3000);
const logDir = path.resolve(process.env.VENUE_LOG_DIR ?? "logs");
const keepDays = Math.max(1, Number(process.env.VENUE_LOG_DAYS ?? 14) || 14);
const healthEvery = Number(process.env.VENUE_HEALTH_MS ?? 20_000);
const backoffBase = Number(process.env.VENUE_BACKOFF_MS ?? 1000);
const healthTimeout = Number(process.env.VENUE_HEALTH_TIMEOUT_MS ?? 5000);
const HEALTH_MISSES = 3;
const HEALTHY_RUN_MS = Math.max(60_000, healthEvery * 3);

const two = (n) => String(n).padStart(2, "0");
const day = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
mkdirSync(logDir, { recursive: true });
function prune() {
  const files = readdirSync(logDir).filter((f) => /^dske-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().reverse();
  for (const f of files.slice(keepDays)) rmSync(path.join(logDir, f), { force: true });
}
function log(line) {
  const text = `${new Date().toISOString()} ${line}\n`;
  appendFileSync(path.join(logDir, `dske-${day()}.log`), text);
  process.stdout.write(text);
}

let child = null;
let stopping = false;
let attempt = 0;
let healthTimer = null;

function start() {
  const startedAt = Date.now();
  child = spawn(process.execPath, [entry], { env: { ...process.env, NODE_ENV: process.env.NODE_ENV ?? "production" }, stdio: ["ignore", "pipe", "pipe"] });
  log(`[supervisor] server started (pid ${child.pid})`);
  for (const stream of [child.stdout, child.stderr]) {
    let rest = "";
    stream.on("data", (chunk) => {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) if (l.trim()) log(l);
    });
  }
  let misses = 0;
  healthTimer = setInterval(async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(healthTimeout) });
      misses = res.ok ? 0 : misses + 1;
    } catch {
      misses += 1;
    }
    if (misses >= HEALTH_MISSES && child && !stopping) {
      log(`[supervisor] /api/health did not answer ${HEALTH_MISSES} times — restarting the server`);
      misses = 0;
      stopChild();
    }
  }, healthEvery);
  child.on("exit", (code, signal) => {
    clearInterval(healthTimer);
    child = null;
    if (stopping) return;
    if (Date.now() - startedAt > HEALTHY_RUN_MS) attempt = 0;
    const wait = Math.min(30_000, backoffBase * 2 ** attempt);
    attempt += 1;
    prune();
    log(`[supervisor] server stopped (${signal ?? `exit ${code}`}) — restarting in ${Math.round(wait / 100) / 10} s`);
    setTimeout(() => { if (!stopping) start(); }, wait);
  });
}

function stopChild() {
  const c = child;
  if (!c) return;
  c.kill("SIGTERM");
  setTimeout(() => { if (child === c) c.kill("SIGKILL"); }, 5000).unref();
}

function shutdown(why) {
  if (stopping) return;
  stopping = true;
  clearInterval(healthTimer);
  log(`[supervisor] ${why}: stopping the server`);
  if (!child) process.exit(0);
  child.once("exit", () => process.exit(0));
  stopChild();
}
process.on("SIGINT", () => shutdown("Ctrl+C"));
process.on("SIGTERM", () => shutdown("stop requested"));

log(`[supervisor] keeping ${entry} running on port ${port}; logs in ${logDir} (newest ${keepDays} days)`);
prune(); // after today's file exists, so exactly the newest keepDays days remain
start();
