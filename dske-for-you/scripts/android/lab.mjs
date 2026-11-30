#!/usr/bin/env node
// Android lab: installs a test APK on the emulator and drives the first-launch flow the way a customer would —
// server address screen → connect → home — reading the screen with uiautomator (no fixed coordinates).
// Needs: a running emulator (scripts/android/emulator.sh boots one), the API on 127.0.0.1:3000, and an x86_64 APK
// (ABIS=x86_64 pnpm android:apk customer). Usage: pnpm android:lab [apk]   Screenshots: dist/android/lab/
import { inflateSync } from "node:zlib";

import { adb, check, CUSTOMER_PKG as PKG, fillFields, find, finish, failedApiCalls, hideKeyboard, installFresh, keyboardTop, preflight, screen, shot, sleep, tap, waitFor } from "./lab-kit.mjs";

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
const apk = await preflight(/^dske-customer-/, "ABIS=x86_64 pnpm android:apk customer");
let els = await installFresh(apk, PKG);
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
const failures = failedApiCalls();
check("no API call failed on the phone", failures.length === 0, failures.slice(0, 3).join(" | "));
check("the price list from the server is shown", !!find(els, /\d+ ج|EGP \d/)); // \b is ASCII-only in JS: never after Arabic

// A new customer signs up with a venue account (mobile number + password) and lands on the signed-in home.
const phone = `0109${String(Date.now()).slice(-7)}`;
tap(find(els ?? [], /^تسجيل الدخول$|^Sign in$/), "the sign-in button");
els = await waitFor(/حساب جديد|New account/, 60);
check("sign-in opens the venue account screen", !!els);
tap(find(els ?? [], /حساب جديد|New account/), "the new-account tab");
await sleep(2500);
const typed = await fillFields(["Lab Customer", phone, "lab-pass-2026"]); // name, mobile, password
check("each sign-up field holds its own value", typed[0] === "Lab Customer" && typed[1] === phone, JSON.stringify(typed));
shot("04-sign-up");
adb("shell", "input", "keyevent", "66"); // "go" on the password field submits
els = await waitFor(/أهلاً Lab|Hello Lab/, 90);
shot("05-signed-in");
check("the new account is signed in and greeted on the home screen", !!els);
check("signing up made no failed API call", failedApiCalls().length === 0);

// The Account tab shows which build is on the phone.
tap(find(screen(), /^حسابي$|^Account$/), "the Account tab");
await sleep(4000);
// Scroll until the version line shows (a software-CPU emulator drops part of each fast swipe, so a fixed count can stop
// short), from the side margin so no swipe starts on a text field, closing the keyboard if one opened anyway.
els = null;
for (let i = 0; i < 12 && !els; i++) {
  await hideKeyboard();
  adb("shell", "input", "swipe", "20", "1000", "20", "250", "600");
  await sleep(900);
  const now = screen();
  if (find(now, /رقم البناء \d+|build \d+/)) els = now;
}
check("Account shows the version and build number", !!els && !!find(els, /رقم البناء \d+|build \d+/));
shot("06-account-version");

// An update (the same app installed over itself, as Android does with a newer APK) keeps the phone's data:
// it opens signed in, without asking for the server address again.
adb("install", "-r", apk);
adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
els = await waitFor(/أهلاً Lab|Hello Lab|عنوان السيرفر|Server address/, 120);
check("an update keeps the server address and the sign-in", !!els && !!find(els, /أهلاً Lab|Hello Lab/), els ? "" : "nothing on screen");
shot("07-after-update");
finish();
