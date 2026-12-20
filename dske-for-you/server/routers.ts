import { authRouter } from "./auth/router";
import { router } from "./_core/trpc";
import { workspaceRouter } from "./workspace/router";

export const appRouter = router({
  // All API routes live under /api/ so the gateway can route them (see server/_core/index.ts).
  auth: authRouter, // server/auth/router.ts: me, sign out, venue accounts
  workspace: workspaceRouter,
});

export type AppRouter = typeof appRouter;
