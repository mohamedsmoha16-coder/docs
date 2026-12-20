#!/usr/bin/env node
// Fails when a built APK asks for anything its app does not use (run by build-apk.sh after every build).
//   node scripts/android/check-permissions.mjs <apk> <customer|desk|owner|dev>
// Customers' phones get the bare minimum; the staff apps add the background order alerts (foreground service,
// notifications, wake lock) and the desk's QR camera.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const COMMON = ["INTERNET", "ACCESS_NETWORK_STATE", "VIBRATE", "MODIFY_AUDIO_SETTINGS"];
const STAFF = [...COMMON, "CAMERA", "POST_NOTIFICATIONS", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_SPECIAL_USE", "WAKE_LOCK"];
export const ALLOWED = { customer: COMMON, desk: STAFF, owner: STAFF, dev: COMMON };

/** Android permissions an APK asks for (its own package-internal permission excluded), from `aapt2 dump permissions`. */
export function parsePermissions(dump) {
  const pkg = /^package: (\S+)/m.exec(dump)?.[1] ?? "";
  return [...dump.matchAll(/^uses-permission: name='([^']+)'/gm)]
    .map((m) => m[1])
    .filter((name) => !name.startsWith(`${pkg}.`))
    .map((name) => name.replace(/^android\.permission\./, ""));
}

export function unexpected(perms, variant) {
  const allowed = ALLOWED[variant];
  if (!allowed) throw new Error(`unknown variant "${variant}"`);
  return perms.filter((p) => !allowed.includes(p));
}

function aapt2() {
  const tools = path.join(process.env.ANDROID_HOME ?? "/opt/android-sdk", "build-tools");
  const latest = readdirSync(tools).sort().pop();
  return path.join(tools, latest, "aapt2");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [apk, variant] = process.argv.slice(2);
  if (!apk || !variant) { console.error("usage: check-permissions.mjs <apk> <customer|desk|owner|dev>"); process.exit(2); }
  const perms = parsePermissions(execFileSync(aapt2(), ["dump", "permissions", apk], { encoding: "utf8" }));
  const extra = unexpected(perms, variant);
  console.log(`permissions (${variant}): ${perms.join(", ")}`);
  if (extra.length) { console.error(`NOT ALLOWED for the ${variant} app: ${extra.join(", ")}`); process.exit(1); }
}
