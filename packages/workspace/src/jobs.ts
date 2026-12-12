import type { DatabaseSync } from "node:sqlite";
import { sha256Hex, uuidFromHex } from "./hash.js";

/**
 * Durable job queue and runner.
 *
 * Jobs live in SQLite, so a restart loses nothing: a worker claims a due job
 * with a lease, runs it once, and records the outcome. A crashed worker's
 * lease is released after `leaseMs` and the job is retried (bounded by
 * `max_attempts`). Every side effect is a workspace function, so the runner is
 * the scheduler, not a second writer of business state.
 *
 * Handlers that need an external adapter that is not built yet (sender,
 * measurement, source pulls) fail with an explicit "not configured" error
 * instead of pretending to have run.
 */

export type JobKind =
  | "approval_expiry"
  | "approval_reminder"
  | "mission_window"
  | "source_sync"
  | "send_retry"
  | "measurement_poll"
  | "agent_run";

export type JobState = "queued" | "running" | "done" | "failed" | "cancelled";

export type JobRow = {
  id: string;
  workspace_id: string;
  kind: JobKind;
  subject: string;
  payload: string;
  state: JobState;
  run_at: string;
  attempts: number;
  max_attempts: number;
  locked_at: string | null;
  locked_by: string | null;
  last_error: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type JobResult = {
  jobId: string;
  kind: JobKind;
  subject: string;
  outcome: "done" | "retried" | "failed";
  note: string;
};

function one<T>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

function all<T>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  return db.prepare(sql).all(...params) as T[];
}

/** Idempotent enqueue: the identity is content-addressed, so the same due work cannot duplicate. */
export function enqueueJob(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    kind: JobKind;
    subject: string;
    runAt: string;
    payload?: unknown;
    maxAttempts?: number;
    now: string;
  }
): string {
  const id = uuidFromHex(
    sha256Hex(`fleqi/job/${input.workspaceId}/${input.kind}/${input.subject}/${input.runAt}`)
  );
  db.prepare(
    `INSERT INTO job (id, workspace_id, kind, subject, payload, state, run_at, attempts, max_attempts,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING`
  ).run(
    id,
    input.workspaceId,
    input.kind,
    input.subject,
    JSON.stringify(input.payload ?? {}),
    input.runAt,
    input.maxAttempts ?? 3,
    input.now,
    input.now
  );
  return id;
}

/**
 * Derive the jobs implied by current state: approval reminders and expiry for
 * every queued approval, and a window check for every confirmed mission.
 * Safe to call on every tick; identities are unique.
 */
export function syncDueJobs(
  db: DatabaseSync,
  workspaceId: string,
  now: string,
  options: { sourceProviders?: string[]; measurementMailbox?: string } = {}
): number {
  let queued = 0;
  const approvals = all<{ id: string; reminder_at: string; expires_at: string }>(
    db,
    "SELECT id, reminder_at, expires_at FROM approval WHERE workspace_id = ? AND state = 'queued'",
    workspaceId
  );
  for (const approval of approvals) {
    enqueueJob(db, {
      workspaceId,
      kind: "approval_reminder",
      subject: approval.id,
      runAt: approval.reminder_at,
      now
    });
    enqueueJob(db, {
      workspaceId,
      kind: "approval_expiry",
      subject: approval.id,
      runAt: approval.expires_at,
      now
    });
    queued += 2;
  }
  const missions = all<{ id: string; window_end: string }>(
    db,
    "SELECT id, window_end FROM mission WHERE workspace_id = ? AND status IN ('confirmed','running')",
    workspaceId
  );
  for (const mission of missions) {
    enqueueJob(db, {
      workspaceId,
      kind: "mission_window",
      subject: mission.id,
      runAt: mission.window_end,
      now
    });
    queued += 1;
  }
  // Sending exists only on the live path: the labelled sample keeps its
  // synchronous simulated window in advanceMission.
  const workspace = one<{ mode: string }>(db, "SELECT mode FROM workspace WHERE id = ?", workspaceId);
  if (workspace?.mode === "live") {
    const approved = all<{ id: string; approved_at: string | null }>(
      db,
      "SELECT id, approved_at FROM approval WHERE workspace_id = ? AND state = 'approved'",
      workspaceId
    );
    for (const approval of approved) {
      enqueueJob(db, {
        workspaceId,
        kind: "send_retry",
        subject: approval.id,
        runAt: approval.approved_at ?? now,
        now
      });
      queued += 1;
    }
    // Provider sync runs at most once per 15-minute bucket per provider.
    const bucket = new Date(Math.floor(Date.parse(now) / 900_000) * 900_000).toISOString();
    for (const provider of options.sourceProviders ?? []) {
      enqueueJob(db, {
        workspaceId,
        kind: "source_sync",
        subject: provider,
        runAt: bucket,
        now
      });
      queued += 1;
    }
    // Inbound mail is polled on the same bucket; the cursor inside the handler
    // makes a repeated poll cheap and idempotent.
    if (options.measurementMailbox) {
      enqueueJob(db, {
        workspaceId,
        kind: "measurement_poll",
        subject: options.measurementMailbox,
        runAt: bucket,
        now
      });
      queued += 1;
    }
  }
  return queued;
}

