import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { countUsers, openDatabase } from "@fleqi/workspace";
import { createApp } from "./app.js";
import { ConfigError, readApiConfig } from "./config.js";

/**
 * Node entry point. One process, one SQLite writer (INV-19).
 *
 *   FLEQI_DB_PATH           database file (default apps/api/data/workspace.db)
 *   FLEQI_PORT              HTTP port (default 4000; PORT is accepted too)
 *   FLEQI_ORIGIN            comma-separated browser origins (default the dev SPA)
 *   FLEQI_SECURE_COOKIES    "1" when served over HTTPS
 *   FLEQI_SSE_HEARTBEAT_MS  SSE heartbeat (default 15000, 0 disables)
 *   FLEQI_WEB_DIR           built SPA directory to serve on this same origin
 *   FLEQI_WORKER            "1" runs the durable job loop inside this process
 *
 * No sample data is written on boot. A fresh database starts with sign-up
 * open; the first account owns an empty workspace. The Kestrel sample is loaded
 * only by the explicit labelled action, so production never begins simulated.
 */
let config;
try {
  config = readApiConfig(process.env);
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(`[api] ${error.message}`);
    process.exit(2);
  }
  throw error;
}

mkdirSync(dirname(config.databasePath), { recursive: true });
const db = openDatabase(config.databasePath);

const { app } = createApp({
  db,
  allowedOrigins: config.origins,
  heartbeatMs: config.heartbeatMs,
  secureCookies: config.secureCookies
});

/**
 * Single-origin deployment: serve the built SPA from the API process so the
 * browser calls `/v1` on its own origin (no CORS, no cross-site cookie).
 * `/v1` paths are left to the API, including its JSON 404.
 */
const webDir = process.env["FLEQI_WEB_DIR"];
if (webDir) {
  const root = resolve(process.cwd(), webDir);
  app.use("/*", async (c, next) => {
    if (c.req.path === "/v1" || c.req.path.startsWith("/v1/")) return next();
    return serveStatic({ root })(c, next);
  });
  app.get("*", async (c, next) => {
    if (c.req.path === "/v1" || c.req.path.startsWith("/v1/")) return next();
    return serveStatic({ root, path: "index.html" })(c, next);
  });
}

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[api] listening on http://localhost:${info.port}`);
  console.log(`[api] workspace ${config.databasePath}`);
  console.log(`[api] allowed origins ${config.origins.join(", ") || "(same-origin only)"}`);
  if (webDir) console.log(`[api] serving SPA from ${resolve(process.cwd(), webDir)}`);
  console.log(`[api] ${countUsers(db) === 0 ? "sign-up open (no accounts yet)" : "sign-up closed"}`);
});

/**
 * Single-node hosting: the durable queue loop can run next to the API, on the
 * same SQLite writer, when the host has only one persistent disk. Leases and
 * idempotent enqueue still apply, so this is the same queue as the standalone
 * worker, not a second implementation.
 */
const workerAbort = new AbortController();
let workerDone: Promise<void> | undefined;
if (process.env["FLEQI_WORKER"] === "1") {
  const intervalMs = Number(process.env["FLEQI_JOB_INTERVAL"] ?? 15_000);
  void import("@fleqi/worker/jobs").then(({ defaultWorkerId, runLoop }) => {
    const workerId = defaultWorkerId();
    console.log(`[worker] ${workerId} runs in this process every ${intervalMs} ms`);
    workerDone = runLoop({
      db,
      workerId,
      intervalMs,
      signal: workerAbort.signal,
      onTick(results) {
        for (const result of results) {
          console.log(`[worker] ${result.kind} ${result.subject} → ${result.outcome}: ${result.note}`);
        }
      }
    });
  });
}

const shutdown = () => {
  workerAbort.abort();
  server.close(() => {
    void (workerDone ?? Promise.resolve()).finally(() => {
      db.close();
      process.exit(0);
    });
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
