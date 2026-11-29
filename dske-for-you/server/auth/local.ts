// Venue accounts: an Egyptian mobile number + password, kept on the venue's own server — no external login service,
// no SMS cost. Identity is confirmed by people at the desk (like student status); the password only protects access.
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { and, eq, gte, isNull, lt, lte, or, sql } from "drizzle-orm";

import { users, workspaceCustomers, workspaceLocalLogins, type User } from "../../drizzle/schema";
import { normalizeEgyptPhone } from "../../shared/workspace/checkout";
import { ENV } from "../_core/env";
import { affected, clock, ensureCustomer, fail, isDuplicateKey, requireDb, type Exec } from "../workspace/core";
import { createRateLimiter } from "../workspace/rate-limit";
import { ensureSessionSecret } from "./secret";

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const LOCK_AFTER_FAILURES = 5;
export const LOCK_MINUTES = 15;
/**
 * Per client address (set TRUST_PROXY behind a proxy, or every client shares the proxy's address). Guessing one number
 * is capped by the database lockout instead (at most five guesses per 15 minutes), which a desk reset clears.
 */
export const authLimiter = createRateLimiter({ max: 60, windowMs: 10 * 60_000 });

const SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 32 };
const scrypt = (password: string, salt: Buffer, keyLength: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, keyLength, options, (e, key) => (e ? reject(e) : resolve(key))));

/** "scrypt$N$r$p$salt$hash" (base64url). */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, SCRYPT.keyLength, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(salt, "base64url"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}
// Unknown numbers still pay for one hash, so response time does not reveal which numbers have accounts.
let dummyHash: Promise<string> | null = null;

/** 8–128 characters, not the mobile number itself, not one repeated character. */
export function assertStrongPassword(password: string, phone: string) {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX || password.replace(/\D/g, "") === phone || /^(.)\1*$/.test(password)) fail("weak_password");
}

export function cleanName(raw: string) {
  const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  return name.length >= 2 && name.length <= 60 ? name : null;
}

/** Sessions cannot be issued without the signing secret; checked before anything is written. Loads it on first use
 * too, so a server that started before its database was reachable still recovers without a restart. */
export async function requireSessionSecret() {
  if (!ENV.cookieSecret) await ensureSessionSecret().catch(() => undefined);
  if (ENV.cookieSecret) return;
  console.error("[auth] no session secret (JWT_SECRET unset and the database unreachable): sign-in cannot issue sessions");
  fail("server_not_configured", "INTERNAL_SERVER_ERROR");
}

export function rateLimitAuth(address: string) {
  if (!authLimiter.hit(`ip:${address}`)) fail("rate_limited", "TOO_MANY_REQUESTS");
}

/** New account. Self sign-up is always role "user": staff roles are granted by the owner, the owner by `pnpm owner:create`. */
export async function registerLocal(input: { name: string; phone: string; password: string }, role: User["role"] = "user"): Promise<User> {
  const phone = normalizeEgyptPhone(input.phone);
  if (!phone) fail("invalid_phone");
  const name = cleanName(input.name);
  if (!name) fail("invalid_name");
  assertStrongPassword(input.password, phone);
  const passwordHash = await hashPassword(input.password);
  const db = await requireDb();
  const openId = `local:${randomUUID()}`;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ openId, name, loginMethod: "phone", role, lastSignedIn: clock.now() });
      const [user] = await tx.select().from(users).where(eq(users.openId, openId)).limit(1);
      await tx.insert(workspaceLocalLogins).values({ userId: user!.id, phone, passwordHash });
      await ensureCustomer(tx, user!.id);
      await tx.update(workspaceCustomers).set({ phone }).where(eq(workspaceCustomers.userId, user!.id)); // the desk sees the number
    });
  } catch (error) {
    if (isDuplicateKey(error)) fail("phone_taken", "CONFLICT");
    throw error;
  }
  const [user] = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return user!;
}

const dbTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " "); // the same UTC text drizzle writes

/**
 * One password attempt against a login row. The attempt is reserved atomically before the hash is checked, so a burst
 * of parallel guesses cannot all slip under the limit: at most LOCK_AFTER_FAILURES guesses per lock period.
 */