/** Release leases held by a worker that died, so another worker can retry. */
export function releaseStaleJobs(db: DatabaseSync, now: string, leaseMs: number): number {
  const cutoff = new Date(Date.parse(now) - leaseMs).toISOString();
  const result = db
    .prepare(
      `UPDATE job SET state = 'queued', locked_at = NULL, locked_by = NULL, updated_at = ?
        WHERE state = 'running' AND locked_at < ?`
    )
    .run(now, cutoff);
  return Number(result.changes);
}

/** Claim up to `limit` due jobs for this worker. Each claim is one conditional update. */
export function claimJobs(
  db: DatabaseSync,
  input: { workerId: string; now: string; limit: number }
): JobRow[] {
  const candidates = all<{ id: string }>(
    db,
    `SELECT id FROM job WHERE state = 'queued' AND run_at <= ?
      ORDER BY run_at, created_at LIMIT ?`,
    input.now,
    input.limit
  );
  const claimed: JobRow[] = [];
  for (const candidate of candidates) {
    const result = db
      .prepare(
        `UPDATE job SET state = 'running', locked_at = ?, locked_by = ?, attempts = attempts + 1, updated_at = ?
          WHERE id = ? AND state = 'queued'`
      )
      .run(input.now, input.workerId, input.now, candidate.id);
    if (Number(result.changes) === 1) {
      const row = one<JobRow>(db, "SELECT * FROM job WHERE id = ?", candidate.id);
      if (row) claimed.push(row);
    }
  }
  return claimed;
}

function finishJob(db: DatabaseSync, jobId: string, now: string, note: string): void {
  db.prepare(
    `UPDATE job SET state = 'done', locked_at = NULL, locked_by = NULL, last_error = NULL, note = ?, updated_at = ?
      WHERE id = ?`
  ).run(note, now, jobId);
}

function failJob(
  db: DatabaseSync,
  job: JobRow,
  now: string,
  message: string,
  options: { terminal?: boolean } = {}
): "retried" | "failed" {
  const exhausted = options.terminal === true || job.attempts >= job.max_attempts;
  if (exhausted) {
    db.prepare(
      `UPDATE job SET state = 'failed', locked_at = NULL, locked_by = NULL, last_error = ?, updated_at = ?
        WHERE id = ?`
    ).run(message, now, job.id);
    return "failed";
  }
  // Exponential backoff from the attempt count: 1, 5, 25 minutes…
  const delayMs = Math.min(5 ** job.attempts, 3600) * 60 * 1000;
  const nextAt = new Date(Date.parse(now) + delayMs).toISOString();
  db.prepare(
    `UPDATE job SET state = 'queued', run_at = ?, locked_at = NULL, locked_by = NULL, last_error = ?, updated_at = ?
      WHERE id = ?`
  ).run(nextAt, message, now, job.id);
  return "retried";
}

type HandlerOutcome = { note: string } | { error: string; terminal?: boolean };

/**
 * Adapter-provided handlers. The queue in this package owns scheduling and
 * state; a deployable can register the handler that needs its own credentials
 * (for example the sender) without making the workspace package depend on it.
 */
export type JobHandler = (
  db: DatabaseSync,
  job: JobRow,
  now: string
) => HandlerOutcome | Promise<HandlerOutcome>;
export type JobHandlerMap = Partial<Record<JobKind, JobHandler>>;

