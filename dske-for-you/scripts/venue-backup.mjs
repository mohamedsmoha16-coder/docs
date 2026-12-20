#!/usr/bin/env node
// Venue backup: a full, consistent SQL dump of the database in DATABASE_URL, gzip-compressed, newest N kept.
//   pnpm venue:backup                     → backups/dske-YYYY-MM-DD-HHMM.sql.gz (keeps 30)
//   BACKUP_DIR=D:\dske-backups BACKUP_KEEP=60 pnpm venue:backup
// Needs mysqldump (MySQL) or mariadb-dump (MariaDB) on PATH. Restore: gunzip the file, then `mysql dske < file.sql`.
// The password goes through MYSQL_PWD (not the command line), and a dump that fails half-way never replaces a good one.
import "dotenv/config";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

const fail = (message) => { console.error(`venue:backup: ${message}`); process.exit(1); };
let url;
try { url = new URL(process.env.DATABASE_URL ?? ""); } catch { fail("DATABASE_URL is missing or invalid (.env)"); }
const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
if (!database) fail("DATABASE_URL has no database name");
const tool = ["mysqldump", "mariadb-dump"].find((t) => spawnSync(t, ["--version"], { stdio: "ignore" }).status === 0);
if (!tool) fail("mysqldump / mariadb-dump not found on PATH (it comes with MySQL and MariaDB)");

const dir = path.resolve(process.env.BACKUP_DIR ?? "backups");
const keep = Math.max(1, Number(process.env.BACKUP_KEEP ?? 30) || 30);
mkdirSync(dir, { recursive: true });
const now = new Date(); // the venue computer's own clock (Cairo), so the file's date is the venue's day
const two = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
const file = path.join(dir, `dske-${stamp}.sql.gz`);
const partial = `${file}.partial`;

const child = spawn(tool, [
  `--host=${url.hostname}`, `--port=${url.port || 3306}`, `--user=${decodeURIComponent(url.username)}`,
  "--single-transaction", "--quick", "--routines", "--triggers", "--no-tablespaces", "--default-character-set=utf8mb4",
  database,
], { env: { ...process.env, MYSQL_PWD: decodeURIComponent(url.password) }, stdio: ["ignore", "pipe", "pipe"] });
let errors = "";
child.stderr.on("data", (d) => { errors += d; });
const exited = new Promise((resolve) => child.on("close", resolve));
try {
  await pipeline(child.stdout, createGzip({ level: 9 }), createWriteStream(partial));
} catch (error) {
  rmSync(partial, { force: true });
  fail(`writing ${partial} failed: ${error.message}`);
}
const code = await exited;
if (code !== 0) {
  rmSync(partial, { force: true });
  fail(`${tool} exited with ${code}: ${errors.trim().split("\n").pop() ?? ""}`);
}
renameSync(partial, file);

const old = readdirSync(dir).filter((f) => /^dske-\d{4}-\d{2}-\d{2}-\d{4}\.sql\.gz$/.test(f)).sort().reverse().slice(keep);
for (const f of old) rmSync(path.join(dir, f));
console.log(`venue:backup: ${file} (${(statSync(file).size / 1024).toFixed(0)} KB); kept the newest ${keep}${old.length ? `, removed ${old.length} older` : ""}`);
