// Shared by the Android labs (lab.mjs: customer app, lab-desk.mjs: Desk app): drive the emulator through adb and read
// the screen with uiautomator (no fixed coordinates). Every missing element is a failed check, never a crash.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SDK = process.env.ANDROID_HOME ?? "/opt/android-sdk";
const ADB = join(SDK, "platform-tools/adb");
export const OUT = "dist/android/lab";
/** The customer app's package (fixed forever); the staff apps add ".desk" / ".owner". */
export const CUSTOMER_PKG = "space.manus.workspaceapp.t021972152125806";
export const adb = (...args) => execFileSync(ADB, args, { encoding: "utf8", maxBuffer: 64 << 20 });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
export const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` (${detail})`}`); ok ? pass++ : fail++; };

/** On-screen elements: text, accessibility label, class and centre point. */
function dump() {
  // uiautomator runs one instance at a time and can fail on a busy software-CPU emulator: try again before giving up.
  for (let attempt = 1; ; attempt++) {
    try { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); break; } catch (error) { if (attempt >= 3) throw error; execFileSync("sleep", ["3"]); }
  }
  const xml = adb("exec-out", "cat", "/sdcard/ui.xml");
  return [...xml.matchAll(/<node [^>]*?text="([^"]*)"[^>]*?class="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].map(
    ([, text, cls, desc, x1, y1, x2, y2]) => ({ text, desc, cls, top: +y1, bottom: +y2, x: (+x1 + +x2) >> 1, y: (+y1 + +y2) >> 1 }),
  );
}
// A software-CPU emulator sometimes freezes its own System UI ("isn't responding"). That dialog belongs to Android,
// not to us: press "Wait" and look again. If our app is the one not responding, that is a real failure.
const frozen = [];
export function screen() {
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
export const find = (els, re) => els.find((e) => re.test(e.text) || re.test(e.desc));
export async function waitFor(re, seconds = 120) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(3000)) {
    const els = screen();
    if (find(els, re)) return els;
  }
  return null;
}
export function shot(name) {
  const png = execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 });
  writeFileSync(join(OUT, `${name}.png`), png);
  return png;
}
export const tap = (el, what = "the next button") => { if (!el) { check(`found ${what} on screen`, false); return false; } adb("shell", "input", "tap", String(el.x), String(el.y)); return true; };
export const type = (text) => adb("shell", "input", "text", text.replace(/ /g, "%s"));

/** Top of the on-screen keyboard in pixels, or null when it is hidden. */
export function keyboardTop() {
  // The keyboard window spans the screen; its visible part starts at frame top + the content inset it reports.
  const ime = adb("shell", "dumpsys", "window", "InputMethod");
  if (!/mHasSurface=true/.test(ime) || /mViewVisibility=0x8/.test(ime)) return null;
  const frame = ime.match(/mFrame=\[\d+,(\d+)\]/);
  const inset = ime.match(/mGivenContentInsets=\[\d+,(\d+)\]/);
  return frame && inset ? +frame[1] + +inset[1] : null;
}
export const hideKeyboard = async () => { if (keyboardTop() !== null) { adb("shell", "input", "keyevent", "4"); await sleep(1500); } };

/** Fills the text fields on screen in order (fields move when the keyboard opens, so each is found again). */
export async function fillFields(values) {
  for (const [index, value] of values.entries()) {
    await hideKeyboard();
    const field = screen().filter((e) => /EditText/.test(e.cls)).sort((a, b) => a.top - b.top)[index];
    tap(field, `field ${index + 1}`);
    await sleep(1500);
    type(value);
  }
  return screen().filter((e) => /EditText/.test(e.cls)).sort((a, b) => a.top - b.top).map((e) => e.text);
}

/**
 * Signs in the way a person does: types into the two fields, then taps the button. A hardware Enter (adb keyevent) would
 * take Android out of touch mode, and the next screen would open scrolled to whatever element got keyboard focus.
 */
export async function signIn(phone, password) {
  await waitFor(/كلمة السر|Password/, 60);
  await fillFields([phone, password]);
  await hideKeyboard();
  tap(find(screen(), /^ادخل$|^Sign in$/), "the sign-in button");
}

/** The newest x86_64 APK whose name matches, the API on :3000 and a running emulator — or exit 2 saying what is missing. */
export async function preflight(pattern, build) {
  const apk = process.argv[2] ?? readdirSync("dist/android").filter((f) => f.endsWith(".apk") && pattern.test(f)).map((f) => join("dist/android", f))
    .filter((f) => /lib\/x86_64\//.test(execFileSync("unzip", ["-l", f], { encoding: "utf8" }))).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  if (!apk) { console.log(`No x86_64 APK in dist/android (build one: ${build})`); process.exit(2); }
  try { await fetch("http://127.0.0.1:3000/api/health").then((r) => { if (!r.ok) throw new Error(); }); } catch { console.log("API not running on :3000"); process.exit(2); }
  if (!/\tdevice/.test(adb("devices"))) { console.log("No emulator running (bash scripts/android/emulator.sh)"); process.exit(2); }
  mkdirSync(OUT, { recursive: true });
  console.log(`APK: ${apk}`);
  return apk;
}

/** Fresh install (no data) and launch; returns the first-launch server address screen. */
export async function installFresh(apk, pkg) {
  adb("install", "-r", apk);
  adb("shell", "pm", "clear", pkg);
  adb("logcat", "-c");
  adb("shell", "am", "start", "-W", "-n", `${pkg}/.MainActivity`);
  let els = await waitFor(/عنوان السيرفر|Server address/, 180);
  check("first launch asks for the server address", !!els);
  if (!els) { shot("launch-failed"); finish(); }
  return els;
}

/** Types this lab's API address (10.0.2.2 = the host) and presses the keyboard's go key. */
export async function connectToLabServer(els) {
  tap(els.find((e) => /EditText/.test(e.cls)), "the server address field");
  await sleep(2000);
  type("10.0.2.2:3000");
  adb("shell", "input", "keyevent", "66");
}

/** Waits until Android shows a screen (activity) whose name matches, e.g. its print screen or share sheet. */
export async function waitForActivity(re, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(2000)) {
    if (re.test(adb("shell", "dumpsys", "activity", "activities").match(/mResumedActivity[^\n]*/)?.[0] ?? "")) return true;
  }
  return false;
}

/**
 * Leaves a system screen (print screen, share sheet) with Back and waits until our app is really in front again; on a
 * slow emulator a later swipe could otherwise land on the share sheet and open another app.
 */
export async function returnToApp(pkg) {
  const mine = new RegExp(`${pkg.replace(/\./g, "\\.")}/\\.MainActivity`);
  for (let i = 0; i < 3; i++) {
    adb("shell", "input", "keyevent", "4");
    if (await waitForActivity(mine, 10)) return true;
  }
  adb("shell", "am", "start", "-n", `${pkg}/.MainActivity`); // as a person would from the recent apps
  return waitForActivity(mine, 20);
}

/**
 * Finds an element the way a person does on a long screen: back to the top, then down until it shows. Swipes run along
 * the side margin, so they never tap anything. Returns the screen's elements once found, or null.
 */
export async function scrollToFind(re, maxSwipes = 12) {
  for (let i = 0; i < 4; i++) { adb("shell", "input", "swipe", "20", "400", "20", "1000", "300"); await sleep(500); }
  for (let i = 0; i <= maxSwipes; i++) {
    const els = screen();
    if (find(els, re)) return els;
    adb("shell", "input", "swipe", "20", "1000", "20", "450", "600");
    await sleep(900);
  }
  return null;
}

/** Android's print screen has drawn its preview of our page (not only opened): returns its texts, or null. */
export async function waitForPrintPreview(seconds = 120) {
  if (!(await waitForActivity(/printspooler/, 60))) return null;
  const els = await waitFor(/^Page \d+ of \d+$/, seconds); // the page itself, not the dialog around a "Preparing preview…"
  return els ? els.map((e) => e.text || e.desc).filter(Boolean) : null;
}

export const failedApiCalls = () => adb("logcat", "-d", "-s", "ReactNativeJS:W").split("\n").filter((l) => l.includes("[api]"));

export function finish(label = "android lab") {
  check("our app never froze (no 'isn't responding' for Dske)", frozen.length === 0, frozen.join(" | "));
  console.log(`${label}: ${pass} passed, ${fail} failed — screenshots in ${OUT}/`);
  process.exit(fail > 0 ? 1 : 0);
}
