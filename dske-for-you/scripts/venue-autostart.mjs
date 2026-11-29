#!/usr/bin/env node
// Start the venue server with the computer and back up the database every night — no admin rights needed.
//   pnpm venue:autostart              set it up        pnpm venue:autostart --remove   undo it
//   pnpm venue:autostart --dry-run    show what would be done, change nothing
// Windows: a "Dske Server" file in the user's Startup folder (runs `pnpm venue:start` at sign-in) and a daily
//          "Dske Backup" task at 23:30 (schtasks). Linux: systemd user units dske.service + dske-backup.timer.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const dir = process.cwd();
const platform = process.env.VENUE_PLATFORM ?? process.platform; // overridable for tests
const dryRun = process.argv.includes("--dry-run");
const remove = process.argv.includes("--remove");
const BACKUP_AT = process.env.VENUE_BACKUP_AT ?? "23:30";
const done = [];

function write(file, text) {
  done.push(`${remove ? "remove" : "write"} ${file}`);
  if (dryRun) { if (!remove) done.push(text.replace(/^/gm, "    ")); return; }
  if (remove) { rmSync(file, { force: true }); return; }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}
function run(cmd, args) {
  done.push(`run ${cmd} ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}`);
  if (dryRun) return;
  try { execFileSync(cmd, args, { stdio: "inherit" }); } catch (error) { done.push(`  (failed: ${error.message.split("\n")[0]})`); }
}

if (platform === "win32") {
  const startup = path.join(process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
  write(path.join(startup, "Dske Server.cmd"), `@echo off\r\nrem Starts the Dske venue server at sign-in (pnpm venue:autostart --remove to undo).\r\ncd /d "${dir}"\r\nstart "Dske Server" /min cmd /c "pnpm venue:start"\r\n`);
  if (remove) run("schtasks", ["/Delete", "/F", "/TN", "Dske Backup"]);
  else run("schtasks", ["/Create", "/F", "/SC", "DAILY", "/ST", BACKUP_AT, "/TN", "Dske Backup", "/TR", `cmd /c cd /d "${dir}" && pnpm venue:backup`]);
} else if (platform === "linux") {
  const units = path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "systemd", "user");
  write(path.join(units, "dske.service"), `[Unit]\nDescription=Dske venue server\nAfter=network-online.target\n\n[Service]\nWorkingDirectory=${dir}\nExecStart=/usr/bin/env pnpm venue:start\nRestart=always\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n`);
  write(path.join(units, "dske-backup.service"), `[Unit]\nDescription=Dske nightly database backup\n\n[Service]\nType=oneshot\nWorkingDirectory=${dir}\nExecStart=/usr/bin/env pnpm venue:backup\n`);
  write(path.join(units, "dske-backup.timer"), `[Unit]\nDescription=Dske nightly database backup\n\n[Timer]\nOnCalendar=*-*-* ${BACKUP_AT}:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`);
  const systemctl = existsSync("/usr/bin/systemctl") || existsSync("/bin/systemctl");
  if (systemctl) {
    run("systemctl", ["--user", "daemon-reload"]);
    run("systemctl", ["--user", remove ? "disable" : "enable", "--now", "dske.service", "dske-backup.timer"]);
  } else done.push("systemctl not found: enable the units with your init system");
  if (!remove) done.push(`to start before anyone signs in: sudo loginctl enable-linger ${process.env.USER ?? "<user>"}`);
} else {
  console.error(`venue:autostart: ${platform} is not supported (Windows and Linux are)`);
  process.exit(1);
}

console.log([`venue:autostart (${platform}${dryRun ? ", dry run: nothing changed" : ""}${remove ? ", remove" : ""})`, ...done].join("\n"));
