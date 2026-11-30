import { describe, expect, it } from "vitest";
import { buildReviewText } from "@fleqi/critic-prompts";
import type { FakeStep } from "@fleqi/llm/testing";
import { runReviseLoop, type RunOutcome } from "../src/agents/index.js";
import { INPUTS, VALID, codeStageData, D1, harness, type Harness } from "./helpers.js";

const spec = INPUTS["critic.review"];
const writer = INPUTS["messenger.free_line"];
const LINE = "You paused at the connect step; this guide shows the next move.";
const REWRITE = "Connect is the next step for your setup.";
const FREE_START = "Your setup".length + 2;

interface Draft {
  review_round: number;
  subject: string;
  body: string;
  footer: string;
  free_line: string;
}

function startDraft(): Draft {
  return { review_round: 1, subject: "Your setup", body: "Hi there", footer: "Acme Ltd, 1 Main St", free_line: LINE };
}

function criticRun(h: Harness): Promise<RunOutcome> {
  return h.run({ promptId: "critic.review", agent: spec.agent, inputs: spec.inputs });
}

describe("Critic model input (buildCriticReviewItem)", () => {
  it("sends the trusted review request before the draft, ledger and card envelopes", async () => {
    const h = harness({ steps: [{ json: VALID["critic.review"] }] });
    await criticRun(h);
    const text = JSON.stringify(h.llm.calls[0]?.messages);
    const request = text.indexOf("REVIEW REQUEST");
    expect(request).toBeGreaterThanOrEqual(0);
    expect(request).toBeLessThan(text.indexOf('<untrusted source=\\"get_draft\\"'));
    expect(text).toContain(`<untrusted source=\\"get_draft\\" id=\\"${D1}\\">`);
    expect(text).toContain('<untrusted source=\\"get_claim_ledger\\"');
    expect(text).toContain('<untrusted source=\\"get_evidence_card\\"');
  });

  it("sends the word table with review-text offsets", async () => {
    const h = harness({ steps: [{ json: VALID["critic.review"] }] });
    await criticRun(h);
    expect(JSON.stringify(h.llm.calls[0]?.messages)).toContain('\\"words\\":[[0,4,\\"Your\\"]');
  });
});

describe("Critic code-stage verdicts in review-text offsets", () => {
  it("maps a free-line finding into the review text", async () => {
    const h = harness({ context: { critic_code_stage: () => ({ text: "facts", data: codeStageData({ evidence_tokens: ["invoice export"] }) }) } });
    const outcome = await criticRun(h);
    expect(outcome.model_calls).toBe(0);
    expect(outcome.output).toMatchObject({
      decision: "revise",
      rule_id: "relevance.no_own_evidence_first_line",
      offending_span: { start: FREE_START, end: FREE_START + LINE.length }
    });
    const submitted = h.gateway.writesFor("submit_verdict")[0]?.input as { offending_span: { start: number; end: number } };
    expect(submitted.offending_span).toEqual({ start: FREE_START, end: FREE_START + LINE.length });
  });

  it("anchors a compliance block, which has no text, on the first word of the review text", async () => {
    const h = harness({
      context: { critic_code_stage: () => ({ text: "facts", data: codeStageData({ sender: { name: "Other Co", postal_address: "1 Main St" } }) }) }
    });
    const outcome = await criticRun(h);
    expect(outcome.review_state).toBe("blocked");
    expect(outcome.output).toMatchObject({ decision: "block", rule_id: "compliance.missing_sender_identity", offending_span: { start: 0, end: 4 } });
    expect(h.llm.calls).toHaveLength(0);
  });

  it("checks a model span against the draft: a span past the text goes to a person after one repair", async () => {
    const outOfRange = { ...VALID["critic.review"], offending_span: { start: 0, end: 500 } };
    const h = harness({ steps: [{ json: outOfRange }, { json: outOfRange }], countTokens: () => 1000 });
    const outcome = await criticRun(h);
    expect(outcome.stop_reason).toBe("schema_violation");
    expect(outcome.review_state).toBe("to_person");
    expect(h.gateway.writesFor("submit_verdict")).toHaveLength(0);
  });
});

/**
 * Loop doubles: the draft and the latest verdict live in closures, so each
 * round reads what the previous round wrote (the gateway serves the draft; the
 * messenger rewrite replaces the free line and bumps the review round).
 */
