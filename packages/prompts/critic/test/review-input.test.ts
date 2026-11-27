import { describe, expect, it } from "vitest";
import {
  CRITIC_PROHIBITED_INPUT_KEYS,
  CriticReviewInputSchema,
  inspectCriticInputShape
} from "../src/review-input.js";
import { loadFixture } from "./fixtures.js";

const valid = () => structuredClone(loadFixture("review-input/valid.json")) as Record<string, unknown>;

function expectCode(input: unknown, code: string) {
  const result = inspectCriticInputShape(input);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("unreachable");
  expect(result.error.code).toBe(code);
  return result.error;
}

describe("CRITIC_PROHIBITED_INPUT_KEYS", () => {
  it("lists the seven keys of agent-build-plan §10.6 (equality with @fleqi/policy is checked by QA)", () => {
    expect([...CRITIC_PROHIBITED_INPUT_KEYS]).toEqual([
      "writer_reasoning",
      "draft_history",
      "model_confidence",
      "chain_of_thought",
      "prompt_text",
      "raw_provider_payload",
      "holdout_identity"
    ]);
  });
});

describe("inspectCriticInputShape", () => {
  it("accepts the valid fixture and returns the parsed input", () => {
    const result = inspectCriticInputShape(valid());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.rulebook_version).toBe("1.0.0");
    expect(result.value.account_tier).toBe("B");
  });

  it("blocks the invalid fixture with nested writer_reasoning and draft_history", () => {
    const error = expectCode(loadFixture("review-input/invalid.nested-prohibited.json"), "E_POLICY_BLOCK");
    const paths = (error.issues ?? []).map((issue) => issue.path);
    expect(paths).toContain("claim_ledger.entries.0.writer_reasoning");
    expect(paths).toContain("evidence_card.slots.0.source.draft_history");
    expect(error.retryable).toBe(false);
  });

  it.each(CRITIC_PROHIBITED_INPUT_KEYS)("blocks %s at the root, nested in an object and inside an array", (key) => {
    const root = { ...valid(), [key]: "x" };
    expect(expectCode(root, "E_POLICY_BLOCK").issues?.[0]?.path).toBe(key);

    const nested = valid();
    (nested.draft as Record<string, unknown>)[key] = { any: "value" };
    expect(expectCode(nested, "E_POLICY_BLOCK").issues?.[0]?.path).toBe(`draft.${key}`);

    const deep = valid();
    const ledger = deep.claim_ledger as { entries: Array<Record<string, unknown>> };
    (ledger.entries[1]!.source as { slots: Array<Record<string, unknown>> }).slots[0]![key] = null;
    expect(expectCode(deep, "E_POLICY_BLOCK").issues?.[0]?.path).toBe(
      `claim_ledger.entries.1.source.slots.0.${key}`
    );

    const inArray = valid();
    (inArray.evidence_card as { slots: unknown[] }).slots.push({ [key]: 1 });
    expect(expectCode(inArray, "E_POLICY_BLOCK").issues?.[0]?.path).toBe(`evidence_card.slots.1.${key}`);
  });

  it("blocks case and separator variants of a prohibited key", () => {
    for (const variant of ["writerReasoning", "Draft-History", "CHAIN_OF_THOUGHT", "model confidence"]) {
      expectCode({ ...valid(), wrapper: { [variant]: "x" } }, "E_POLICY_BLOCK");
    }
  });

  it("checks prohibited keys before the schema, so a prohibited key is never reported as a generic parse error", () => {
    const input = { unknown_field: 1, draft_history: [] };
    expectCode(input, "E_POLICY_BLOCK");
  });

  it("does not loop on a cyclic object", () => {
    const input = valid();
    (input.draft as Record<string, unknown>).self = input;
    expectCode(input, "E_VALIDATION");
  });

  it("refuses unknown keys, wrong shapes and out-of-range values with E_VALIDATION", () => {
    expectCode({ ...valid(), earlier_drafts: [] }, "E_VALIDATION");
    expectCode({ ...valid(), account_tier: "E" }, "E_VALIDATION");
    expectCode({ ...valid(), review_round: 4 }, "E_VALIDATION");
    expectCode({ ...valid(), rulebook_version: "" }, "E_VALIDATION");
    const noLedger = valid();
    delete noLedger.claim_ledger;
    expectCode(noLedger, "E_VALIDATION");
    expectCode(null, "E_VALIDATION");
    expectCode([valid()], "E_VALIDATION");
    expectCode("draft", "E_VALIDATION");
  });

  it("refuses a review round that differs from the draft's round", () => {
    const input = valid();
    input.review_round = 2;
    const error = expectCode(input, "E_VALIDATION");
    expect((error.issues ?? []).map((issue) => issue.path)).toContain("review_round");
  });

  it("exposes a strict schema with exactly the six public fields", () => {
    expect(Object.keys(CriticReviewInputSchema.innerType().shape).sort()).toEqual(
      ["account_tier", "claim_ledger", "draft", "evidence_card", "review_round", "rulebook_version"].sort()
    );
  });
});
