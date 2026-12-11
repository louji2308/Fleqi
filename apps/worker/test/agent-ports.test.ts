import { mkdtempSync } from "node:fs";
import { verify } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION, RunTokenClaimsSchema } from "@fleqi/domain";
import { SpendGuard } from "@fleqi/llm";
import { createEmptyWorkspace, openDatabase } from "@fleqi/workspace";
import {
  createContextSource,
  createLocalRunKeys,
  createPolicyGate,
  createRunLedger,
  createUsageSink,
  mintRunToken
} from "../src/jobs/agent-ports.js";

const NOW = "2026-12-11T10:00:00.000Z";
const WS = "55555555-5555-4555-8555-555555555555";
const RUN = "66666666-6666-4666-8666-666666666666";

function store() {
  const db = openDatabase(":memory:");
  createEmptyWorkspace(db, { workspaceId: WS, name: "Acme", founder: "Ada", now: NOW });
  return db;
}

function guard(ceilingUsd = 100) {
  const dir = mkdtempSync(join(tmpdir(), "fleqi-spend-"));
  return new SpendGuard({ ledgerPath: join(dir, "ledger.jsonl"), ceilingUsd });
}

describe("agent runtime live ports", () => {
  it("runs the ledger lifecycle and refuses a double close", async () => {
    const db = store();
    const ledger = createRunLedger(db);
    const opened = await ledger.openRun({
      run_id: RUN as never,
      workspace_id: WS as never,
      agent: "buyer_brain",
      trigger: { kind: "event", ref: "test" },
      jti: "jti-1",
      build_id: "build-1",
      started_at: NOW
    });
    expect(opened.ok).toBe(true);

    const step = await ledger.appendStep({
      run_id: RUN as never,
      step_index: 0,
      name: "gates",
      status: "ok",
      started_at: NOW,
      ended_at: NOW
    });
    expect(step.ok).toBe(true);

    const closed = await ledger.closeRun({
      run_id: RUN as never,
      stop_reason: "completed",
      closed_at: NOW
    });
    expect(closed.ok).toBe(true);
    const again = await ledger.closeRun({ run_id: RUN as never, stop_reason: "completed", closed_at: NOW });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("E_RUN_CLOSED");
  });

  it("refuses a run for a workspace that does not exist", async () => {
    const db = store();
    const gate = createPolicyGate(db, guard());
    const outcome = await gate.preflight({
      agent: "buyer_brain",
      workspace_id: "77777777-7777-4777-8777-777777777777" as never,
      prompt_ref: "brain.section_builder@1.0.0" as never,
      alias: "mid",
      mode: "realtime"
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_PLAN_ENTITLEMENT");
  });

  it("clears a real workspace and stops when the budget is exhausted", async () => {
    const db = store();
    const cleared = await createPolicyGate(db, guard()).preflight({
      agent: "buyer_brain",
      workspace_id: WS as never,
      prompt_ref: "brain.section_builder@1.0.0" as never,
      alias: "mid",
      mode: "realtime"
    });
    expect(cleared).toMatchObject({ ok: true, value: { cleared: true } });

    const exhausted = await createPolicyGate(db, guard(0)).preflight({
      agent: "buyer_brain",
      workspace_id: WS as never,
      prompt_ref: "brain.section_builder@1.0.0" as never,
      alias: "mid",
      mode: "realtime"
    });
    expect(exhausted.ok).toBe(false);
    if (!exhausted.ok) expect(exhausted.error.code).toBe("E_AI_BUDGET_EXHAUSTED");
  });

  it("serves the metric contract and mission card from stored rows", async () => {
    const db = store();
    const keys = createLocalRunKeys();
    const token = mintRunToken(
      {
        sub: RUN as never,
        workspace_id: WS as never,
        agent: "buyer_brain",
        tool_allowlist: ["read_usage_summary"],
        write_scopes: [],
        jti: "jti-1"
      },
      keys
    );
    const context = createContextSource(db);

    const metric = await context.read(token, { name: "metric_contract", refs: {} });
    expect(metric.ok).toBe(true);
    if (metric.ok) expect(metric.value.text).toContain("activation_event");

    const none = await context.read(token, { name: "mission_card", refs: {} });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.error.code).toBe("E_STATE_CONFLICT");

    const unknown = await context.read(token, { name: "does_not_exist", refs: {} });
    expect(unknown.ok).toBe(false);
  });

  it("mints a signed Ed25519 run token", () => {
    const keys = createLocalRunKeys();
    const token = mintRunToken(
      {
        sub: RUN as never,
        workspace_id: WS as never,
        agent: "buyer_brain",
        tool_allowlist: ["read_usage_summary"],
        write_scopes: [],
        jti: "jti-1",
        exp: Math.floor(Date.parse(NOW) / 1000) + 3600
      },
      keys
    );
    expect(RunTokenClaimsSchema.safeParse(token.claims).success).toBe(true);
    const [kid, body, signature] = token.value.split(".") as [string, string, string];
    expect(kid).toBe(keys.kid);
    expect(verify(null, Buffer.from(`${kid}.${body}`), keys.publicKey, Buffer.from(signature, "base64url"))).toBe(true);
    // The body is canonical JSON of the claims.
    expect(JSON.parse(Buffer.from(body, "base64url").toString("utf8"))).toEqual(token.claims);
  });

  it("records LLM calls through the usage sink", async () => {
    const db = store();
    await createRunLedger(db).openRun({
      run_id: RUN as never,
      workspace_id: WS as never,
      agent: "buyer_brain",
      trigger: { kind: "event", ref: "test" },
      jti: "jti-1",
      build_id: "build-1",
      started_at: NOW
    });
    const sink = createUsageSink(db);
    const call = {
      contract_version: CONTRACT_VERSION,
      llm_call_id: "88888888-8888-4888-8888-888888888888",
      run_id: RUN,
      workspace_id: WS,
      agent: "buyer_brain",
      prompt_ref: "brain.section_builder@1.0.0",
      alias: "mid",
      model_id: "claude-sonnet-5-5",
      effort: "medium",
      mode: "realtime",
      stop_reason: "end_turn",
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0
      },
      request_id: "req-1",
      evidence_mode: "live",
      started_at: NOW,
      ended_at: NOW
    } as never;
    expect((await sink.recordLlmCall(call)).ok).toBe(true);
  });
});