export async function attemptPassword(exec: Exec, login: { userId: number; passwordHash: string }, password: string, stored = login.passwordHash) {
  const now = clock.now();
  const until = dbTime(new Date(now.getTime() + LOCK_MINUTES * 60_000));
  // Heal: a crash between the reservation and the failure update can leave the count full with no lock (or with an
  // expired one). That state becomes an ordinary 15-minute lock instead of locking the number forever.
  await exec.update(workspaceLocalLogins).set({ lockedUntil: sql`${until}`, failedCount: 0 }).where(and(
    eq(workspaceLocalLogins.userId, login.userId),
    or(isNull(workspaceLocalLogins.lockedUntil), lte(workspaceLocalLogins.lockedUntil, now)),
    gte(workspaceLocalLogins.failedCount, LOCK_AFTER_FAILURES),
  ));
  const reserved = affected(await exec.update(workspaceLocalLogins).set({ failedCount: sql`${workspaceLocalLogins.failedCount} + 1` }).where(and(
    eq(workspaceLocalLogins.userId, login.userId),
    or(isNull(workspaceLocalLogins.lockedUntil), lte(workspaceLocalLogins.lockedUntil, now)),
    lt(workspaceLocalLogins.failedCount, LOCK_AFTER_FAILURES),
  )));
  if (!reserved) fail("login_locked", "TOO_MANY_REQUESTS");
  if (await verifyPassword(password, stored)) {
    await exec.update(workspaceLocalLogins).set({ failedCount: 0, lockedUntil: null }).where(eq(workspaceLocalLogins.userId, login.userId));
    return;
  }
  // The reserved attempt stays counted; whichever failure reaches the limit locks the number (lockedUntil is set first,
  // from the old count, so the result is the same with left-to-right or simultaneous assignment).
  await exec.execute(sql`UPDATE workspace_local_logins SET lockedUntil = IF(failedCount >= ${LOCK_AFTER_FAILURES}, ${until}, lockedUntil), failedCount = IF(failedCount >= ${LOCK_AFTER_FAILURES}, 0, failedCount) WHERE userId = ${login.userId}`);
  const [after] = await exec.select({ lockedUntil: workspaceLocalLogins.lockedUntil }).from(workspaceLocalLogins).where(eq(workspaceLocalLogins.userId, login.userId)).limit(1);
  const locked = !!after?.lockedUntil && after.lockedUntil > now;
  fail(locked ? "login_locked" : "wrong_login", locked ? "TOO_MANY_REQUESTS" : "UNAUTHORIZED");
}

/** Number + password → the user and the session version to put in the token. Never says which part was wrong. */
export async function loginLocal(input: { phone: string; password: string }): Promise<{ user: User; sessionVersion: number }> {
  const db = await requireDb();
  const phone = normalizeEgyptPhone(input.phone);
  const [login] = phone ? await db.select().from(workspaceLocalLogins).where(eq(workspaceLocalLogins.phone, phone)).limit(1) : [];
  if (!login) {
    dummyHash ??= hashPassword(randomUUID());
    await verifyPassword(input.password, await dummyHash);
    fail("wrong_login", "UNAUTHORIZED");
  }
  await attemptPassword(db, login, input.password);
  await db.update(users).set({ lastSignedIn: clock.now() }).where(eq(users.id, login.userId));
  const [user] = await db.select().from(users).where(eq(users.id, login.userId)).limit(1);
  if (!user) fail("user_not_found", "NOT_FOUND");
  return { user, sessionVersion: login.sessionVersion };
}

/** Current session version of a venue account, or null when the login was removed (account deleted). */
export async function localSessionVersion(userId: number): Promise<number | null> {
  const db = await requireDb();
  const [row] = await db.select({ v: workspaceLocalLogins.sessionVersion }).from(workspaceLocalLogins).where(eq(workspaceLocalLogins.userId, userId)).limit(1);
  return row?.v ?? null;
}

/** Venue servers usually have no external login project id; sessions still need a non-empty appId to verify. */
export const sessionAppId = () => ENV.appId || "dske-venue";
