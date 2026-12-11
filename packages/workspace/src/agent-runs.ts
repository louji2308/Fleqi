import type { DatabaseSync } from "node:sqlite";
import {
  AgentRunSchema,
  LlmCallSchema,
  RunResultSchema,
  RunStepSchema,
  VerdictRecordSchema,
  type AgentRun,
  type LlmCall,
  type RunResult,
  type RunStep,
  type VerdictRecord
} from "@fleqi/domain";

/**
 * Durable agent-run ledger.
 *
 * The exact domain objects are validated, stored verbatim as JSON, and read
 * back through the same schemas. The table is append-only: a run closes once,
 * a step index cannot be reused, and nothing is appended after close. The
 * adapter that implements the runtime's `RunLedgerPort` lives in apps/worker;
 * this module owns the store.
 */

export type StoreResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

function refuse<T>(code: string, message: string): StoreResult<T> {
  return { ok: false, code, message };
}

function one<T>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function openAgentRun(db: DatabaseSync, run: AgentRun): StoreResult<AgentRun> {
  const parsed = AgentRunSchema.safeParse(run);
  if (!parsed.success) return refuse("E_VALIDATION", "The run does not match the agent-run contract.");
  if (one(db, "SELECT run_id FROM agent_run WHERE run_id = ?", parsed.data.run_id)) {
    return refuse("E_STATE_CONFLICT", "This run id already exists.");
  }
  db.prepare(
    `INSERT INTO agent_run (run_id, workspace_id, agent, status, started_at, closed_at, stop_reason, run_json)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`
  ).run(
    parsed.data.run_id,
    parsed.data.workspace_id,
    parsed.data.agent,
    parsed.data.status,
    parsed.data.started_at,
    JSON.stringify(parsed.data)
  );
  return { ok: true, value: parsed.data };
}

