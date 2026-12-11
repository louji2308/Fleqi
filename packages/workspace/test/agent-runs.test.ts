import { describe, expect, it } from "vitest";
import { AgentRunSchema, CONTRACT_VERSION, LlmCallSchema, RunStepSchema, type AgentRun, type LlmCall, type RunStep } from "@fleqi/domain";
import { openDatabase } from "../src/db.js";
import { AS_OF, WORKSPACE_ID, seedWorkspace } from "../src/seed.js";
import {
  appendAgentStep,
  closeAgentRun,
  isAgentRunClosed,
  listAgentRuns,
  openAgentRun,
  readAgentRun,
  readRunResult,
  recordLlmCall
} from "../src/agent-runs.js";

const RUN_ID = "33333333-3333-4333-8333-333333333333";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  return db;
}

const run: AgentRun = AgentRunSchema.parse({
  contract_version: CONTRACT_VERSION,
  run_id: RUN_ID,
  workspace_id: WORKSPACE_ID,
  agent: "buyer_brain",
  trigger: { kind: "event", ref: "test" },
  status: "open",
  jti: "jti-1",
  build_id: "build-1",
  started_at: AS_OF
});

const step = (index: number, name = "gates"): RunStep => RunStepSchema.parse({
  run_id: RUN_ID,
  step_index: index,
  name,
  status: "ok",
  started_at: AS_OF,
  ended_at: AS_OF
});

describe("agent run ledger", () => {
  it("opens, appends ordered steps and closes once", () => {
    const db = store();
    expect(openAgentRun(db, run).ok).toBe(true);
    expect(appendAgentStep(db, step(0), { note: "alias mid" }).ok).toBe(true);
    expect(appendAgentStep(db, step(1, "assemble")).ok).toBe(true);

    const closed = closeAgentRun(db, { run_id: RUN_ID, stop_reason: "completed", closed_at: AS_OF });
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.value.steps).toHaveLength(2);
    expect(closed.value.status).toBe("closed");

    expect(isAgentRunClosed(db, RUN_ID)).toBe(true);
    expect(readAgentRun(db, RUN_ID)?.status).toBe("closed");
    expect(readRunResult(db, RUN_ID)?.stop_reason).toBe("completed");
    expect(listAgentRuns(db, WORKSPACE_ID)).toEqual([
      { runId: RUN_ID, agent: "buyer_brain", status: "closed", startedAt: AS_OF, stopReason: "completed" }
    ]);
  });

  it("refuses a duplicate run, a reused step index and any append after close", () => {
    const db = store();
    openAgentRun(db, run);
    expect(openAgentRun(db, run)).toMatchObject({ ok: false, code: "E_STATE_CONFLICT" });

    appendAgentStep(db, step(0));
    expect(appendAgentStep(db, step(0))).toMatchObject({ ok: false, code: "E_STATE_CONFLICT" });
    expect(appendAgentStep(db, step(2))).toMatchObject({ ok: false, code: "E_STATE_CONFLICT" });

    closeAgentRun(db, { run_id: RUN_ID, stop_reason: "completed", closed_at: AS_OF });
    expect(closeAgentRun(db, { run_id: RUN_ID, stop_reason: "completed", closed_at: AS_OF })).toMatchObject({
      ok: false,
      code: "E_RUN_CLOSED"
    });
    expect(appendAgentStep(db, step(1))).toMatchObject({ ok: false, code: "E_RUN_CLOSED" });
  });

  it("refuses a completed result that contains a failed step", () => {
    const db = store();
    openAgentRun(db, run);
    appendAgentStep(db, { ...step(0), status: "failed", error_code: "E_VALIDATION" });
    expect(closeAgentRun(db, { run_id: RUN_ID, stop_reason: "completed", closed_at: AS_OF })).toMatchObject({
      ok: false,
      code: "E_VALIDATION"
    });
    expect(closeAgentRun(db, { run_id: RUN_ID, stop_reason: "schema_violation", closed_at: AS_OF }).ok).toBe(true);
  });

  it("records one LLM call per id with its cost", () => {
    const db = store();
    openAgentRun(db, run);
    const call: LlmCall = LlmCallSchema.parse({
      contract_version: CONTRACT_VERSION,
      llm_call_id: "44444444-4444-4444-8444-444444444444",
      run_id: RUN_ID,
      workspace_id: WORKSPACE_ID,
      agent: "buyer_brain",
      prompt_ref: "brain.section_builder@1.0.0",
      alias: "mid",
      model_id: "claude-sonnet-5-5",
      effort: "medium",
      mode: "realtime",
      stop_reason: "end_turn",
      usage: {
        input_tokens: 100,
        output_tokens: 20,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0
      },
      request_id: "req-1",
      evidence_mode: "live",
      started_at: AS_OF,
      ended_at: AS_OF,
      cost_usd_estimate: 0.001
    });
    expect(recordLlmCall(db, call).ok).toBe(true);
    expect(recordLlmCall(db, call)).toMatchObject({ ok: false, code: "E_STATE_CONFLICT" });
    const row = db.prepare("SELECT cost_usd FROM agent_llm_call WHERE llm_call_id = ?").get(call.llm_call_id) as {
      cost_usd: number;
    };
    expect(row.cost_usd).toBeCloseTo(0.001, 6);
  });
});

