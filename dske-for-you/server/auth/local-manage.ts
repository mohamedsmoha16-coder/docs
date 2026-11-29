// Venue accounts, after sign-up: change password (the customer), a recovery code from the desk (staff, by role tier;
// staff never learn the new password), and the owner account (only `pnpm owner:create` on the server). Every password
// change bumps sessionVersion, which signs out every device still holding an older token.
import { randomInt } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";

import { users, workspaceLocalLogins, type User } from "../../drizzle/schema";
import { normalizeEgyptPhone } from "../../shared/workspace/checkout";
import { affected, clock, customerByCheckinId, fail, raiseAlert, requireDb, type Exec } from "../workspace/core";
import { assertStrongPassword, attemptPassword, hashPassword, registerLocal } from "./local";

type Actor = Pick<User, "id" | "role">;

async function setPassword(exec: Exec, userId: number, password: string) {
  await exec.update(workspaceLocalLogins).set({
    passwordHash: await hashPassword(password),
    failedCount: 0,
    lockedUntil: null,
    passwordSetAt: clock.now(),
    resetCodeHash: null,
    resetCodeUntil: null,
    sessionVersion: sql`${workspaceLocalLogins.sessionVersion} + 1`,
  }).where(eq(workspaceLocalLogins.userId, userId));
  const [row] = await exec.select({ v: workspaceLocalLogins.sessionVersion }).from(workspaceLocalLogins).where(eq(workspaceLocalLogins.userId, userId)).limit(1);
  return row!.v;
}

async function loginOf(exec: Exec, userId: number) {
  const [login] = await exec.select().from(workspaceLocalLogins).where(eq(workspaceLocalLogins.userId, userId)).limit(1);
  if (!login) fail("no_password_login", "NOT_FOUND");
  return login;
}

/** The signed-in customer changes their own password; returns the new session version (other devices are signed out). */
export async function changePassword(userId: number, input: { current: string; next: string }) {
  const db = await requireDb();
  const login = await loginOf(db, userId);
  await attemptPassword(db, login, input.current);
  assertStrongPassword(input.next, login.phone);
  return setPassword(db, userId, input.next);
}

/** Who may act on whose account at the desk (recovery codes, deletion). The owner is never touched from the app. */
export const ACCOUNT_TIERS: Record<User["role"], User["role"][]> = { user: [], reception: ["user"], admin: ["user", "reception"], owner: ["user", "reception", "admin"] };
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i: read aloud at the desk
export const RESET_CODE_MINUTES = 15;

/**
 * Staff give a customer who forgot their password a single-use recovery code (after checking it is them). The customer
 * types it on the sign-in screen with a new password of their own, so staff never know the password. Nothing changes
 * until the code is used; it also lifts a lockout so the customer can use it at once.
 */
export async function issueResetCode(actor: Actor, checkinId: string) {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { customer } = await customerByCheckinId(tx, checkinId);
    const [target] = await tx.select().from(users).where(eq(users.id, customer.userId)).limit(1);
    if (!target || !ACCOUNT_TIERS[actor.role].includes(target.role)) fail("reset_forbidden", "FORBIDDEN");
    const login = await loginOf(tx, target.id);
    const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    await tx.update(workspaceLocalLogins).set({
      resetCodeHash: await hashPassword(code),
      resetCodeUntil: new Date(clock.now().getTime() + RESET_CODE_MINUTES * 60_000),
      failedCount: 0,
      lockedUntil: null,
    }).where(eq(workspaceLocalLogins.userId, target.id));
    await raiseAlert(tx, "login_reset", target.role === "user" ? "info" : "warn", { userId: target.id, to: target.role, by: actor.id });
    return { code, phone: login.phone, minutes: RESET_CODE_MINUTES };
  });
}

/** The customer: number + desk code + a new password → signed in; every older session ends. Codes count as attempts. */
export async function resetWithCode(input: { phone: string; code: string; password: string }) {
  const phone = normalizeEgyptPhone(input.phone);
  const db = await requireDb();
  const [login] = phone ? await db.select().from(workspaceLocalLogins).where(eq(workspaceLocalLogins.phone, phone)).limit(1) : [];
  if (!login || !login.resetCodeHash || !login.resetCodeUntil || login.resetCodeUntil <= clock.now()) fail("invalid_reset_code");
  assertStrongPassword(input.password, login.phone);
  try {
    await attemptPassword(db, login, input.code.trim().toLowerCase(), login.resetCodeHash);
  } catch (error) {
    if (error instanceof Error && error.message === "wrong_login") fail("invalid_reset_code");
    throw error;
  }
  // Consume the code atomically: of two requests racing with the same code, only one clears it.
  const consumed = affected(await db.update(workspaceLocalLogins).set({ resetCodeHash: null, resetCodeUntil: null }).where(and(
    eq(workspaceLocalLogins.userId, login.userId),
    eq(workspaceLocalLogins.resetCodeHash, login.resetCodeHash),
    gt(workspaceLocalLogins.resetCodeUntil, clock.now()),
  )));
  if (!consumed) fail("invalid_reset_code");
  const sessionVersion = await setPassword(db, login.userId, input.password);
  const [user] = await db.select().from(users).where(eq(users.id, login.userId)).limit(1);
  return { user: user!, sessionVersion };
}

/**
 * The owner's venue account, created by whoever runs the server. An existing account on that number is promoted only
 * when the operator says so explicitly (someone could have signed up with the owner's number first), and it always
 * gets a new password, which signs out every device that used the old one.
 */
export async function setOwnerAccount(input: { phone: string; name?: string; password: string; promoteExisting: boolean }) {
  const phone = normalizeEgyptPhone(input.phone);
  if (!phone) fail("invalid_phone");
  assertStrongPassword(input.password, phone);
  const db = await requireDb();
  const [existing] = await db.select().from(workspaceLocalLogins).where(eq(workspaceLocalLogins.phone, phone)).limit(1);
  if (!existing) {
    const user = await registerLocal({ phone, name: input.name ?? "", password: input.password }, "owner");
    await raiseAlert(db, "role_changed", "critical", { userId: user.id, from: "none", to: "owner", via: "server" });
    return { userId: user.id, created: true as const };
  }
  if (!input.promoteExisting) fail("account_exists", "CONFLICT");
  return db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, existing.userId)).limit(1);
    await tx.update(users).set({ role: "owner" }).where(eq(users.id, existing.userId));
    await setPassword(tx, existing.userId, input.password);
    await raiseAlert(tx, "role_changed", "critical", { userId: existing.userId, from: target?.role ?? "user", to: "owner", via: "server" });
    return { userId: existing.userId, created: false as const };
  });
}
