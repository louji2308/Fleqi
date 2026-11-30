import { describe, expect, it } from "vitest";
import { CODE_STAGE_REVIEWER } from "../src/agents/index.js";
import { INPUTS, VALID, codeStageData, defaultReads, fakeRegistryConfig, harness, stepNames, D1, FV1 } from "./helpers.js";

const spec = INPUTS["critic.review"];

describe("Critic (agent-build-plan 10.6)", () => {
  it("submits a code-stage block without any model call", async () => {
    const h = harness({
      context: {
        critic_code_stage: () => ({
          text: "facts",
          data: codeStageData({
            claim_ledger: [
              {
                claim_text: "Acme exports invoices",
                source: { kind: "fact", fact_version_id: FV1, statement: "Acme exports invoices", confirmed: false, is_trust: false }
              }
            ],
            confirmed_fact_version_ids: []
          })
        })
      }
    });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(h.llm.calls).toHaveLength(0);
    expect(outcome.model_calls).toBe(0);
    expect(outcome.status).toBe("completed");
    expect(outcome.review_state).toBe("blocked");
    expect(stepNames(h, outcome)).toContain("code_decision");
    const submitted = h.gateway.writesFor("submit_verdict")[0]?.input as { decision: string; rule_id: string };
    expect(submitted.decision).toBe("block");
    expect(submitted.rule_id).toBe("truth.claim_unresolved");
    const record = h.usage.verdicts[0]?.record;
    expect(record?.reviewer_model_id).toBe(CODE_STAGE_REVIEWER);
    expect(record?.writer_model_id).toBe("fake:small");
    expect(record?.independence_level).toBe("tier");
  });

  it("submits a code-stage revise without a model call", async () => {
    const h = harness({ context: { critic_code_stage: () => ({ text: "facts", data: codeStageData({ evidence_tokens: ["invoice export"] }) }) } });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(h.llm.calls).toHaveLength(0);
    expect(outcome.review_state).toBe("revise");
    expect((h.gateway.writesFor("submit_verdict")[0]?.input as { rule_id: string }).rule_id).toBe("relevance.no_own_evidence_first_line");
  });

  it("sets independence fields from the run, not the model (INV-15)", async () => {
    const h = harness({ steps: [{ json: VALID["critic.review"] }] });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.status).toBe("completed");
    expect(outcome.review_state).toBe("revise");
    const record = h.usage.verdicts[0]?.record;
    expect(record).toMatchObject({
      writer_alias: "small",
      writer_model_id: "fake:small",
      reviewer_alias: "critic",
      reviewer_model_id: "fake:critic",
      independence_level: "tier"
    });
    const submitted = h.gateway.writesFor("submit_verdict")[0]?.input as Record<string, unknown>;
    expect(submitted.reviewer_model_id).toBeUndefined();
  });

  it("routes drafts written by mid, templates and tier A to critic-strong", async () => {
    const h = harness({ steps: [{ json: VALID["critic.review"] }] });
    await h.run({ promptId: "critic.review", agent: spec.agent, inputs: { ...spec.inputs, writer_alias: "mid", writer_model_id: "fake:mid" } });
    expect(h.llm.calls[0]?.alias).toBe("critic-strong");
  });

  it("refuses a served reviewer model that differs from the registry (critic_unavailable, never pass)", async () => {
    const h = harness({
      steps: [{ json: { ...VALID["critic.review"], decision: "pass", rule_id: null, offending_span: null } }],
      registry: fakeRegistryConfig({ critic: { modelId: "fake:other-strong" } })
    });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.stop_reason).toBe("critic_unavailable");
    expect(outcome.review_state).toBe("to_person");
    expect(h.gateway.writesFor("submit_verdict")).toHaveLength(0);
    expect(h.usage.verdicts).toHaveLength(0);
  });

  it("refuses a Critic alias that is not stronger than the writer before any call", async () => {
    const h = harness({
      steps: [{ json: VALID["critic.review"] }],
      registry: fakeRegistryConfig({ critic: { modelId: "fake:weak-critic" } })
    });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.stop_reason).toBe("critic_unavailable");
    expect(outcome.run).toBeNull();
    expect(h.llm.calls).toHaveLength(0);
  });

  it("refuses a reviewer that is the writer's own model", async () => {
    const h = harness({ steps: [{ json: VALID["critic.review"] }] });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: { ...spec.inputs, writer_model_id: "fake:critic" } });
    expect(outcome.stop_reason).toBe("critic_unavailable");
    expect(h.llm.calls).toHaveLength(0);
  });

  it("counts a third revise as block (SM-03)", async () => {
    const reads = defaultReads();
    const draft = reads.get_draft;
    const h = harness({
      steps: [{ json: { ...VALID["critic.review"], review_round: 3 } }],
      reads: { get_draft: (input, claims) => ({ ...(draft?.(input, claims) as object), review_round: 3 }) }
    });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.status).toBe("completed");
    expect(outcome.review_state).toBe("blocked");
    const submitted = h.gateway.writesFor("submit_verdict")[0]?.input as { decision: string; reason: string };
    expect(submitted.decision).toBe("block");
    expect(submitted.reason).toContain("third revise");
  });

  it("rejects a verdict citing a code-only rule, and a failed review goes to a person", async () => {
    const codeRule = { ...VALID["critic.review"], rule_id: "compliance.missing_unsubscribe" };
    const h = harness({ steps: [{ json: codeRule }, { json: codeRule }], countTokens: () => 1000 });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.stop_reason).toBe("schema_violation");
    expect(outcome.review_state).toBe("to_person");
    expect(h.gateway.writesFor("submit_verdict")).toHaveLength(0);
  });

  it("refuses review input that carries writer reasoning (deep scan)", async () => {
    const reads = defaultReads();
    const ledger = reads.get_claim_ledger;
    const h = harness({
      steps: [{ json: VALID["critic.review"] }],
      reads: { get_claim_ledger: (input, claims) => ({ ...(ledger?.(input, claims) as object), writer_reasoning: "x" }) }
    });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    // The gateway's output contract is strict, so the extra key never leaves it; the run stops before any model call.
    expect(outcome.status).toBe("failed");
    expect(h.llm.calls).toHaveLength(0);

    // Code-side context is scanned recursively by the runtime itself: E_POLICY_BLOCK.
    const nested = harness({
      steps: [{ json: VALID["critic.review"] }],
      context: { critic_code_stage: () => ({ text: "facts", data: codeStageData({ sender: { name: "Acme Ltd", postal_address: "1 Main St", Writer_Reasoning: "x" } }) }) }
    });
    const blocked = await nested.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(blocked.stop_reason).toBe("policy_block");
    expect(blocked.error?.code).toBe("E_POLICY_BLOCK");
    expect(nested.llm.calls).toHaveLength(0);
  });

  it("a refusal leaves the draft with a person", async () => {
    const h = harness({ steps: [{ refusal: true }] });
    const outcome = await h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.stop_reason).toBe("refusal");
    expect(outcome.review_state).toBe("to_person");
    void D1;
  });
});
