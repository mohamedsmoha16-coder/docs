#!/usr/bin/env node
// Desk lab: the Desk app on the emulator, background order alerts end to end. A staff member signs in, turns the alerts
// on in Account & device and leaves the app; a customer orders; Android must show the alert. Then the alerts stop with
// the button, and stop by themselves when the staff session ends (password changed).
// Needs: the emulator, the API on 127.0.0.1:3000 with DATABASE_URL set to the same *_dev database, and an x86_64 Desk
// APK (ABIS=x86_64 pnpm android:apk desk). Usage: DATABASE_URL=… pnpm android:lab:desk [apk]
import { execFileSync } from "node:child_process";

import { adb, check, connectToLabServer, CUSTOMER_PKG, find, finish, hideKeyboard, installFresh, preflight, returnToApp, screen, scrollToFind, shot, signIn, sleep, tap, type, waitFor, waitForPrintPreview } from "./lab-kit.mjs";

const PKG = `${CUSTOMER_PKG}.desk`;
const API = "http://127.0.0.1:3000/api/trpc";

/** One tRPC call as a phone would make it (superjson envelope, Bearer session). */
async function call(path, input, token, query = false) {
  const headers = { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const res = query ? await fetch(`${API}/${path}`, { headers }) : await fetch(`${API}/${path}`, { method: "POST", headers, body: JSON.stringify({ json: input }) });
  const body = await res.json();
  if (body.error) throw new Error(`${path}: ${body.error.json?.message ?? res.status}`);
  return body.result.data.json;
}
/** Notifications Android is showing now (titles and texts), from the system's own list. */
const notifications = () => adb("shell", "dumpsys", "notification", "--noredact");
async function waitForNotification(re, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(2000)) if (re.test(notifications())) return true;
  return false;
}

if (!/_(dev|test)$/.test(new URL(process.env.DATABASE_URL ?? "mysql://x/none").pathname)) { console.log("Set DATABASE_URL to the API's *_dev database"); process.exit(2); }
const apk = await preflight(/^dske-desk-/, "ABIS=x86_64 pnpm android:apk desk");

// A staff account (the venue owner made by the CLI, as on a real venue PC) and a customer who will order.
const stamp = String(Date.now()).slice(-7);
const staffPhone = `0108${stamp}`, staffPass = "lab-desk-2026", customerPhone = `0107${stamp}`;
execFileSync("npx", ["tsx", "scripts/owner-create.ts", staffPhone, "Lab Desk"], { env: { ...process.env, OWNER_PASSWORD: staffPass }, stdio: "ignore" });
const customer = await call("auth.register", { name: "Lab Diner", phone: customerPhone, password: "lab-diner-2026" });

let els = await installFresh(apk, PKG);
await connectToLabServer(els);
els = await waitFor(/^تسجيل الدخول$|^Sign in$/, 120);
check("the Desk app asks staff to sign in", !!els);
tap(find(els ?? [], /^تسجيل الدخول$|^Sign in$/), "the sign-in button");
await signIn(staffPhone, staffPass);
els = await waitFor(/^حسابي$|^Account$/, 90);
check("signed in, the staff tabs include Account & device", !!els);
tap(find(els ?? [], /^حسابي$|^Account$/), "the Account tab");
els = await waitFor(/شغّل التنبيهات|Turn alerts on/, 60);
shot("desk-01-account");
check("Account & device offers the background alerts", !!els);
tap(find(els ?? [], /شغّل التنبيهات|Turn alerts on/), "the turn-on button");
check("turning them on shows Android's persistent notification", await waitForNotification(/Dske بيتابع الطلبات والمدفوعات/, 20));
// Android lists a channel's sound by resource number: it must be a sound inside this app, not the phone's default.
const channel = adb("shell", "dumpsys", "notification").match(/mId='dske_alerts_v1'[^\n]*/)?.[0] ?? "";
check("the alert channel plays the app's own chime", new RegExp(`mSound=android\\.resource://${PKG.replace(/\./g, "\\.")}/\\d+`).test(channel), channel.slice(0, 160) || "no dske_alerts_v1 channel");
els = await waitFor(/وقّف التنبيهات|Turn alerts off/, 20);
shot("desk-02-alerts-on");
check("the card shows the alerts as on", !!els && !!find(els, /^شغّالة$|^On$/));

