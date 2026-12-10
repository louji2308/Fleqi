import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { serve } from "@hono/node-server";
import { countUsers, openDatabase } from "@fleqi/workspace";
import { createApp } from "./app.js";
import { ConfigError, readApiConfig } from "./config.js";

/**
 * Node entry point. One process, one SQLite writer (INV-19).
 *
 *   FLEQI_DB_PATH           database file (default apps/api/data/workspace.db)
 *   FLEQI_PORT              HTTP port (default 4000)
 *   FLEQI_ORIGIN            comma-separated browser origins (default the dev SPA)
 *   FLEQI_SECURE_COOKIES    "1" when served over HTTPS
 *   FLEQI_SSE_HEARTBEAT_MS  SSE heartbeat (default 15000, 0 disables)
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

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[api] listening on http://localhost:${info.port}`);
  console.log(`[api] workspace ${config.databasePath}`);
  console.log(`[api] allowed origins ${config.origins.join(", ") || "(same-origin only)"}`);
  console.log(`[api] ${countUsers(db) === 0 ? "sign-up open (no accounts yet)" : "sign-up closed"}`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
