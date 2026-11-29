// auth.* procedures: the current user, sign out, and venue accounts (mobile number + password on this server).
import { z } from "zod";

import type { User } from "../../drizzle/schema";
import { ONE_YEAR_MS } from "../../shared/const";
import type { TrpcContext } from "../_core/context";
import { getSessionCookieName, getSessionCookieOptions } from "../_core/cookies";
import { sdk } from "../_core/sdk";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { loginLocal, rateLimitAuth, registerLocal, requireSessionSecret, sessionAppId } from "./local";
import { changePassword, resetWithCode } from "./local-manage";

let warnedProxy = false;
/** The client's address as Express resolved it (TRUST_PROXY decides whether X-Forwarded-For is believed). */
function clientAddress(ctx: TrpcContext) {
  if (!warnedProxy && ctx.req.headers?.["x-forwarded-for"] && !ctx.req.app?.get?.("trust proxy")) {
    warnedProxy = true;
    console.warn("[auth] requests arrive through a proxy but TRUST_PROXY is not set: every client shares one rate-limit bucket");
  }
  return ctx.req.ip ?? ctx.req.socket?.remoteAddress ?? "unknown";
}

/** Same session as the external login: a signed token (Bearer on phones) and the session cookie (web). */
async function startSession(ctx: TrpcContext, user: User, sessionVersion: number) {
  const sessionToken = await sdk.signSession({ openId: user.openId, appId: sessionAppId(), name: user.name || "Dske", sv: sessionVersion }, { expiresInMs: ONE_YEAR_MS });
  ctx.res.cookie?.(getSessionCookieName(ctx.req), sessionToken, { ...getSessionCookieOptions(ctx.req), maxAge: ONE_YEAR_MS });
  return { sessionToken, user: { id: user.id, openId: user.openId, name: user.name, email: user.email, loginMethod: user.loginMethod, role: user.role, lastSignedIn: user.lastSignedIn } };
}

export const authRouter = router({
  me: publicProcedure.query((opts) => opts.ctx.user),
  register: publicProcedure
    .input(z.object({ name: z.string().max(200), phone: z.string().max(40), password: z.string().max(400) }))
    .mutation(async ({ ctx, input }) => {
      await requireSessionSecret();
      rateLimitAuth(clientAddress(ctx));
      return startSession(ctx, await registerLocal(input), 1);
    }),
  login: publicProcedure
    .input(z.object({ phone: z.string().max(40), password: z.string().max(400) }))
    .mutation(async ({ ctx, input }) => {
      await requireSessionSecret();
      rateLimitAuth(clientAddress(ctx));
      const { user, sessionVersion } = await loginLocal(input);
      return startSession(ctx, user, sessionVersion);
    }),
  /** Forgot the password: the desk's single-use code + a new password the customer chooses. */
  resetWithCode: publicProcedure
    .input(z.object({ phone: z.string().max(40), code: z.string().max(40), password: z.string().max(400) }))
    .mutation(async ({ ctx, input }) => {
      await requireSessionSecret();
      rateLimitAuth(clientAddress(ctx));
      const { user, sessionVersion } = await resetWithCode(input);
      return startSession(ctx, user, sessionVersion);
    }),
  /** Signs out every other device; this one gets a fresh session. */
  changePassword: protectedProcedure
    .input(z.object({ current: z.string().max(400), next: z.string().max(400) }))
    .mutation(async ({ ctx, input }) => {
      await requireSessionSecret();
      rateLimitAuth(clientAddress(ctx));
      return startSession(ctx, ctx.user, await changePassword(ctx.user.id, input));
    }),
  logout: publicProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie(getSessionCookieName(ctx.req), { ...getSessionCookieOptions(ctx.req), maxAge: -1 });
    return { success: true } as const;
  }),
});