// Leave the app (home screen), let one check pass, then a customer orders.
adb("shell", "input", "keyevent", "3");
await sleep(15000);
const staffToken = (await call("auth.login", { phone: staffPhone, password: staffPass })).sessionToken;
const checkinId = (await call("workspace.me", undefined, customer.sessionToken, true)).checkinCode.split(".")[1];
await call("workspace.staff.openSessionFor", { checkinId, spaceCode: "floor1", overrideHours: true }, staffToken);
const item = (await call("workspace.catalog", undefined, undefined, true)).menu[0];
await call("workspace.createOrder", { items: [{ code: item.code, quantity: 1 }] }, customer.sessionToken);
check("a new order alerts with the app in the background", await waitForNotification(/طلبات جديدة: 1/, 45));
check("the alert shows no customer name", !/Lab Diner/.test(notifications()));
shot("desk-03-alert");

// Back in the app: the button stops the watch.
adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
els = await waitFor(/وقّف التنبيهات|Turn alerts off/, 60);
tap(find(els ?? [], /وقّف التنبيهات|Turn alerts off/), "the turn-off button");
await sleep(3000);
check("turning them off removes the persistent notification", !/Dske بيتابع الطلبات والمدفوعات/.test(notifications()));

// The desk confirms the customer's cash invoice by hand and prints the receipt through Android's print screen.
await call("workspace.closeSession", {}, customer.sessionToken);
const invoice = await call("workspace.createCheckout", { method: "cash", includeDues: true }, customer.sessionToken);
tap(find(screen(), /^الاستقبال$|^Desk$/), "the Desk tab");
await waitFor(/قائمة الانتظار|Queue/, 60);
els = await scrollToFind(/^Lab Diner$/);
tap(find(els ?? [], /^Lab Diner$/), "the customer's invoice in the queue");
// The invoice opens under the scanner: scroll (from the side margin) until its amount field and confirm button show.
const amountField = (now) => { const label = find(now, /المبلغ المستلم|Amount received/); return label && now.filter((e) => /EditText/.test(e.cls) && e.top > label.top).sort((x, y) => x.top - y.top)[0]; };
for (let i = 0; i < 8 && !(amountField(screen()) && find(screen(), /تأكيد يدوي|Confirm manually/)); i++) { adb("shell", "input", "swipe", "20", "900", "20", "450", "600"); await sleep(900); }
tap(amountField(screen()), "the amount field");
await sleep(1200);
type(String(invoice.total));
await hideKeyboard();
tap(find(screen(), /تأكيد يدوي|Confirm manually/), "the manual confirm button");
els = await waitFor(/اطبع الإيصال|Print the receipt/, 60);
check("a confirmed payment offers its printed receipt", !!els);
// The card's first line can sit just above the screen's top edge: scroll back a little (side margin) to read it.
const paidLine = new RegExp(`Lab Diner · ${invoice.total} ج|Lab Diner · EGP ${invoice.total}`);
for (let i = 0; i < 3 && !find(screen(), paidLine); i++) { adb("shell", "input", "swipe", "20", "500", "20", "800", "600"); await sleep(900); }
check("the receipt card names the customer who paid and the server's total", !!find(screen(), paidLine));
tap(find(screen(), /اطبع الإيصال|Print the receipt/), "the print-receipt button");
const preview = await waitForPrintPreview();
check("the receipt opens Android's print screen, with its page drawn in the preview", !!preview && preview.some((t) => /^Page \d+ of \d+$|^\d+\/\d+$/.test(t)), preview?.slice(0, 8).join(" | ") ?? "no print preview");
shot("desk-05-print");
check("back from the print screen to the app", await returnToApp(PKG));

// On again, then the staff password changes elsewhere: the watch sees the ended session and stops by itself.
tap(find(screen(), /^حسابي$|^Account$/), "the Account tab");
els = await waitFor(/شغّل التنبيهات|Turn alerts on/, 30);
tap(find(els ?? screen(), /شغّل التنبيهات|Turn alerts on/), "the turn-on button");
check("turned on again", await waitForNotification(/Dske بيتابع الطلبات والمدفوعات/, 20));
adb("shell", "input", "keyevent", "3");
await call("auth.changePassword", { current: staffPass, next: "lab-desk-2026-new" }, staffToken);
check("an ended session stops the alerts and says so", await waitForNotification(/التنبيهات وقفت: سجّل دخول تاني/, 40));
check("…and the persistent notification is gone", !/Dske بيتابع الطلبات والمدفوعات/.test(notifications()));
shot("desk-04-ended");
finish("desk lab");
