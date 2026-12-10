import { randomUUID } from "node:crypto";
import {
  openDatabase,
  runSchedulerTick,
  type JobHandlerMap,
  type JobResult
} from "@fleqi/workspace";
import { configureSender, sendApproval } from "@fleqi/sender";

/**
 * Worker loop for the durable job queue (P-6.6).
 *
 * One tick = release stale leases, derive due jobs from workspace state, claim
 * with a lease and run. All state is in SQLite, so killing the process loses
 * only the in-flight lease, which another worker reclaims after `leaseMs`.
 *
 * The send handler is registered here, where the sender's configuration and
 * credentials live; the workspace package owns only the queue.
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
  handlers?: JobHandlerMap;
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

/**
 * The send handler: re-checks the approval inside `sendApproval`, then delivers
 * through the configured port. Dry-run is the default; a live SES send requires
 * the explicit environment gate in `configureSender`.
 */
export function senderHandlers(env: NodeJS.ProcessEnv = process.env): JobHandlerMap {
  return {
    async send_retry(db, job, now) {
      const configured = configureSender(env);
      if (!configured.ok) return { error: configured.error, terminal: true };
      const outcome = await sendApproval(db, {
        workspaceId: job.workspace_id,
        approvalId: job.subject,
        now,
        ...configured.config
      });
      if (!outcome.ok) {
        const terminal =
          outcome.error.code === "E_NOT_FOUND" ||
          outcome.error.code === "E_FORBIDDEN" ||
          outcome.error.code === "E_HOLDOUT";
        return { error: outcome.error.message, terminal };
      }
      return {
        note: outcome.delivered
          ? `Delivered to ${outcome.to} via ${outcome.provider} (${outcome.providerMessageId}).`
          : `Archived for ${outcome.to} (dry run, nothing delivered; ${outcome.providerMessageId}).`
      };
    }
  };
}

/** One tick, exported so tests run the real scheduler without timers. */
export async function tick(
  options: Pick<LoopOptions, "db" | "workerId" | "now" | "handlers">
): Promise<JobResult[]> {
  const now = options.now ?? (() => new Date().toISOString());
  return runSchedulerTick(options.db, {
    workerId: options.workerId,
    now: now(),
    handlers: options.handlers ?? senderHandlers()
  });
}

export async function runLoop(options: LoopOptions): Promise<void> {
  let ticks = 0;
  while (!options.signal?.aborted) {
    options.onTick?.(await tick(options));
    ticks += 1;
    if (options.maxTicks !== undefined && ticks >= options.maxTicks) return;
    await sleep(options.intervalMs, options.signal);
  }
}

export function defaultWorkerId(): string {
  return `${process.env["FLEQI_WORKER_ID"] ?? `worker-${process.pid}-${randomUUID().slice(0, 8)}`}`;
}
