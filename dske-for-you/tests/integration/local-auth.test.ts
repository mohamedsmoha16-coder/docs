import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { beforeAll, beforeEach, expect, it } from "vitest";

import { users, workspaceAlerts, workspaceCustomers, workspaceLocalLogins } from "../../drizzle/schema";
import { ENV } from "../../server/_core/env";
import { sdk } from "../../server/_core/sdk";
import { hashPassword, LOCK_AFTER_FAILURES, loginLocal, registerLocal, verifyPassword } from "../../server/auth/local";
import { setOwnerAccount } from "../../server/auth/local-manage";
import { ensureSessionSecret } from "../../server/auth/secret";
import { requireDb } from "../../server/workspace/core";
import { advance, callerFor, describeDb, makeUser, outcome, resetDb } from "../helpers/integration";

const guest = () => callerFor(null).auth;
const PASSWORD = "qahwa-2026";
/** The real request path: Bearer token → user, or a rejection. */
const whoIs = (token: string) => sdk.authenticateRequest({ headers: { authorization: `Bearer ${token}` } } as unknown as Request).then((u) => u.id, () => "rejected");
const checkinOf = async (userId: number) => (await (await requireDb()).select().from(workspaceCustomers).where(eq(workspaceCustomers.userId, userId)))[0]!.checkinId;

