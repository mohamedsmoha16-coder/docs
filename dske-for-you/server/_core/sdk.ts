import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";

import { ONE_YEAR_MS } from "../../shared/const.js";
import { ForbiddenError } from "../../shared/_core/errors.js";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { localSessionVersion } from "../auth/local";
import { ensureSessionSecret } from "../auth/secret";
import { ENV } from "./env";
import { currentSessionCookie } from "./cookies";

export type SessionPayload = {
  openId: string;
  appId: string;
  name: string;
  /** Venue accounts only: must equal workspace_local_logins.sessionVersion (bumped on every password change). */
  sv?: number;
};

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Session tokens: HS256 JWTs signed with the venue's session secret, sent as a cookie (web) or Bearer header (phones). */
class SessionService {
  private secret() {
    return new TextEncoder().encode(ENV.cookieSecret);
  }

  async signSession(payload: SessionPayload, options: { expiresInMs?: number } = {}): Promise<string> {
    const expiresAt = Math.floor((Date.now() + (options.expiresInMs ?? ONE_YEAR_MS)) / 1000);
    return new SignJWT({
      openId: payload.openId,
      appId: payload.appId,
      name: payload.name,
      ...(payload.sv !== undefined ? { sv: payload.sv } : {}),
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .sign(this.secret());
  }

  async verifySession(token: string | undefined | null): Promise<SessionPayload | null> {
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.secret(), { algorithms: ["HS256"] });
      const { openId, appId, name, sv } = payload as Record<string, unknown>;
      if (!isNonEmptyString(openId) || !isNonEmptyString(appId) || !isNonEmptyString(name)) return null;
      return { openId, appId, name, ...(typeof sv === "number" ? { sv } : {}) };
    } catch {
      return null;
    }
  }

  /** The signed-in user of a request, or ForbiddenError. Venue accounts are the only sign-in, so only their sessions count. */
  async authenticateRequest(req: Request): Promise<User> {
    if (!ENV.cookieSecret) await ensureSessionSecret().catch(() => undefined); // a server that started before its database
    const header = req.headers.authorization;
    const bearer = typeof header === "string" && header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : undefined;
    const session = await this.verifySession(bearer || currentSessionCookie(req));
    if (!session) throw ForbiddenError("Invalid session cookie");

    const user = await db.getUserByOpenId(session.openId);
    if (!user) throw ForbiddenError("User not found");

    // Only venue accounts have a session version: any other user (e.g. from the old external login) is refused here,
    // and a password change, desk reset or account deletion ends every older session.
    const current = await localSessionVersion(user.id);
    if (current === null || session.sv !== current) throw ForbiddenError("Session ended");

    await db.upsertUser({ openId: user.openId, lastSignedIn: new Date() });
    return user;
  }
}

export const sdk = new SessionService();
