// One address for everything at the venue: when the web app has been exported (`pnpm venue:build` → dist/web), the
// API server also serves it, so an iPhone opens http://<venue-pc>:3000 in Safari and the API is the same origin.
// Registered after the API routes: /api/* is always answered by the API.
import { existsSync } from "node:fs";
import path from "node:path";
import express, { type Express } from "express";

/** The exported web app's folder when there is one (venue mode), else null. */
export function webAppDir(): string | null {
  const dir = path.resolve(process.env.WEB_DIST ?? "dist/web");
  return existsSync(path.join(dir, "index.html")) ? dir : null;
}

export function serveWebApp(app: Express): string | null {
  const dir = webAppDir();
  if (!dir) return null;
  const index = path.join(dir, "index.html");
  app.use(express.static(dir, {
    extensions: ["html"],
    setHeaders: (res, file) => {
      // Hashed bundles never change; pages must be re-checked so an update reaches phones on the next open.
      res.setHeader("Cache-Control", file.includes(`${path.sep}_expo${path.sep}static${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache");
    },
  }));
  // Any other page (a deep link, a refresh on /staff/customers): the app's own router takes it from index.html.
  app.get(/^\/(?!api(\/|$)).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(index);
  });
  return dir;
}