export function appendAgentStep(
  db: DatabaseSync,
  step: RunStep,
  detail?: Record<string, unknown>
): StoreResult<RunStep> {
  const parsed = RunStepSchema.safeParse(step);
  if (!parsed.success) return refuse("E_VALIDATION", "The step does not match the run-step contract.");
  const run = one<{ status: string }>(db, "SELECT status FROM agent_run WHERE run_id = ?", parsed.data.run_id);
  if (!run) return refuse("E_STATE_CONFLICT", "Unknown run.");
  if (run.status === "closed") return refuse("E_RUN_CLOSED", "The run is closed; no step can be appended.");
  const count = one<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM agent_run_step WHERE run_id = ?",
    parsed.data.run_id
  );
  if (parsed.data.step_index !== Number(count?.n ?? 0)) {
    return refuse("E_STATE_CONFLICT", `Step index ${parsed.data.step_index} is not the next append (${count?.n ?? 0}).`);
  }
  db.prepare(
    `INSERT INTO agent_run_step (run_id, step_index, name, status, appended_at, step_json, detail_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    parsed.data.run_id,
    parsed.data.step_index,
    parsed.data.name,
    parsed.data.status,
    parsed.data.ended_at ?? parsed.data.started_at,
    JSON.stringify(parsed.data),
    detail === undefined ? null : JSON.stringify(detail)
  );
  return { ok: true, value: parsed.data };
}

export function closeAgentRun(
  db: DatabaseSync,
  input: { run_id: string; stop_reason: RunResult["stop_reason"]; closed_at: string }
): StoreResult<RunResult> {
  const runRow = one<{ status: string; run_json: string }>(
    db,
    "SELECT status, run_json FROM agent_run WHERE run_id = ?",
    input.run_id
  );
  if (!runRow) return refuse("E_STATE_CONFLICT", "Unknown run.");
  if (runRow.status === "closed") return refuse("E_RUN_CLOSED", "The run is already closed.");
  const steps = db
    .prepare("SELECT step_json FROM agent_run_step WHERE run_id = ? ORDER BY step_index")
    .all(input.run_id) as Array<{ step_json: string }>;
  const result = RunResultSchema.safeParse({
    contract_version: JSON.parse(runRow.run_json).contract_version,
    run_id: input.run_id,
    status: "closed",
    stop_reason: input.stop_reason,
    steps: steps.map((row) => JSON.parse(row.step_json) as unknown),
    closed_at: input.closed_at
  });
  if (!result.success) {
    return refuse("E_VALIDATION", `The run result is invalid: ${result.error.issues[0]?.message ?? "unknown"}`);
  }
  db.exec("BEGIN");
  try {
    const closedRun = AgentRunSchema.parse({
      ...(JSON.parse(runRow.run_json) as object),
      status: "closed",
      stop_reason: input.stop_reason,
      closed_at: input.closed_at
    });
    db.prepare(
      "UPDATE agent_run SET status = 'closed', stop_reason = ?, closed_at = ?, run_json = ? WHERE run_id = ? AND status = 'open'"
    ).run(input.stop_reason, input.closed_at, JSON.stringify(closedRun), input.run_id);
    db.prepare("INSERT INTO agent_run_result (run_id, result_json) VALUES (?, ?)").run(
      input.run_id,
      JSON.stringify(result.data)
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { ok: true, value: result.data };
}

export function readAgentRun(db: DatabaseSync, runId: string): AgentRun | undefined {
  const row = one<{ run_json: string }>(db, "SELECT run_json FROM agent_run WHERE run_id = ?", runId);
  return row ? AgentRunSchema.parse(JSON.parse(row.run_json)) : undefined;
}

export function readRunResult(db: DatabaseSync, runId: string): RunResult | undefined {
  const row = one<{ result_json: string }>(db, "SELECT result_json FROM agent_run_result WHERE run_id = ?", runId);
  return row ? RunResultSchema.parse(JSON.parse(row.result_json)) : undefined;
}

export function isAgentRunClosed(db: DatabaseSync, runId: string): boolean {
  const row = one<{ status: string }>(db, "SELECT status FROM agent_run WHERE run_id = ?", runId);
  return row?.status === "closed";
}

export function recordLlmCall(db: DatabaseSync, call: LlmCall): StoreResult<LlmCall> {
  const parsed = LlmCallSchema.safeParse(call);
  if (!parsed.success) return refuse("E_VALIDATION", "The LLM call does not match the contract.");
  try {
    db.prepare(
      `INSERT INTO agent_llm_call (llm_call_id, run_id, workspace_id, agent, model_id, cost_usd, called_at, call_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      parsed.data.llm_call_id,
      parsed.data.run_id,
      parsed.data.workspace_id,
      parsed.data.agent,
      parsed.data.model_id,
      parsed.data.cost_usd_estimate ?? null,
      parsed.data.ended_at,
      JSON.stringify(parsed.data)
    );
  } catch {
    return refuse("E_STATE_CONFLICT", "This LLM call id already exists.");
  }
  return { ok: true, value: parsed.data };
}

export function recordVerdict(db: DatabaseSync, record: VerdictRecord, runId: string): StoreResult<VerdictRecord> {
  const parsed = VerdictRecordSchema.safeParse(record);
  if (!parsed.success) return refuse("E_VALIDATION", "The verdict does not match the contract.");
  try {
    db.prepare(
      `INSERT INTO agent_verdict (verdict_id, run_id, draft_id, decision, recorded_at, verdict_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      parsed.data.verdict_id,
      runId,
      parsed.data.draft_id,
      parsed.data.decision,
      parsed.data.decided_at,
      JSON.stringify(parsed.data)
    );
  } catch {
    return refuse("E_STATE_CONFLICT", "This verdict id already exists.");
  }
  return { ok: true, value: parsed.data };
}

export function listAgentRuns(
  db: DatabaseSync,
  workspaceId: string
): Array<{ runId: string; agent: string; status: string; startedAt: string; stopReason: string | null }> {
  const rows = db
    .prepare(
      `SELECT run_id, agent, status, started_at, stop_reason FROM agent_run
        WHERE workspace_id = ? ORDER BY started_at`
    )
    .all(workspaceId) as Array<{
    run_id: string;
    agent: string;
    status: string;
    started_at: string;
    stop_reason: string | null;
  }>;
  return rows.map((row) => ({
    runId: row.run_id,
    agent: row.agent,
    status: row.status,
    startedAt: row.started_at,
    stopReason: row.stop_reason
  }));
}
