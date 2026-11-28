import { describe, expect, it } from "vitest";
import { TOOL_SPECS } from "@fleqi/domain";
import { parseCriticOutput } from "../src/output.js";
import {
  RULEBOOK_V1,
  RulebookSchema,
  RULE_CATEGORIES,
  rulebookPolicyView,
  ruleAppliesTo,
  validateVerdictAgainstRulebook
} from "../src/rulebook.js";
import { loadFixture } from "./fixtures.js";

function verdict(path: string) {
  const parsed = parseCriticOutput(loadFixture(path));
  if (!parsed.ok) throw new Error(`fixture ${path} must be schema-valid: ${parsed.error.what_failed}`);
  return parsed.value;
}

describe("RulebookSchema and rulebook v1.0.2", () => {
  it("parses the rulebook and holds 10 to 20 rules", () => {
    expect(RulebookSchema.safeParse(RULEBOOK_V1).success).toBe(true);
    expect(RULEBOOK_V1.rulebook_version).toBe("1.0.2");
    expect(RULEBOOK_V1.rules.length).toBeGreaterThanOrEqual(10);
    expect(RULEBOOK_V1.rules.length).toBeLessThanOrEqual(20);
  });

  it("covers every TT §5.2 category and prefixes each rule ID with its category", () => {
    for (const category of RULE_CATEGORIES) {
      expect(RULEBOOK_V1.rules.some((rule) => rule.category === category), category).toBe(true);
    }
    for (const rule of RULEBOOK_V1.rules) {
      expect(rule.rule_id.startsWith(`${rule.category}.`), rule.rule_id).toBe(true);
    }
  });

  it("carries the rules named in the build brief", () => {
    const ids = RULEBOOK_V1.rules.map((rule) => rule.rule_id);
    for (const id of [
      "truth.claim_unresolved",
      "truth.number_outside_slot",
      "ai_claims.unproven_capability",
      "ethics.false_deadline",
      "ethics.scarcity_or_guilt",
      "ethics.pressure_low_tier",
      "relevance.no_own_evidence_first_line",
      "compliance.missing_unsubscribe"
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("adds ethics.banned_copy as a both-stage rule and keeps ethics.manipulative_tone model-only (v1.0.1)", () => {
    const byId = new Map(RULEBOOK_V1.rules.map((rule) => [rule.rule_id as string, rule]));
    expect(byId.get("ethics.banned_copy")?.category).toBe("ethics");
    expect(byId.get("ethics.banned_copy")?.stage).toBe("both");
    expect(byId.get("ethics.manipulative_tone")?.stage).toBe("model");
    const revise = verdict("verdicts/valid.revise.json");
    const cited = { ...revise, rule_id: "ethics.banned_copy" } as typeof revise;
    expect(validateVerdictAgainstRulebook(cited, RULEBOOK_V1).ok).toBe(true);
  });

  it("keeps compliance code-only (TT §5.2 has no model column for compliance)", () => {
    for (const rule of RULEBOOK_V1.rules.filter((r) => r.category === "compliance")) {
      expect(rule.stage, rule.rule_id).toBe("code");
    }
  });

  it("refuses duplicate rule IDs, an unknown category or stage, and an empty rulebook", () => {
    const first = RULEBOOK_V1.rules[0]!;
    expect(RulebookSchema.safeParse({ ...RULEBOOK_V1, rules: [first, first] }).success).toBe(false);
    expect(
      RulebookSchema.safeParse({ ...RULEBOOK_V1, rules: [{ ...first, category: "tone" }] }).success
    ).toBe(false);
    expect(RulebookSchema.safeParse({ ...RULEBOOK_V1, rules: [{ ...first, stage: "human" }] }).success).toBe(
      false
    );
    expect(RulebookSchema.safeParse({ ...RULEBOOK_V1, rules: [] }).success).toBe(false);
    expect(
      RulebookSchema.safeParse({ ...RULEBOOK_V1, rules: [{ ...first, rule_id: "ethics.x" }] }).success
    ).toBe(false);
  });

  it("projects to a get_policy output the domain contract accepts", () => {
    const view = rulebookPolicyView(RULEBOOK_V1);
    expect(TOOL_SPECS.get_policy.output.safeParse(view).success).toBe(true);
    expect(view.rules).toHaveLength(RULEBOOK_V1.rules.length);
  });
});

describe("validateVerdictAgainstRulebook", () => {
  it.each(["verdicts/valid.pass.json", "verdicts/valid.revise.json", "verdicts/valid.block.json"])(
    "accepts %s",
    (path) => {
      expect(validateVerdictAgainstRulebook(verdict(path), RULEBOOK_V1).ok).toBe(true);
    }
  );

  it("rejects a rule ID that is not in the rulebook", () => {
    const result = validateVerdictAgainstRulebook(verdict("verdicts/invalid.rule-not-in-rulebook.json"), RULEBOOK_V1);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
    expect(result.error.issues?.[0]?.path).toBe("rule_id");
  });

  it("rejects a model verdict citing a code-only rule", () => {
    const result = validateVerdictAgainstRulebook(verdict("verdicts/invalid.code-only-rule.json"), RULEBOOK_V1);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
    expect(result.error.what_failed).toContain("code-only");
  });

  it("rejects a verdict for another draft or another round when the review context is given", () => {
    const pass = verdict("verdicts/valid.pass.json");
    expect(
      validateVerdictAgainstRulebook(pass, RULEBOOK_V1, { draft_id: pass.draft_id, review_round: pass.review_round })
        .ok
    ).toBe(true);
    const otherDraft = validateVerdictAgainstRulebook(pass, RULEBOOK_V1, {
      draft_id: "00000000-0000-4000-8000-000000000000",
      review_round: pass.review_round
    });
    expect(otherDraft.ok).toBe(false);
    const otherRound = validateVerdictAgainstRulebook(pass, RULEBOOK_V1, { draft_id: pass.draft_id, review_round: 2 });
    expect(otherRound.ok).toBe(false);
  });
});

describe("rule scope (v1.0.2)", () => {
  const relevance = { ...verdict("verdicts/valid.revise.json"), rule_id: "relevance.no_own_evidence_first_line" } as ReturnType<typeof verdict>;

  it("refuses the relevance rule for a reply and accepts it for free_line and template", () => {
    const refused = validateVerdictAgainstRulebook(relevance, RULEBOOK_V1, { draft_kind: "reply" });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.code).toBe("E_SCHEMA_VIOLATION");
      expect(refused.error.issues?.[0]?.path).toBe("rule_id");
    }
    for (const kind of ["free_line", "template"] as const) {
      expect(validateVerdictAgainstRulebook(relevance, RULEBOOK_V1, { draft_kind: kind }).ok).toBe(true);
    }
    expect(validateVerdictAgainstRulebook(relevance, RULEBOOK_V1).ok).toBe(true);
  });

  it("does not expose applies_to through get_policy, and ruleAppliesTo defaults to every kind", () => {
    const view = rulebookPolicyView(RULEBOOK_V1);
    expect(view.rules.every((rule) => !("applies_to" in rule))).toBe(true);
    expect(TOOL_SPECS.get_policy.output.safeParse(view).success).toBe(true);
    expect(ruleAppliesTo({}, "reply")).toBe(true);
    expect(ruleAppliesTo({ applies_to: ["template"] }, "reply")).toBe(false);
  });
});