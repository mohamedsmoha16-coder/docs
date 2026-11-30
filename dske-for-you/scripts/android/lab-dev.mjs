#!/usr/bin/env node
// Developer-app lab (Dske Dev): the owner signs in on the emulator, the System tab reports the real venue server
// (database, migrations, session key, backups, log problems) and "Back up now" really writes a backup on the PC.
// Needs: the emulator, the API on 127.0.0.1:3000 with DATABASE_URL set to the same *_dev database, mysqldump or
// mariadb-dump on PATH, and an x86_64 Dev APK (ABIS=x86_64 pnpm android:apk dev). Usage: DATABASE_URL=… pnpm android:lab:dev
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

import { adb, check, connectToLabServer, CUSTOMER_PKG, fillFields, find, finish, installFresh, preflight, screen, shot, sleep, tap, waitFor } from "./lab-kit.mjs";

const PKG = `${CUSTOMER_PKG}.dev`;
const backups = () => { try { return readdirSync(process.env.BACKUP_DIR ?? "backups").filter((f) => f.endsWith(".sql.gz")).length; } catch { return 0; } };

if (!/_(dev|test)$/.test(new URL(process.env.DATABASE_URL ?? "mysql://x/none").pathname)) { console.log("Set DATABASE_URL to the API's *_dev database"); process.exit(2); }
const apk = await preflight(/^dske-dev-/, "ABIS=x86_64 pnpm android:apk dev");

const ownerPhone = `0106${String(Date.now()).slice(-7)}`, ownerPass = "lab-dev-2026";
execFileSync("npx", ["tsx", "scripts/owner-create.ts", ownerPhone, "Lab Owner"], { env: { ...process.env, OWNER_PASSWORD: ownerPass }, stdio: "ignore" });

let els = await installFresh(apk, PKG);
await connectToLabServer(els);
els = await waitFor(/^تسجيل الدخول$|^Sign in$/, 120);
check("Dske Dev asks the owner to sign in", !!els);
tap(find(els ?? [], /^تسجيل الدخول$|^Sign in$/), "the sign-in button");
await waitFor(/كلمة السر|Password/, 60);
await fillFields([ownerPhone, ownerPass]);
adb("shell", "input", "keyevent", "66");
els = await waitFor(/قاعدة البيانات|Database/, 120);
shot("dev-01-system");
check("the System tab shows the venue server's database", !!els);
check("…with its real engine version", !!els && !!find(els, /MariaDB|MySQL|\d+\.\d+\.\d+/));
check("…the session key source", !!els && !!find(els, /مفتاح الجلسات|Session key/));
check("the developer app has no counter tabs (desk, kitchen, customers)", !!els && !find(els, /^الاستقبال$|^المطبخ$|^العملاء$|^Desk$|^Kitchen$|^Customers$/));
check("its header names the app (Dske Dev)", !!els && !!find(els, /^Dske Dev$/));

const before = backups();
// Scroll until the button shows (a software-CPU emulator drops part of each fast swipe), from the side margin.
for (let i = 0; i < 12 && !find(screen(), /اعمل نسخة احتياطية دلوقتي|Back up now/); i++) { adb("shell", "input", "swipe", "20", "1000", "20", "300", "600"); await sleep(900); }
tap(find(screen(), /اعمل نسخة احتياطية دلوقتي|Back up now/), "the back-up-now button");
await sleep(2500);
const sheet = screen().filter((e) => /اعمل نسخة احتياطية دلوقتي|Back up now/.test(e.text)).sort((a, b) => b.top - a.top)[0]; // the sheet's own button is the lowest
tap(sheet, "the confirm button");
els = await waitFor(/اتعملت النسخة|Backup saved|النسخة ماتعملتش|backup failed/, 120);
shot("dev-02-backup");
check("Back up now reports success on the phone", !!els && !!find(els, /اتعملت النسخة|Backup saved/), els ? (find(els, /ماتعملتش|failed/)?.text ?? "") : "no answer");
check("…and a new backup file really exists on the PC", backups() === before + 1, `before ${before}, after ${backups()}`);
finish("dev lab");
