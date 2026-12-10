import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.js";
import { AS_OF, CURRENT_APPROVAL_ID, seedWorkspace } from "../src/seed.js";
import { WORKSPACE_ID } from "../src/seed.js";
import {
  claimJobs,
  enqueueJob,
  listJobs,
  releaseStaleJobs,
  runDueJobs,
  runJob,
  syncDueJobs
} from "../src/jobs.js";

const HOUR = 60 * 60 * 1000;
const at = (hours: number) => new Date(Date.parse(AS_OF) + hours * HOUR).toISOString();

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  return db;
}

describe("durable job queue", () => {
  it("derives reminder and expiry jobs from a queued approval, once", () => {
    const db = store();
    expect(syncDueJobs(db, WORKSPACE_ID, AS_OF)).toBe(2);
    expect(syncDueJobs(db, WORKSPACE_ID, AS_OF)).toBe(2);
    const jobs = listJobs(db, WORKSPACE_ID);
    expect(jobs).toHaveLength(2);
    expect(new Set(jobs.map((job) => job.kind))).toEqual(new Set(["approval_reminder", "approval_expiry"]));
    expect(jobs.every((job) => job.subject === CURRENT_APPROVAL_ID)).toBe(true);
  });

  it("expires a queued approval when its window ends and leaves sent ones alone", async () => {
    const db = store();
    const results = await runDueJobs(db, { workspaceId: WORKSPACE_ID, workerId: "w1", now: at(49) });
    const expiry = results.find((result) => result.kind === "approval_expiry");
    expect(expiry?.outcome).toBe("done");
    const approval = db.prepare("SELECT state FROM approval WHERE id = ?").get(CURRENT_APPROVAL_ID) as {
      state: string;
    };
    expect(approval.state).toBe("expired");
    const sent = db.prepare("SELECT state FROM approval WHERE state = 'sent'").get() as { state: string };
    expect(sent.state).toBe("sent");

    // A second tick does not re-run the finished jobs.
    const again = await runDueJobs(db, { workspaceId: WORKSPACE_ID, workerId: "w1", now: at(50) });
    expect(again).toEqual([]);
  });

  it("leases a job to one worker and releases it after the lease", () => {
    const db = store();
    syncDueJobs(db, WORKSPACE_ID, AS_OF);
    const first = claimJobs(db, { workerId: "w1", now: at(25), limit: 5 });
    expect(first.length).toBeGreaterThan(0);
    expect(claimJobs(db, { workerId: "w2", now: at(25), limit: 5 })).toEqual([]);

    // w1 died without finishing: after the lease another worker can claim.
    expect(releaseStaleJobs(db, at(31), 5 * 60 * 1000)).toBe(first.length);
    const second = claimJobs(db, { workerId: "w2", now: at(31), limit: 5 });
    expect(second.map((job) => job.id)).toEqual(first.map((job) => job.id));
    expect(second.every((job) => job.attempts === 2)).toBe(true);
  });

  it("retries a job that ran early and backs off", async () => {
    const db = store();
    const id = enqueueJob(db, {
      workspaceId: WORKSPACE_ID,
      kind: "approval_expiry",
      subject: CURRENT_APPROVAL_ID,
      runAt: AS_OF,
      now: AS_OF
    });
    const result = (await runDueJobs(db, { workspaceId: WORKSPACE_ID, workerId: "w1", now: at(1) })).find(
      (item) => item.jobId === id
    );
    expect(result?.outcome).toBe("retried");
    const job = db.prepare("SELECT state, run_at, attempts, last_error FROM job WHERE id = ?").get(id) as {
      state: string;
      run_at: string;
      attempts: number;
      last_error: string;
    };
    expect(job.state).toBe("queued");
    expect(job.attempts).toBe(1);
    expect(job.run_at > at(1)).toBe(true);
    expect(job.last_error).toMatch(/not yet due/);
  });

  it("fails a job whose adapter is not configured instead of pretending", async () => {
    const db = store();
    const id = enqueueJob(db, {
      workspaceId: WORKSPACE_ID,
      kind: "source_sync",
      subject: "src-crm",
      runAt: AS_OF,
      now: AS_OF
    });
    const results = await runDueJobs(db, { workspaceId: WORKSPACE_ID, workerId: "w1", now: at(1) });
    const result = results.find((item) => item.jobId === id);
    expect(result?.outcome).toBe("failed");
    expect(result?.note).toMatch(/No provider credential/);
    const job = db.prepare("SELECT state FROM job WHERE id = ?").get(id) as { state: string };
    expect(job.state).toBe("failed");
  });

  it("keeps a completed job's outcome and never runs it twice", async () => {
    const db = store();
    const id = enqueueJob(db, {
      workspaceId: WORKSPACE_ID,
      kind: "approval_expiry",
      subject: CURRENT_APPROVAL_ID,
      runAt: at(49),
      now: AS_OF
    });
    const claimed = claimJobs(db, { workerId: "w1", now: at(49), limit: 1 })[0]!;
    expect(claimed.id).toBe(id);
    const result = await runJob(db, claimed, at(49));
    expect(result.outcome).toBe("done");
    const job = db.prepare("SELECT state, note FROM job WHERE id = ?").get(id) as {
      state: string;
      note: string;
    };
    expect(job.state).toBe("done");
    expect(job.note).toMatch(/expired/);
    expect(claimJobs(db, { workerId: "w2", now: at(60), limit: 1 })).toEqual([]);
  });
});