function loopHarness(steps: FakeStep[]) {
  const draft = startDraft();
  let latest: { rule_id: string | null; offending_span: { start: number; end: number } | null } = { rule_id: null, offending_span: null };
  const h = harness({
    steps,
    reads: { get_draft: () => ({ draft_id: D1, ...draft }) },
    context: {
      revision_request: (request) => ({
        text: "revision verdict",
        data: {
          draft_id: D1,
          review_round: Number(request.refs.review_round ?? "1"),
          rule_id: latest.rule_id ?? "ethics.manipulative_tone",
          offending_span: latest.offending_span ?? { start: FREE_START, end: FREE_START + 3 },
          draft_text: buildReviewText(draft).text
        }
      })
    }
  });
  const ports = {
    review: () => criticRun(h),
    rewrite: async (verdict: { rule_id: string | null; offending_span: { start: number; end: number } | null }, round: number) => {
      latest = verdict;
      const out = await h.run({ promptId: "messenger.free_line", agent: writer.agent, inputs: { ...writer.inputs, revision_round: round } });
      if (out.status === "completed") {
        draft.free_line = (out.output as { free_line: string }).free_line;
        draft.review_round = round + 1;
      }
      return out;
    }
  };
  return { h, ports, draft };
}

const revise = (round: number, start = FREE_START, end = FREE_START + 3): FakeStep => ({
  json: {
    draft_id: D1,
    review_round: round,
    decision: "revise",
    rule_id: "ethics.manipulative_tone",
    offending_span: { start, end },
    reason: "The opening leans on urgency"
  }
});
const pass = (round: number): FakeStep => ({
  json: { draft_id: D1, review_round: round, decision: "pass", rule_id: null, offending_span: null, reason: "Claims match their evidence and the tone is fair" }
});
const rewrite = (free_line: string): FakeStep => ({ json: { ...VALID["messenger.free_line"], free_line } });

describe("Critic revise loop (SM-03, agent-build-plan 10.6)", () => {
  it("revises once, rewrites the free line, reviews the rewrite afresh and passes", async () => {
    const { h, ports } = loopHarness([revise(1), rewrite(REWRITE), pass(2)]);
    const result = await runReviseLoop(ports);
    expect(result.state).toBe("passed");
    expect(result.rounds.map((r) => r.review.review_state)).toEqual(["revise", "passed"]);
    expect(h.gateway.writesFor("submit_verdict").map((w) => (w.input as { review_round: number }).review_round)).toEqual([1, 2]);
    expect(h.llm.calls.map((c) => c.agent)).toEqual(["critic", "conversion_messenger", "critic"]);
    const fresh = JSON.stringify(h.llm.calls[2]?.messages);
    expect(fresh).toContain("Connect is the next step");
    expect(fresh).not.toContain("this guide shows the next move");
  });

  it("gives the writer the latest verdict's rule and span only, never the earlier draft", async () => {
    const { h, ports } = loopHarness([revise(1), rewrite(REWRITE), pass(2)]);
    await runReviseLoop(ports);
    const rewriteCall = JSON.stringify(h.llm.calls[1]?.messages);
    expect(rewriteCall).toContain("ethics.manipulative_tone");
    expect(rewriteCall).not.toContain(LINE);
    expect(h.context.requests.filter((r) => r.name === "revision_request").map((r) => r.refs.review_round)).toEqual(["1"]);
  });

  it("submits a third revise as block and never calls the writer after round three", async () => {
    const { h, ports } = loopHarness([
      revise(1),
      rewrite("Connect is the next step."),
      revise(2, FREE_START, FREE_START + 7),
      rewrite("Connect is the next step for you."),
      revise(3, FREE_START, FREE_START + 7)
    ]);
    const result = await runReviseLoop(ports);
    expect(result.state).toBe("blocked");
    expect(result.rounds).toHaveLength(3);
    const verdicts = h.gateway.writesFor("submit_verdict").map((w) => w.input as { decision: string; reason: string });
    expect(verdicts.map((v) => v.decision)).toEqual(["revise", "revise", "block"]);
    expect(verdicts[2]?.reason).toContain("third revise");
    expect(h.llm.calls.filter((c) => c.agent === "conversion_messenger")).toHaveLength(2);
    expect(h.usage.verdicts.map((v) => v.record.decision)).toEqual(["revise", "revise", "block"]);
  });

  it("starts from a code-stage revise (no model review) and rewrites through the writer", async () => {
    const { h, ports, draft } = loopHarness([rewrite("Connect is the next step for your setup."), pass(2)]);
    h.context.fixtures.critic_code_stage = () => ({ text: "facts", data: codeStageData(draft.review_round === 1 ? { evidence_tokens: ["invoice export"] } : {}) });
    const result = await runReviseLoop(ports);
    expect(result.state).toBe("passed");
    expect(result.rounds[0]?.review.model_calls).toBe(0);
    expect(h.llm.calls.map((c) => c.agent)).toEqual(["conversion_messenger", "critic"]);
  });

  it("sends the draft to a person when the rewrite fails, and never passes it", async () => {
    const failure: FakeStep = {
      error: { code: "E_STATE_CONFLICT", what_failed: "writer unavailable", retryable: false, what_was_protected: "nothing was written", action: "none", reference_id: "test" }
    };
    const { h, ports } = loopHarness([revise(1), failure]);
    const result = await runReviseLoop(ports);
    expect(result.state).toBe("to_person");
    expect(result.rounds).toHaveLength(1);
    expect(h.usage.verdicts.map((v) => v.record.decision)).toEqual(["revise"]);
  });
});
