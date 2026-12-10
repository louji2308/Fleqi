import { resolve } from "node:path";
import { openDatabase } from "@fleqi/workspace";
import { defaultWorkerId, runLoop } from "./loop.js";

/**
 * Job-runner entry point. Starts the durable queue loop against the product
 * database and stops cleanly on SIGINT/SIGTERM.
 */
const databasePath = resolve(process.env["FLEQI_DB_PATH"] ?? "apps/api/data/workspace.db");
const intervalMs = Number(process.env["FLEQI_JOB_INTERVAL"] ?? 15_000);
const workerId = defaultWorkerId();

const db = openDatabase(databasePath);
const abort = new AbortController();

console.log(`[worker] ${workerId} watching ${databasePath} every ${intervalMs} ms`);

void runLoop({
  db,
  workerId,
  intervalMs,
  signal: abort.signal,
  onTick(results) {
    for (const result of results) {
      console.log(`[worker] ${result.kind} ${result.subject} → ${result.outcome}: ${result.note}`);
    }
  }
}).finally(() => {
  db.close();
  process.exit(0);
});

const shutdown = () => abort.abort();
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
