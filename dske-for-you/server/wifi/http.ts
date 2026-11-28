import express, { type Express } from "express";

import { createRateLimiter } from "../workspace/rate-limit";
import { hotspotLoggedInPage, hotspotLoginPage } from "./login-page";
import { routerSync } from "./sync";

// One router syncs every 15 s; 60/min per address leaves room for retries and blocks key guessing.
const routerLimiter = createRateLimiter({ max: 60, windowMs: 60_000, maxKeys: 1000 });

/** Registered BEFORE the JSON/urlencoded parsers so the router's plain-text body reaches us untouched. */
export function registerWifiRoutes(app: Express) {
  // Public hotspot pages (no secrets inside). The router fetches them during setup.
  app.get("/api/wifi/login.html", (_req, res) => void res.type("text/html").set("Cache-Control", "public, max-age=300").send(hotspotLoginPage(process.env.PUBLIC_APP_URL?.trim() || undefined)));
  app.get("/api/wifi/alogin.html", (_req, res) => void res.type("text/html").set("Cache-Control", "public, max-age=300").send(hotspotLoggedInPage()));
  app.post("/api/wifi/sync", express.text({ type: () => true, limit: "64kb" }), async (req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store");
    if (!routerLimiter.hit(`ip:${req.ip ?? "unknown"}`)) return void res.status(429).send("DSKE/1 slow-down\nend\n");
    try {
      const key = req.get("x-dske-router-key") ?? undefined;
      const result = await routerSync(typeof req.body === "string" ? req.body : "", key);
      res.status(result.status).send(result.text);
    } catch (error) {
      // Never half-answer: without "end" the router changes nothing.
      console.error("[wifi] sync failed:", error instanceof Error ? error.message : "unknown error");
      res.status(500).send("DSKE/1 error\n");
    }
  });
}
