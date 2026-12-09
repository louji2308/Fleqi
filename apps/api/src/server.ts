import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { countUsers, openDatabase } from "@fleqi/workspace";
import { createApp } from "./app.js";

/**
 * Node entry point. One process, one SQLite writer (INV-19).
 *
 *   FLEQI_DB_PATH  database file (default apps/api/data/workspace.db)
 *   FLEQI_PORT     HTTP port (default 4000)
 *   FLEQI_ORIGIN   comma-separated browser origins (default the dev SPA)
 *   FLEQI_SECURE_COOKIES  set to "1" when served over HTTPS
 *
 * No sample data is written on boot. A fresh database starts with sign-up
 * open; the first account owns an empty workspace. The Kestrel sample is loaded
 * only by the explicit labelled action, so production never begins simulated.
 */
const port = Number(process.env["FLEQI_PORT"] ?? 4000);
const databasePath = resolve(process.env["FLEQI_DB_PATH"] ?? "apps/api/data/workspace.db");
const origins = (process.env["FLEQI_ORIGIN"] ?? "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

mkdirSync(dirname(databasePath), { recursive: true });
const db = openDatabase(databasePath);

const { app } = createApp({
  db,
  allowedOrigins: origins,
  heartbeatMs: 15_000,
  secureCookies: process.env["FLEQI_SECURE_COOKIES"] === "1"
});

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[api] listening on http://localhost:${info.port}`);
  console.log(`[api] workspace ${databasePath}`);
  console.log(`[api] allowed origins ${origins.join(", ") || "(same-origin only)"}`);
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
