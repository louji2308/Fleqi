import { randomUUID } from "node:crypto";
import {
  openDatabase,
  runSchedulerTick,
  type JobResult
} from "@fleqi/workspace";

/**
 * Worker loop for the durable job queue (P-6.6).
 *
 * One tick = release stale leases, derive due jobs from workspace state, claim
 * with a lease and run. All state is in SQLite, so killing the process loses
 * only the in-flight lease, which another worker reclaims after `leaseMs`.
 *
 *   FLEQI_DB_PATH      database file (default apps/api/data/workspace.db)
 *   FLEQI_JOB_INTERVAL tick interval in ms (default 15000)
 *   FLEQI_WORKER_ID    stable worker name (default hostname-pid-random)
 */

export type LoopOptions = {
  db: ReturnType<typeof openDatabase>;
  workerId: string;
  intervalMs: number;
  now?: () => string;
  signal?: AbortSignal;
  onTick?: (results: JobResult[]) => void;
  /** Stop after this many ticks (tests). Omit to run until the signal aborts. */
  maxTicks?: number;
};

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** One tick, exported so tests run the real scheduler without timers. */
export function tick(options: Pick<LoopOptions, "db" | "workerId" | "now">): JobResult[] {
  const now = options.now ?? (() => new Date().toISOString());
  return runSchedulerTick(options.db, { workerId: options.workerId, now: now() });
}

export async function runLoop(options: LoopOptions): Promise<void> {
  let ticks = 0;
  while (!options.signal?.aborted) {
    options.onTick?.(tick(options));
    ticks += 1;
    if (options.maxTicks !== undefined && ticks >= options.maxTicks) return;
    await sleep(options.intervalMs, options.signal);
  }
}

export function defaultWorkerId(): string {
  return `${process.env["FLEQI_WORKER_ID"] ?? `worker-${process.pid}-${randomUUID().slice(0, 8)}`}`;
}
