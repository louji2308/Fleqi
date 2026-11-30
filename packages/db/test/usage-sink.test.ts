import { describe, expect, it } from "vitest";
import {
  CONTRACT_VERSION,
  type AgentName,
  type DraftId,
  type EvidenceMode,
  type LlmCall,
  type LlmCallId,
  type ModelAlias,
  type PromptRef,
  type RuleId,
  type RunId,
  type VerdictId,
  type VerdictRecord,
  type WorkspaceId
} from "@fleqi/domain";
import type { UsageSinkContractHarness } from "@fleqi/worker/agents/contract-kit";
import { describeUsageSinkContract } from "@fleqi/worker/agents/contract-kit";
import { createMemoryUsageSinkStore, createUsageSink } from "../src/index.js";

const WORKSPACE = "018f4c1e-0000-7000-8000-000000000001" as WorkspaceId;
const RUN = "018f4c1e-0000-7000-8000-000000000102" as RunId;
const at = (n: number) => new Date(Date.parse("2026-11-30T12:00:00.000Z") + n).toISOString();
const uuid = (n: number) => `018f4c1e-0000-7000-8000-${String(n).padStart(12, "0")}`;
const callId = (n: number) => uuid(n) as LlmCallId;
const verdictId = (n: number) => uuid(300 + n) as VerdictId;
const draftId = (n: number) => uuid(400 + n) as DraftId;

function validCall(n = 1): LlmCall {
  return {
    contract_version: CONTRACT_VERSION,
    llm_call_id: callId(n),
    run_id: RUN,
    workspace_id: WORKSPACE,
    agent: "buyer_brain" as AgentName,
    prompt_ref: "brain.section_builder@1.0.0" as PromptRef,
    alias: "mid" as ModelAlias,
    model_id: "writer-model-a",
    effort: "medium",
    mode: "realtime",
    stop_reason: "end_turn",
    usage: {
      input_tokens: 100,
      output_tokens: 20,
      cache_read_input_tokens: 10,
      cache_creation_input_tokens: 5
    },
    request_id: `req-usage-td-1-19-${n}`,
    evidence_mode: "simulated" as EvidenceMode,
    started_at: at(0),
    ended_at: at(1),
    cost_usd_estimate: 0.001
  };
}

function validVerdict(n = 1): VerdictRecord {
  return {
    contract_version: CONTRACT_VERSION,
    verdict_id: verdictId(n),
    draft_id: draftId(n),
    review_round: 1,
    decision: "revise",
    rule_id: "rule-cf03" as RuleId,
    offending_span: { start: 2, end: 8 },
    reason: "local development fixture",
    writer_alias: "mid" as ModelAlias,
    writer_model_id: "writer-model-a",
    reviewer_alias: "critic" as ModelAlias,
    reviewer_model_id: "critic-model-b",
    independence_level: "tier",
    prompt_ref: "critic.review@1.0.0" as PromptRef,
    decided_at: at(2)
  };
}

function harness(): UsageSinkContractHarness {
  const sink = createUsageSink(createMemoryUsageSinkStore());
  return { sink, validCall, validVerdict };
}

function expectCode(result: { ok: boolean; error?: { code: string } }, code: string): void {
  expect(result.ok).toBe(false);
  expect(result.error?.code).toBe(code);
}

describeUsageSinkContract("memory store", () => harness());

describe("UsageSink local development adapter", () => {
  it("refuses a malformed call identity and leaves no stored call", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const bad = { ...validCall(10), llm_call_id: "not-a-uuid" as LlmCallId };

    expectCode(await sink.recordLlmCall(bad), "E_VALIDATION");
    expect(store.get().calls).toHaveLength(0);
  });

  it("refuses negative usage and leaves no stored call", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const call = validCall(11);
    const bad: LlmCall = {
      ...call,
      usage: { ...call.usage, output_tokens: -1 }
    };

    expectCode(await sink.recordLlmCall(bad), "E_VALIDATION");
    expect(store.get().calls).toHaveLength(0);
  });

  it("is idempotent when the same call is recorded twice", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const call = validCall(12);

    expect((await sink.recordLlmCall(call)).ok).toBe(true);
    expect((await sink.recordLlmCall(call)).ok).toBe(true);
    expect(store.get().calls).toHaveLength(1);
  });

  it("refuses reuse of a request id for a different call", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const first = validCall(13);
    const reused = { ...validCall(14), request_id: first.request_id };

    expect((await sink.recordLlmCall(first)).ok).toBe(true);
    expectCode(await sink.recordLlmCall(reused), "E_STATE_CONFLICT");
    expect(store.get().calls).toHaveLength(1);
  });

  it("refuses a verdict whose reviewer equals the writer and leaves no stored verdict", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const verdict = validVerdict(20);
    const same = { ...verdict, reviewer_model_id: verdict.writer_model_id };

    expectCode(await sink.recordVerdict(same, { run_id: RUN }), "E_VALIDATION");
    expect(store.get().verdicts).toHaveLength(0);
  });

  it("refuses a verdict with a non-reviewer alias", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const bad = { ...validVerdict(21), reviewer_alias: "mid" as ModelAlias };

    expectCode(await sink.recordVerdict(bad, { run_id: RUN }), "E_VALIDATION");
    expect(store.get().verdicts).toHaveLength(0);
  });

  it("refuses a pass verdict carrying a rule id", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const bad = { ...validVerdict(22), decision: "pass" as const, offending_span: null };

    expectCode(await sink.recordVerdict(bad, { run_id: RUN }), "E_VALIDATION");
    expect(store.get().verdicts).toHaveLength(0);
  });

  it("refuses an invalid meta run_id and leaves no stored verdict", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);

    expectCode(
      await sink.recordVerdict(validVerdict(23), { run_id: "not-a-uuid" as RunId }),
      "E_VALIDATION"
    );
    expect(store.get().verdicts).toHaveLength(0);
  });

  it("refuses reuse of a verdict id for different content", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const first = validVerdict(24);
    const reused = { ...validVerdict(25), verdict_id: first.verdict_id, reason: "different draft" };

    expect((await sink.recordVerdict(first, { run_id: RUN })).ok).toBe(true);
    expectCode(await sink.recordVerdict(reused, { run_id: RUN }), "E_STATE_CONFLICT");
    expect(store.get().verdicts).toHaveLength(1);
  });

  it("stores the validated run id beside an accepted verdict", async () => {
    const store = createMemoryUsageSinkStore();
    const sink = createUsageSink(store);
    const verdict = validVerdict(26);

    expect((await sink.recordVerdict(verdict, { run_id: RUN })).ok).toBe(true);
    expect(store.get().verdicts[0]).toEqual({ run_id: RUN, verdict });
  });

  it("uses the frozen contract version on every success", async () => {
    const sink = createUsageSink(createMemoryUsageSinkStore());
    const call = await sink.recordLlmCall(validCall(30));
    const verdict = await sink.recordVerdict(validVerdict(30), { run_id: RUN });

    expect(call.ok).toBe(true);
    expect(verdict.ok).toBe(true);
    if (call.ok) expect(call.contract_version).toBe(CONTRACT_VERSION);
    if (verdict.ok) expect(verdict.contract_version).toBe(CONTRACT_VERSION);
  });
});