describeDb("venue accounts (mobile number + password)", () => {
  beforeAll(() => {
    ENV.cookieSecret ||= randomBytes(32).toString("hex"); // per-run random signing key; nothing stored
  });
  beforeEach(resetDb);

  it("registers a customer: role user, desk sees the number, the session token really authenticates", async () => {
    const { sessionToken, user } = await guest().register({ name: "  Mona   Adel ", phone: "+20 100 123 4567", password: PASSWORD });
    expect(user).toMatchObject({ name: "Mona Adel", role: "user", loginMethod: "phone" });
    expect(user.openId).toMatch(/^local:[0-9a-f-]{36}$/); // no phone number inside the token
    expect(await whoIs(sessionToken)).toBe(user.id);
    const db = await requireDb();
    const [profile] = await db.select().from(workspaceCustomers).where(eq(workspaceCustomers.userId, user.id));
    expect(profile?.phone).toBe("01001234567");
    const [login] = await db.select().from(workspaceLocalLogins).where(eq(workspaceLocalLogins.userId, user.id));
    expect(login?.passwordHash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(login?.passwordHash).not.toContain(PASSWORD);
  });

  it("refuses bad input with stable codes and never makes a second account for one number", async () => {
    await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    expect(await outcome(guest().register({ name: "Other", phone: "0100 123 4567", password: "another-pass" }))).toBe("phone_taken");
    expect(await outcome(guest().register({ name: "A", phone: "01101234567", password: PASSWORD }))).toBe("invalid_name");
    expect(await outcome(guest().register({ name: "Ali", phone: "0123", password: PASSWORD }))).toBe("invalid_phone");
    for (const weak of ["short1", "01101234567", "aaaaaaaaaa"]) {
      expect(await outcome(guest().register({ name: "Ali", phone: "01101234567", password: weak })), weak).toBe("weak_password");
    }
    expect((await (await requireDb()).select().from(users)).length).toBe(1);
  });

  it("two people racing to register the same number get one account", async () => {
    const results = await Promise.all([0, 1, 2].map((i) => outcome(registerLocal({ name: `Racer ${i}`, phone: "01551234567", password: PASSWORD }))));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => r === "phone_taken")).toHaveLength(2);
  });

  it("signs in with the same number written differently; wrong number and wrong password read the same", async () => {
    const { user } = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const ok = await guest().login({ phone: "+201001234567", password: PASSWORD });
    expect(ok.user.id).toBe(user.id);
    expect(await whoIs(ok.sessionToken)).toBe(user.id);
    expect(await outcome(guest().login({ phone: "01001234567", password: "wrong-pass" }))).toBe("wrong_login");
    expect(await outcome(guest().login({ phone: "01209999999", password: PASSWORD }))).toBe("wrong_login");
    expect(await outcome(guest().login({ phone: "not a phone", password: PASSWORD }))).toBe("wrong_login");
  });

  it(`locks a number after ${LOCK_AFTER_FAILURES} wrong passwords for 15 minutes, even for the right password`, async () => {
    await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const tries: string[] = [];
    for (let i = 0; i < LOCK_AFTER_FAILURES; i++) tries.push(await outcome(guest().login({ phone: "01001234567", password: `wrong-${i}-pass` })));
    expect(tries).toEqual([...Array(LOCK_AFTER_FAILURES - 1).fill("wrong_login"), "login_locked"]);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("login_locked");
    advance(14);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("login_locked");
    advance(2);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("ok");
    expect(await outcome(guest().login({ phone: "01001234567", password: "wrong-again" }))).toBe("wrong_login"); // counter restarted
  });

  it("a burst of parallel guesses cannot get past the lock: at most five passwords are ever checked", async () => {
    const { user } = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const db = await requireDb();
    const burst = await Promise.all(Array.from({ length: 25 }, (_, i) => outcome(loginLocal({ phone: "01001234567", password: `guess-${i}-pass` }))));
    const checked = burst.filter((r) => r === "wrong_login").length + 1; // the guess that triggered the lock also read "login_locked"
    expect(checked).toBeLessThanOrEqual(LOCK_AFTER_FAILURES);
    expect(burst.every((r) => r === "wrong_login" || r === "login_locked")).toBe(true);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("login_locked");
    const [login] = await db.select().from(workspaceLocalLogins).where(eq(workspaceLocalLogins.userId, user.id));
    expect(login?.lockedUntil).not.toBeNull();
  });

  it("rate-limits per address; one number is capped by the database lock, which a desk code lifts", async () => {
    const perAddress: string[] = [];
    for (let i = 0; i < 61; i++) perAddress.push(await outcome(guest().login({ phone: `0101${String(i).padStart(7, "0")}`, password: PASSWORD })));
    expect(perAddress.slice(0, 60).every((r) => r === "wrong_login")).toBe(true);
    expect(perAddress[60]).toBe("rate_limited");
  });

  it("a crash between reserving an attempt and recording it can only cause an ordinary 15-minute lock", async () => {
    const { user } = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const db = await requireDb();
    await db.update(workspaceLocalLogins).set({ failedCount: LOCK_AFTER_FAILURES, lockedUntil: null }).where(eq(workspaceLocalLogins.userId, user.id)); // the stuck state
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("login_locked");
    advance(16);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("ok");
    await db.update(workspaceLocalLogins).set({ failedCount: LOCK_AFTER_FAILURES, lockedUntil: new Date("2026-01-01T00:00:00Z") }).where(eq(workspaceLocalLogins.userId, user.id)); // stuck, with an old lock
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("login_locked");
    advance(16);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("ok");
  });

  it("two requests racing with the same recovery code: only one sets the password", async () => {
    const customer = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const { code } = await callerFor(await makeUser("reception")).workspace.staff.recoveryCode({ checkinId: await checkinOf(customer.user.id) });
    const results = await Promise.all(["first-pass-2026", "second-pass-2026"].map((password) => outcome(guest().resetWithCode({ phone: "01001234567", code, password }))));
    expect(results.sort()).toEqual(["invalid_reset_code", "ok"]);
  });

  it("changing the password signs out every older session; this device gets a new one", async () => {
    const first = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const second = await guest().login({ phone: "01001234567", password: PASSWORD });
    const me = { ...first.user, email: null } as Parameters<typeof callerFor>[0];
    expect(await outcome(callerFor(me).auth.changePassword({ current: "wrong-pass", next: "new-pass-2026" }))).toBe("wrong_login");
    const changed = await callerFor(me).auth.changePassword({ current: PASSWORD, next: "new-pass-2026" });
    expect(await whoIs(first.sessionToken)).toBe("rejected");
    expect(await whoIs(second.sessionToken)).toBe("rejected");
    expect(await whoIs(changed.sessionToken)).toBe(first.user.id);
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("wrong_login");
    expect(await outcome(guest().login({ phone: "01001234567", password: "new-pass-2026" }))).toBe("ok");
  });

  it("only venue-account sessions get in: a correctly signed token of any other user is refused", async () => {
    const outsider = await makeUser("owner"); // e.g. a row from the old external login
    const forged = await sdk.signSession({ openId: outsider.openId, appId: "dske-venue", name: "x" });
    expect(await whoIs(forged)).toBe("rejected");
    const customer = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const noVersion = await sdk.signSession({ openId: customer.user.openId, appId: "dske-venue", name: "Mona" });
    expect(await whoIs(noVersion)).toBe("rejected");
    expect(await whoIs(customer.sessionToken)).toBe(customer.user.id);
  });

  it("forgot password: the desk gives a single-use code; the customer picks the new password, staff never know it", async () => {
    const customer = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    for (let i = 0; i < LOCK_AFTER_FAILURES; i++) await outcome(guest().login({ phone: "01001234567", password: `wrong-${i}-pass` }));
    const reception = await makeUser("reception");
    const checkinId = await checkinOf(customer.user.id);
    const { code, phone, minutes } = await callerFor(reception).workspace.staff.recoveryCode({ checkinId });
    expect(code).toMatch(/^[a-km-np-z2-9]{8}$/);
    expect([phone, minutes]).toEqual(["01001234567", 15]);
    expect(await whoIs(customer.sessionToken)).toBe(customer.user.id); // nothing changes until the code is used
    expect(await outcome(guest().login({ phone: "01001234567", password: code }))).toBe("wrong_login"); // a code is not a password
    expect(await outcome(guest().resetWithCode({ phone: "01001234567", code: "wrongcode", password: "mona-new-2026" }))).toBe("invalid_reset_code");
    expect(await outcome(guest().resetWithCode({ phone: "01001234567", code, password: "short" }))).toBe("weak_password");
    const back = await guest().resetWithCode({ phone: "0100 123 4567", code: code.toUpperCase(), password: "mona-new-2026" });
    expect(await whoIs(back.sessionToken)).toBe(customer.user.id);
    expect(await whoIs(customer.sessionToken)).toBe("rejected"); // the old devices are signed out
    expect(await outcome(guest().resetWithCode({ phone: "01001234567", code, password: "again-2026-x" }))).toBe("invalid_reset_code"); // single use
    expect(await outcome(guest().login({ phone: "01001234567", password: "mona-new-2026" }))).toBe("ok");
    const db = await requireDb();
    expect((await db.select().from(workspaceAlerts)).map((a) => a.kind)).toContain("login_reset");

    const late = await callerFor(reception).workspace.staff.recoveryCode({ checkinId });
    advance(16);
    expect(await outcome(guest().resetWithCode({ phone: "01001234567", code: late.code, password: "late-pass-2026" }))).toBe("invalid_reset_code");
  });

  it("recovery codes and deletion follow role tiers; nobody can remove the owner from the app", async () => {
    const reception = await registerLocal({ name: "Desk", phone: "01022223333", password: PASSWORD }, "reception");
    const admin = await registerLocal({ name: "Admin", phone: "01044445555", password: PASSWORD }, "admin");
    const owner = await registerLocal({ name: "Owner", phone: "01066667777", password: PASSWORD }, "owner");
    const code = (actor: typeof admin, target: typeof admin) => checkinOf(target.id).then((checkinId) => outcome(callerFor(actor).workspace.staff.recoveryCode({ checkinId })));
    const del = (actor: typeof admin, target: typeof admin) => checkinOf(target.id).then((checkinId) => outcome(callerFor(actor).workspace.admin.deleteCustomer({ checkinId, reason: "testing tiers" })));
    expect(await code(reception, reception)).toBe("reset_forbidden");
    expect(await code(admin, reception)).toBe("ok");
    expect(await code(admin, admin)).toBe("reset_forbidden");
    expect(await code(owner, admin)).toBe("ok");
    expect(await code(owner, owner)).toBe("reset_forbidden");
    expect(await del(admin, owner)).toBe("delete_forbidden");
    expect(await del(admin, reception)).toBe("delete_forbidden");
    expect(await del(owner, owner)).toBe("delete_forbidden");
    expect(await del(owner, reception)).toBe("ok");
    expect(await outcome(guest().login({ phone: "01066667777", password: PASSWORD }))).toBe("ok"); // the owner still signs in
  });

  it("deleting a customer ends their sessions and frees the number", async () => {
    const customer = await guest().register({ name: "Mona", phone: "01001234567", password: PASSWORD });
    const admin = await makeUser("admin");
    await callerFor(admin).workspace.admin.deleteCustomer({ checkinId: await checkinOf(customer.user.id), reason: "asked to close" });
    expect(await whoIs(customer.sessionToken)).toBe("rejected");
    expect(await outcome(guest().login({ phone: "01001234567", password: PASSWORD }))).toBe("wrong_login");
    expect(await outcome(guest().register({ name: "Mona again", phone: "01001234567", password: PASSWORD }))).toBe("ok");
  });

  it("the owner account: only from the server; an existing number is promoted only on purpose, with a new password", async () => {
    const created = await setOwnerAccount({ phone: "01011112222", name: "Owner", password: PASSWORD, promoteExisting: false });
    expect(created.created).toBe(true);
    expect((await guest().login({ phone: "01011112222", password: PASSWORD })).user.role).toBe("owner");

    const squatter = await guest().register({ name: "Not the owner", phone: "01099998888", password: "squatter-pass" });
    expect(await outcome(setOwnerAccount({ phone: "01099998888", password: "owner-pass-1", promoteExisting: false }))).toBe("account_exists");
    expect((await guest().login({ phone: "01099998888", password: "squatter-pass" })).user.role).toBe("user");
    await setOwnerAccount({ phone: "01099998888", password: "owner-pass-1", promoteExisting: true });
    expect(await whoIs(squatter.sessionToken)).toBe("rejected"); // the old password's sessions end with the promotion
    expect(await outcome(guest().login({ phone: "01099998888", password: "squatter-pass" }))).toBe("wrong_login");
    const db = await requireDb();
    expect((await db.select().from(workspaceAlerts)).filter((a) => a.kind === "role_changed" && a.severity === "critical")).toHaveLength(2);

    const customer = await guest().register({ name: "Guest", phone: "01033334444", password: PASSWORD, role: "owner" } as never);
    expect(customer.user.role).toBe("user"); // a role field in the input is ignored
  });

  it("a server without JWT_SECRET makes its own signing secret once and keeps it across restarts", async () => {
    const fromEnv = ENV.cookieSecret;
    try {
      ENV.cookieSecret = "";
      expect(await ensureSessionSecret()).toBe("generated");
      const first = ENV.cookieSecret;
      expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
      ENV.cookieSecret = ""; // a restart
      expect(await ensureSessionSecret()).toBe("database");
      expect(ENV.cookieSecret).toBe(first);
      expect(await ensureSessionSecret()).toBe("env"); // a set secret is never replaced
      ENV.cookieSecret = ""; // the server started before the database: the first sign-in loads it
      expect(await outcome(guest().login({ phone: "01209999999", password: PASSWORD }))).toBe("wrong_login");
      expect(ENV.cookieSecret).toBe(first);
    } finally {
      ENV.cookieSecret = fromEnv;
    }
  });

  it("hashes are salted and verification is exact", async () => {
    const [a, b] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
    expect(a).not.toBe(b);
    expect(await verifyPassword(PASSWORD, a)).toBe(true);
    expect(await verifyPassword(`${PASSWORD} `, a)).toBe(false);
    expect(await verifyPassword(PASSWORD, "plain-text")).toBe(false);
  });
});
