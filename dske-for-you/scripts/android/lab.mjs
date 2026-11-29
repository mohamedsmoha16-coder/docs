#!/usr/bin/env node
// Android lab: installs a test APK on the emulator and drives the first-launch flow the way a customer would —
// server address screen → connect → home — reading the screen with uiautomator (no fixed coordinates).
// Needs: a running emulator (scripts/android/emulator.sh boots one), the API on 127.0.0.1:3000, and an x86_64 APK
// (ABIS=x86_64 pnpm android:apk customer). Usage: pnpm android:lab [apk]   Screenshots: dist/android/lab/
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const SDK = process.env.ANDROID_HOME ?? "/opt/android-sdk";
const ADB = join(SDK, "platform-tools/adb");
const OUT = "dist/android/lab";
const PKG = "space.manus.workspaceapp.t021972152125806";
const adb = (...args) => execFileSync(ADB, args, { encoding: "utf8", maxBuffer: 64 << 20 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` (${detail})`}`); ok ? pass++ : fail++; };

/** On-screen elements: text, accessibility label, class and centre point. */
function dump() {
  adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const xml = adb("exec-out", "cat", "/sdcard/ui.xml");
  return [...xml.matchAll(/<node [^>]*?text="([^"]*)"[^>]*?class="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].map(
    ([, text, cls, desc, x1, y1, x2, y2]) => ({ text, desc, cls, top: +y1, bottom: +y2, x: (+x1 + +x2) >> 1, y: (+y1 + +y2) >> 1 }),
  );
}
// A software-CPU emulator sometimes freezes its own System UI ("isn't responding"). That dialog belongs to Android,
// not to us: press "Wait" and look again. If our app is the one not responding, that is a real failure.
const frozen = [];
function screen() {
  for (let i = 0; i < 4; i++) {
    const els = dump();
    const anr = els.find((e) => /isn.t responding|لا يستجيب/.test(e.text));
    if (!anr) return els;
    if (/Dske/.test(anr.text)) frozen.push(anr.text);
    const wait = els.find((e) => /^(Wait|انتظار)$/.test(e.text));
    if (!wait) return els;
    adb("shell", "input", "tap", String(wait.x), String(wait.y));
    execFileSync("sleep", ["3"]);
  }
  return dump();
}
const find = (els, re) => els.find((e) => re.test(e.text) || re.test(e.desc));
async function waitFor(re, seconds = 120) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(3000)) {
    const els = screen();
    if (find(els, re)) return els;
  }
  return null;
}
function shot(name) {
  const png = execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 });
  writeFileSync(join(OUT, `${name}.png`), png);
  return png;
}
/** Leftmost/rightmost dark ("ink") pixel between two rows of a screenshot: where text really sits on the line. */
function inkSpan(png, top, bottom) {
  let pos = 8, w = 0, bpp = 4;
  const idat = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos), type = png.toString("ascii", pos + 4, pos + 8), data = png.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); bpp = data[9] === 6 ? 4 : 3; }
    if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const stride = w * bpp, raw = inflateSync(Buffer.concat(idat)), px = Buffer.alloc((bottom + 1) * stride);
  let left = w, right = -1;
  for (let y = 0; y <= bottom; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0, b = y ? px[(y - 1) * stride + x] : 0, c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
    if (y < top) continue;
    for (let x = 0; x < w; x++) {
      const i = y * stride + x * bpp;
      if (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < 90) { left = Math.min(left, x); right = Math.max(right, x); }
    }
  }
  return { left, right, width: w };
}
/** Top of the on-screen keyboard in pixels, or null when it is hidden. */
function keyboardTop() {
  // The keyboard window spans the screen; its visible part starts at frame top + the content inset it reports.
  const ime = adb("shell", "dumpsys", "window", "InputMethod");
  if (!/mHasSurface=true/.test(ime) || /mViewVisibility=0x8/.test(ime)) return null;
  const frame = ime.match(/mFrame=\[\d+,(\d+)\]/);
  const inset = ime.match(/mGivenContentInsets=\[\d+,(\d+)\]/);
  return frame && inset ? +frame[1] + +inset[1] : null;
}

const apk = process.argv[2] ?? readdirSync("dist/android").filter((f) => f.endsWith(".apk")).map((f) => join("dist/android", f))
  .filter((f) => /lib\/x86_64\//.test(execFileSync("unzip", ["-l", f], { encoding: "utf8" }))).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!apk) { console.log("No x86_64 APK in dist/android (build one: ABIS=x86_64 pnpm android:apk customer)"); process.exit(2); }
try { await fetch("http://127.0.0.1:3000/api/health").then((r) => { if (!r.ok) throw new Error(); }); } catch { console.log("API not running on :3000"); process.exit(2); }
if (!/\tdevice/.test(adb("devices"))) { console.log("No emulator running (bash scripts/android/emulator.sh)"); process.exit(2); }
mkdirSync(OUT, { recursive: true });
console.log(`APK: ${apk}`);

adb("install", "-r", apk);
adb("shell", "pm", "clear", PKG);
adb("logcat", "-c");
adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
let els = await waitFor(/عنوان السيرفر|Server address/, 180);
check("first launch asks for the server address", !!els);
if (!els) { shot("01-launch"); process.exit(1); }
const title = els.find((e) => /عنوان السيرفر/.test(e.text) && e.top < 300);
const ink = title ? inkSpan(shot("01-server-setup"), title.top, title.bottom) : null;
check("Arabic title starts on the right (RTL)", !!ink && ink.right > ink.width * 0.85 && ink.left > ink.width * 0.3, ink ? `text spans x=${ink.left}..${ink.right} of ${ink.width}` : "no title");

const field = els.find((e) => /EditText/.test(e.cls));
adb("shell", "input", "tap", String(field.x), String(field.y));
await sleep(4000);
const kb = keyboardTop();
els = screen();
const focused = els.find((e) => /EditText/.test(e.cls));
check("the keyboard does not cover the address field", kb === null || (focused && focused.bottom <= kb), `field bottom=${focused?.bottom} keyboard top=${kb}`);
shot("02-keyboard");
adb("shell", "input", "text", "10.0.2.2:3000");
adb("shell", "input", "keyevent", "66"); // the keyboard's "go" key: the connect button can sit under the keyboard

els = await waitFor(/الرئيسية|Home/, 120);
check("the keyboard's go key connects and the app opens on the home tabs", !!els);
await sleep(8000);
els = screen();
shot("03-home");
check("the home screen loads without an error card", !find(els, /حصلت مشكلة|Something went wrong/));
const failures = adb("logcat", "-d", "-s", "ReactNativeJS:W").split("\n").filter((l) => l.includes("[api]"));
check("no API call failed on the phone", failures.length === 0, failures.slice(0, 3).join(" | "));
check("the price list from the server is shown", !!find(els, /\d+ ج|EGP \d/)); // \b is ASCII-only in JS: never after Arabic

// A new customer signs up with a venue account (mobile number + password) and lands on the signed-in home.
// A missing element is a failed check (and the lab goes on to its summary), never a crash of the lab itself.
const tap = (el, what = "the next button") => { if (!el) { check(`found ${what} on screen`, false); return false; } adb("shell", "input", "tap", String(el.x), String(el.y)); return true; };
const type = (text) => adb("shell", "input", "text", text.replace(/ /g, "%s"));
const phone = `0109${String(Date.now()).slice(-7)}`;
tap(find(els ?? [], /^تسجيل الدخول$|^Sign in$/), "the sign-in button");
els = await waitFor(/حساب جديد|New account/, 60);
check("sign-in opens the venue account screen", !!els);
tap(find(els ?? [], /حساب جديد|New account/), "the new-account tab");
await sleep(2500);
// Fields move when the keyboard opens (the screen scrolls), so each one is found again with the keyboard closed.
const hideKeyboard = async () => { if (keyboardTop() !== null) { adb("shell", "input", "keyevent", "4"); await sleep(1500); } };
for (const [index, value] of [[0, "Lab Customer"], [1, phone], [2, "lab-pass-2026"]]) {
  await hideKeyboard();
  const field = screen().filter((e) => /EditText/.test(e.cls)).sort((a, b) => a.top - b.top)[index]; // name, mobile, password
  tap(field, `sign-up field ${index + 1}`);
  await sleep(1500);
  type(value);
}
const typed = screen().filter((e) => /EditText/.test(e.cls)).sort((a, b) => a.top - b.top).map((e) => e.text);
check("each sign-up field holds its own value", typed[0] === "Lab Customer" && typed[1] === phone, JSON.stringify(typed));
shot("04-sign-up");
adb("shell", "input", "keyevent", "66"); // "go" on the password field submits
els = await waitFor(/أهلاً Lab|Hello Lab/, 90);
shot("05-signed-in");
check("the new account is signed in and greeted on the home screen", !!els);
check("signing up made no failed API call", !adb("logcat", "-d", "-s", "ReactNativeJS:W").includes("[api]"));

// The Account tab shows which build is on the phone.
tap(find(screen(), /^حسابي$|^Account$/), "the Account tab");
await sleep(4000);
for (let i = 0; i < 6; i++) { adb("shell", "input", "swipe", "360", "1000", "360", "250", "300"); await sleep(700); } // to the bottom
els = await waitFor(/رقم البناء|build \d/, 60);
check("Account shows the version and build number", !!els && !!find(els, /رقم البناء \d+|build \d+/));
shot("06-account-version");

// An update (the same app installed over itself, as Android does with a newer APK) keeps the phone's data:
// it opens signed in, without asking for the server address again.
adb("install", "-r", apk);
adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
els = await waitFor(/أهلاً Lab|Hello Lab|عنوان السيرفر|Server address/, 120);
check("an update keeps the server address and the sign-in", !!els && !!find(els, /أهلاً Lab|Hello Lab/), els ? "" : "nothing on screen");
shot("07-after-update");
check("our app never froze (no 'isn't responding' for Dske)", frozen.length === 0, frozen.join(" | "));
console.log(`android lab: ${pass} passed, ${fail} failed — screenshots in ${OUT}/`);
process.exit(fail > 0 ? 1 : 0);
