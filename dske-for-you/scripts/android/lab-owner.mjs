#!/usr/bin/env node
// Owner lab (Dske Owner): the owner signs in on the emulator, the day close shows and prints through Android's print
// screen, the payments export leaves as a real CSV file through the phone's share sheet, and the Roles card finds a
// customer by the mobile number they sign in with.
// Needs: the emulator, the API on 127.0.0.1:3000 with DATABASE_URL set to the same *_dev database, and an x86_64
// Owner APK (ABIS=x86_64 pnpm android:apk owner). Usage: DATABASE_URL=… pnpm android:lab:owner [apk]
import { execFileSync } from "node:child_process";

import { adb, check, connectToLabServer, CUSTOMER_PKG, find, finish, hideKeyboard, installFresh, preflight, returnToApp, screen, shot, signIn, sleep, tap, type, waitFor, waitForActivity, waitForPrintPreview } from "./lab-kit.mjs";

const PKG = `${CUSTOMER_PKG}.owner`;

if (!/_(dev|test)$/.test(new URL(process.env.DATABASE_URL ?? "mysql://x/none").pathname)) { console.log("Set DATABASE_URL to the API's *_dev database"); process.exit(2); }
const apk = await preflight(/^dske-owner-/, "ABIS=x86_64 pnpm android:apk owner");

const stamp = String(Date.now()).slice(-7);
const ownerPhone = `0102${stamp}`, ownerPass = "lab-owner-2026", customerPhone = `0106${stamp}`;
execFileSync("npx", ["tsx", "scripts/owner-create.ts", ownerPhone, "Lab Owner"], { env: { ...process.env, OWNER_PASSWORD: ownerPass }, stdio: "ignore" });
// A customer who signed up with a mobile number only (no e-mail), as at the venue.
const signup = await fetch("http://127.0.0.1:3000/api/trpc/auth.register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ json: { name: "Lab Promoted", phone: customerPhone, password: "lab-promoted-2026" } }) });
if (!signup.ok) { console.log(`could not register the lab customer (HTTP ${signup.status})`); process.exit(2); }

let els = await installFresh(apk, PKG);
await connectToLabServer(els);
els = await waitFor(/^تسجيل الدخول$|^Sign in$/, 120);
tap(find(els ?? [], /^تسجيل الدخول$|^Sign in$/), "the sign-in button");
await signIn(ownerPhone, ownerPass);

// The Owner app opens on Reports, with the day close at the top.
els = await waitFor(/تقفيل اليوم|Day close/, 120);
els = (await waitFor(/اطبع أو احفظ PDF|Print or save as PDF/, 60)) ?? els; // the day's numbers have loaded
shot("owner-01-day-close");
check("the owner sees today's day close", !!els && !!find(els, /النهارده|Today/));
tap(find(els ?? [], /اطبع أو احفظ PDF|Print or save as PDF/), "the day-close print button");
const preview = await waitForPrintPreview();
check("the day close opens Android's print screen, with its page drawn in the preview", !!preview && preview.some((t) => /^Page \d+ of \d+$|^\d+\/\d+$/.test(t)), preview?.slice(0, 8).join(" | ") ?? "no print preview");
shot("owner-02-print");
check("back from the print screen to the app", await returnToApp(PKG));

// Admin → export the month's payments: a real .csv file goes to the share sheet.
tap(find(screen(), /^الإدارة$|^Admin$/), "the Admin tab");
// Measure and tap only once the overview has loaded: alerts and revenue appear above the export and move it.
check("Admin loads its overview", !!(await waitFor(/تنبيهات محتاجة مراجعة|Alerts to review/, 90))); // shown only once the overview has data
let swipes = 0;
for (; swipes < 12 && !find(screen(), /CSV/); swipes++) { await hideKeyboard(); adb("shell", "input", "swipe", "20", "1000", "20", "300", "600"); await sleep(900); }
check("the CSV export sits near the top of Admin (at most 3 swipes)", swipes <= 3, `${swipes} swipes`);
tap(find(screen(), /CSV/), "the CSV export button");
check("the CSV export opens the phone's share sheet with a file", await waitForActivity(/ChooserActivity|ResolverActivity/, 40));
shot("owner-03-share");
check("back from the share sheet to the app", await returnToApp(PKG));

// Roles: only staff are listed until the owner searches; the customer's mobile number finds them.
const searchField = (now) => { const label = find(now, /دوّر بالاسم أو رقم الموبايل|Search by name or mobile number/); return label && now.filter((e) => /EditText/.test(e.cls) && e.top > label.top).sort((x, y) => x.top - y.top)[0]; };
for (let i = 0; i < 40 && !searchField(screen()); i++) { await hideKeyboard(); adb("shell", "input", "swipe", "20", "1000", "20", "300", "600"); await sleep(900); }
check("before a search, the Roles card does not list the customer", !find(screen(), /^Lab Promoted/));
tap(searchField(screen()), "the Roles search field");
await sleep(1500);
type(customerPhone);
await hideKeyboard();
els = await waitFor(/^Lab Promoted/, 30);
check("searching the mobile number finds the customer, with the number shown", !!els && !!find(els, new RegExp(customerPhone)));
shot("owner-04-roles-search");
finish("owner lab");
