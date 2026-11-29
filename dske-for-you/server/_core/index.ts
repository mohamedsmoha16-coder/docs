import "dotenv/config";
import express from "express";
import { ensureSessionSecret } from "../auth/secret";
import { serveWebApp, webAppDir } from "./web-app";
import { createServer } from "http";
import { createServer as createHttpsServer } from "https";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { createCorsMiddleware } from "./cors";
import { clearLegacySessionCookie } from "./cookies";
import { startWorkspaceSweeper } from "../workspace/sweeper";
import { registerWifiRoutes } from "../wifi/http";
import { ensureVenueTls, setActiveVenueTls } from "../wifi/venue-tls";

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Client addresses (rate limits): 0 = direct connections (a venue PC on the LAN). Behind a proxy set TRUST_PROXY to
  // the exact number of proxy hops; "true" would let any client fake its address with X-Forwarded-For.
  const proxyHops = Number(process.env.TRUST_PROXY ?? 0);
  if (Number.isInteger(proxyHops) && proxyHops > 0) app.set("trust proxy", proxyHops);

  app.use(createCorsMiddleware(undefined, undefined, webAppDir() !== null)); // same-origin only when we serve the web app
  app.use(clearLegacySessionCookie());

  // API inputs are a few KB (codes, amounts, phone numbers); a small cap blocks memory-exhaustion requests.
  registerWifiRoutes(app); // plain-text router protocol: must run before the JSON/form parsers
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ limit: "100kb", extended: true }));

  registerStorageProxy(app);
  registerOAuthRoutes(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  const port = parseInt(process.env.PORT || "3000");
  const web = serveWebApp(app);
  if (web) console.log(`[web] serving the web app from ${web}`);

  // Venue accounts need a session signing secret: JWT_SECRET, or one generated once and kept in the database.
  const secret = await ensureSessionSecret().catch((error) => { console.error("[auth] session secret unavailable", error instanceof Error ? error.message : error); return "unavailable" as const; });
  console.log(`[auth] session secret: ${secret === "env" ? "from JWT_SECRET" : secret === "unavailable" ? "missing (no database yet)" : "kept in the database"}`);

  server.listen(port, () => {
    console.log("[api] server listening");
    startWorkspaceSweeper();
  });

  // Venue mode: the router reaches this PC over HTTPS with the venue's own certificate (no public domain needed).
  // VENUE_TLS=on|off overrides; it is on by default when this server serves the web app.
  if ((process.env.VENUE_TLS ?? (web ? "on" : "off")) === "on") {
    try {
      const tls = ensureVenueTls();
      createHttpsServer({ key: tls.keyPem, cert: tls.certPem }, app).listen(tls.port, () => {
        setActiveVenueTls(tls);
        console.log(`[router] HTTPS for the venue router on :${tls.port} — addresses ${tls.ips.join(", ")} — venue CA ${tls.caFingerprint.slice(0, 16)}…`);
      });
    } catch (error) {
      console.error("[router] venue HTTPS not started:", error instanceof Error ? error.message : error);
    }
  }
}

startServer().catch(() => {
  console.error("[api] server failed to start");
});