async function handle(
  db: DatabaseSync,
  job: JobRow,
  now: string,
  handlers?: JobHandlerMap
): Promise<HandlerOutcome> {
  const custom = handlers?.[job.kind];
  if (custom) return custom(db, job, now);
  switch (job.kind) {
    case "approval_expiry": {
      const approval = one<{ id: string; state: string; expires_at: string }>(
        db,
        "SELECT id, state, expires_at FROM approval WHERE id = ? AND workspace_id = ?",
        job.subject,
        job.workspace_id
      );
      if (!approval) return { note: "Approval no longer exists; nothing to expire." };
      if (approval.state !== "queued") return { note: `Approval is ${approval.state}; untouched.` };
      if (approval.expires_at > now) {
        return { error: `Approval window ends at ${approval.expires_at}; not yet due.` };
      }
      db.prepare("UPDATE approval SET state = 'expired' WHERE id = ? AND state = 'queued'").run(approval.id);
      db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
        now,
        "runner:approval_expiry",
        "approval.expired",
        `${approval.id} expired at ${approval.expires_at} without a review.`
      );
      return { note: "Approval expired; a fresh review is required." };
    }
    case "approval_reminder": {
      const approval = one<{ id: string; state: string }>(
        db,
        "SELECT id, state FROM approval WHERE id = ? AND workspace_id = ?",
        job.subject,
        job.workspace_id
      );
      if (!approval || approval.state !== "queued") {
        return { note: `Approval is ${approval?.state ?? "gone"}; no reminder needed.` };
      }
      // No notification channel is built yet: record the reminder as a durable
      // decision-log entry instead of claiming an email was sent.
      db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
        now,
        "runner:approval_reminder",
        "approval.reminder_due",
        `${approval.id} is still queued at its reminder time; no notification channel is configured.`
      );
      return { note: "Reminder recorded; no notification channel is configured." };
    }
    case "mission_window": {
      const mission = one<{ id: string; status: string; window_end: string }>(
        db,
        "SELECT id, status, window_end FROM mission WHERE id = ? AND workspace_id = ?",
        job.subject,
        job.workspace_id
      );
      if (!mission) return { note: "Mission no longer exists." };
      if (mission.status !== "confirmed" && mission.status !== "running") {
        return { note: `Mission is ${mission.status}; no window check needed.` };
      }
      if (mission.window_end > now) return { error: `Window ends at ${mission.window_end}; not yet due.` };
      db.prepare("UPDATE mission SET status = 'running' WHERE id = ? AND status = 'confirmed'").run(mission.id);
      db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
        now,
        "runner:mission_window",
        "mission.window_elapsed",
        `${mission.id} reached its window end; measurement is pending until an inbound channel is configured.`
      );
      return { note: "Window elapsed; mission running, measurement pending." };
    }
    case "source_sync":
      return { error: "No provider credential is configured for source sync.", terminal: true };
    case "send_retry":
      return { error: "The sender adapter is not configured.", terminal: true };
    case "measurement_poll":
      return { error: "No inbound measurement channel (IMAP/webhook) is configured.", terminal: true };
    case "agent_run":
      return { error: "The agent runner is not configured.", terminal: true };
    default: {
      const _never: never = job.kind;
      return { error: `Unknown job kind ${String(_never)}`, terminal: true };
    }
  }
}

/** Run one claimed job and persist its outcome. */
export async function runJob(
  db: DatabaseSync,
  job: JobRow,
  now: string,
  handlers?: JobHandlerMap
): Promise<JobResult> {
  const outcome = await handle(db, job, now, handlers);
  if ("note" in outcome) {
    finishJob(db, job.id, now, outcome.note);
    return { jobId: job.id, kind: job.kind, subject: job.subject, outcome: "done", note: outcome.note };
  }
  const state = failJob(db, job, now, outcome.error, { terminal: outcome.terminal });
  return {
    jobId: job.id,
    kind: job.kind,
    subject: job.subject,
    outcome: state,
    note: outcome.error
  };
}

/**
 * One scheduler tick: release stale leases, derive jobs, claim and run.
 * Returns what happened so the caller can log or assert it.
 */
export async function runDueJobs(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    workerId: string;
    now: string;
    limit?: number;
    leaseMs?: number;
    handlers?: JobHandlerMap;
    sourceProviders?: string[];
    measurementMailbox?: string;
  }
): Promise<JobResult[]> {
  releaseStaleJobs(db, input.now, input.leaseMs ?? 5 * 60 * 1000);
  syncDueJobs(db, input.workspaceId, input.now, {
    sourceProviders: input.sourceProviders,
    measurementMailbox: input.measurementMailbox
  });
  const claimed = claimJobs(db, {
    workerId: input.workerId,
    now: input.now,
    limit: input.limit ?? 20
  });
  const results: JobResult[] = [];
  for (const job of claimed) results.push(await runJob(db, job, input.now, input.handlers));
  return results;
}

/** One scheduler tick across every workspace on this node. */
export async function runSchedulerTick(
  db: DatabaseSync,
  input: {
    workerId: string;
    now: string;
    limitPerWorkspace?: number;
    leaseMs?: number;
    handlers?: JobHandlerMap;
    sourceProviders?: string[];
    measurementMailbox?: string;
  }
): Promise<JobResult[]> {
  const workspaces = all<{ id: string }>(db, "SELECT id FROM workspace ORDER BY created_at");
  const results: JobResult[] = [];
  for (const workspace of workspaces) {
    results.push(
      ...(await runDueJobs(db, {
        workspaceId: workspace.id,
        workerId: input.workerId,
        now: input.now,
        limit: input.limitPerWorkspace ?? 20,
        leaseMs: input.leaseMs,
        handlers: input.handlers,
        sourceProviders: input.sourceProviders,
        measurementMailbox: input.measurementMailbox
      }))
    );
  }
  return results;
}

/** Read jobs for tests and diagnostics (newest first). */
export function listJobs(db: DatabaseSync, workspaceId: string, state?: JobState): JobRow[] {
  return state
    ? all<JobRow>(db, "SELECT * FROM job WHERE workspace_id = ? AND state = ? ORDER BY created_at", workspaceId, state)
    : all<JobRow>(db, "SELECT * FROM job WHERE workspace_id = ? ORDER BY created_at", workspaceId);
}
