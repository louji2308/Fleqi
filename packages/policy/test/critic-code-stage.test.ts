import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CODE_STAGE_RULES,
  CodeStageInputSchema,
  inspectCodeStageInput,
  inspectCriticInputDeep,
  inspectReviewerInput,
  PROHIBITED_REVIEW_KEYS,
  runCodeStage,
  type CodeStageInput
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixtureRoot = join(here, "..", "fixtures");
const criticSrc = join(here, "..", "..", "prompts", "critic", "src");

function clean(): CodeStageInput {
  const raw = JSON.parse(readFileSync(join(fixtureRoot, "critic-code", "valid.clean.json"), "utf8")) as unknown;
  return CodeStageInputSchema.parse(raw);
}

function ruleIds(input: CodeStageInput): string[] {
  return runCodeStage(input).findings.map((finding) => finding.rule_id);
}

function withBody(input: CodeStageInput, extra: string): CodeStageInput {
  return { ...input, draft: { ...input.draft, body: `${input.draft.body}\n\n${extra}` } };
}

interface Case {
  name: string;
  rule: string;
  outcome: "revise" | "block";
  mutate: (input: CodeStageInput) => CodeStageInput;
}

const factEntry = (overrides: Record<string, unknown>) => ({
  claim_text: "A claim",
  source: {
    kind: "fact" as const,
    fact_version_id: "fv-trust-training",
    statement: "We do not train models on your data",
    confirmed: true,
    is_trust: true,
    ...overrides
  }
});

describe("reply exemption from relevance", () => {
  it("a reply whose first line has no evidence gets no relevance finding", () => {
    const base = clean();
    const input = { ...base, draft_kind: "reply" as const, draft: { ...base.draft, free_line: "Hello there" }, evidence_tokens: [] };
    expect(ruleIds(CodeStageInputSchema.parse(input))).not.toContain("relevance.no_own_evidence_first_line");
  });
  it("the same text as a free line does get the relevance finding", () => {
    const base = clean();
    const input = { ...base, draft_kind: "free_line" as const, draft: { ...base.draft, free_line: "Hello there" }, evidence_tokens: [] };
    expect(ruleIds(CodeStageInputSchema.parse(input))).toContain("relevance.no_own_evidence_first_line");
  });
});

const CASES: Case[] = [
  {
    name: "fact source not confirmed",
    rule: "truth.claim_unresolved",
    outcome: "block",
    mutate: (i) => ({ ...i, claim_ledger: [factEntry({ confirmed: false })] })
  },
  {
    name: "fact source missing from the confirmed set",
    rule: "truth.claim_unresolved",
    outcome: "block",
    mutate: (i) => ({ ...i, claim_ledger: [factEntry({ fact_version_id: "fv-unknown" })] })
  },
  {
    name: "query source not active",
    rule: "truth.number_unbound",
    outcome: "block",
    mutate: (i) => ({ ...i, active_query_ids: [] })
  },
  {
    name: "digit outside a slot in the body",
    rule: "truth.number_outside_slot",
    outcome: "block",
    mutate: (i) => withBody(i, "That is 3 more than usual.")
  },
  {
    name: "non-ASCII digit outside a slot in the subject",
    rule: "truth.number_outside_slot",
    outcome: "block",
    mutate: (i) => ({ ...i, draft: { ...i.draft, subject: "Export usage \u0663 times" } })
  },
  {
    name: "proof without permission",
    rule: "truth.proof_permission_invalid",
    outcome: "block",
    mutate: (i) => ({
      ...i,
      claim_ledger: [factEntry({ is_proof: true, is_trust: false, statement: "Acme uses scheduled exports" })]
    })
  },
  {
    name: "proof permission not in the valid set",
    rule: "truth.proof_permission_invalid",
    outcome: "block",
    mutate: (i) => ({
      ...i,
      valid_proof_permission_refs: ["perm-ok"],
      claim_ledger: [factEntry({ is_proof: true, proof_permission_ref: "perm-expired" })]
    })
  },
  {
    name: "banned capability word",
    rule: "ai_claims.banned_capability_word",
    outcome: "revise",
    mutate: (i) => withBody(i, "Results are guaranteed.")
  },
  {
    name: "accuracy percentage claim",
    rule: "ai_claims.banned_capability_word",
    outcome: "revise",
    mutate: (i) => withBody(i, "It is {{n:acc}}% accurate.")
  },
  {
    name: "fully autonomous",
    rule: "ai_claims.banned_capability_word",
    outcome: "revise",
    mutate: (i) => withBody(i, "The system is fully autonomous.")
  },
  {
    name: "data-use phrase without a confirmed trust phrase",
    rule: "ai_claims.data_use_unconfirmed",
    outcome: "revise",
    mutate: (i) => withBody(i, "We never store your data.")
  },
  {
    name: "data-use phrase when the trust phrase list is empty",
    rule: "ai_claims.data_use_unconfirmed",
    outcome: "revise",
    mutate: (i) => ({ ...i, trust_fact_phrases: [] })
  },
  {
    name: "scarcity wording",
    rule: "ethics.scarcity_or_guilt",
    outcome: "revise",
    mutate: (i) => withBody(i, "This is your last chance to try it.")
  },
  {
    name: "guilt wording with a curly apostrophe",
    rule: "ethics.scarcity_or_guilt",
    outcome: "revise",
    mutate: (i) => withBody(i, "You\u2019ll regret waiting.")
  },
  {
    name: "deadline text without a billing deadline",
    rule: "ethics.false_deadline",
    outcome: "revise",
    mutate: (i) => withBody(i, "Your trial deadline is close.")
  },
  {
    name: "balance text without a billing balance",
    rule: "ethics.false_deadline",
    outcome: "revise",
    mutate: (i) => withBody(i, "There is an outstanding balance on the account.")
  },
  {
    name: "pressure on a tier C account",
    rule: "ethics.pressure_low_tier",
    outcome: "revise",
    mutate: (i) => withBody(i, "You should upgrade to the annual plan.")
  },
  {
    name: "PV banned word",
    rule: "ethics.banned_copy",
    outcome: "revise",
    mutate: (i) => withBody(i, "This will supercharge your reporting.")
  },
  {
    name: "exclamation mark",
    rule: "ethics.banned_copy",
    outcome: "revise",
    mutate: (i) => ({ ...i, draft: { ...i.draft, subject: "A note on your export usage!" } })
  },
  {
    name: "emoji",
    rule: "ethics.banned_copy",
    outcome: "revise",
    mutate: (i) => withBody(i, "Thanks \u{1F680}")
  },
  {
    name: "Ready to opener",
    rule: "ethics.banned_copy",
    outcome: "revise",
    mutate: (i) => withBody(i, "Ready to see more?")
  },
  {
    name: "free line without an evidence token",
    rule: "relevance.no_own_evidence_first_line",
    outcome: "revise",
    mutate: (i) => ({ ...i, draft: { ...i.draft, free_line: "Hope your week is going well." } })
  },
  {
    name: "empty evidence token list",
    rule: "relevance.no_own_evidence_first_line",
    outcome: "revise",
    mutate: (i) => ({ ...i, evidence_tokens: [] })
  },
  {
    name: "footer without sender name",
    rule: "compliance.missing_sender_identity",
    outcome: "block",
    mutate: (i) => ({ ...i, sender: { ...i.sender, name: "Alex Other" } })
  },
  {
    name: "footer without postal address",
    rule: "compliance.missing_postal_address",
    outcome: "block",
    mutate: (i) => ({ ...i, draft: { ...i.draft, footer: "Sam Rivera, Example Co\nUnsubscribe: https://example.test/u/x" } })
  },
  {
    name: "no unsubscribe link",
    rule: "compliance.missing_unsubscribe",
    outcome: "block",
    mutate: (i) => ({ ...i, unsubscribe: { link_present: false, list_unsubscribe_post: true } })
  },
  {
    name: "no List-Unsubscribe-Post",
    rule: "compliance.missing_unsubscribe",
    outcome: "block",
    mutate: (i) => ({ ...i, unsubscribe: { link_present: true, list_unsubscribe_post: false } })
  }
];

describe("critic code stage (TD-1-16)", () => {
  it("passes the clean fixture with no findings", () => {
    const result = runCodeStage(clean());
    expect(result.findings).toEqual([]);
    expect(result.outcome).toBe("clean");
  });

  for (const testCase of CASES) {
    it(`flags ${testCase.rule}: ${testCase.name}`, () => {
      const result = runCodeStage(testCase.mutate(clean()));
      const hit = result.findings.filter((finding) => finding.rule_id === testCase.rule);
      expect(hit.length).toBeGreaterThan(0);
      expect(hit.every((finding) => finding.category === testCase.rule.split(".")[0])).toBe(true);
      expect(hit.every((finding) => finding.severity === CODE_STAGE_RULES[testCase.rule as keyof typeof CODE_STAGE_RULES].severity)).toBe(true);
      expect(result.outcome).toBe(testCase.outcome);
    });
  }

  it("covers every code stage rule with at least one failing case", () => {
    const covered = new Set(CASES.map((testCase) => testCase.rule));
    for (const ruleId of Object.keys(CODE_STAGE_RULES)) expect(covered).toContain(ruleId);
  });

  it("reports the offending span for text findings", () => {
    const result = runCodeStage(withBody(clean(), "Results are guaranteed."));
    const finding = result.findings.find((f) => f.rule_id === "ai_claims.banned_capability_word");
    expect(finding?.span?.field).toBe("body");
    expect(finding?.span?.text.toLowerCase()).toBe("guaranteed");
    const body = withBody(clean(), "Results are guaranteed.").draft.body;
    expect(body.slice(finding?.span?.start, finding?.span?.end)).toBe("guaranteed");
  });

  it("lets a block finding win over revise findings", () => {
    const input = withBody({ ...clean(), unsubscribe: { link_present: false, list_unsubscribe_post: false } }, "Hurry.");
    const result = runCodeStage(input);
    expect(result.findings.map((f) => f.severity)).toContain("revise");
    expect(result.outcome).toBe("block");
  });

  it("allows deadline and balance text when billing carries them", () => {
    const input = withBody(
      { ...clean(), billing: { deadline_iso: "2026-12-31T00:00:00.000Z", balance_text: "{{n:balance}}" } },
      "Your renewal deadline is on the billing page and the outstanding balance is {{n:balance}}."
    );
    expect(ruleIds(input)).not.toContain("ethics.false_deadline");
  });

  it("allows commercial wording for tier A or B but not C or D", () => {
    const text = "You could upgrade to the annual plan.";
    expect(ruleIds(withBody({ ...clean(), account_tier: "A" }, text))).not.toContain("ethics.pressure_low_tier");
    expect(ruleIds(withBody({ ...clean(), account_tier: "D" }, text))).toContain("ethics.pressure_low_tier");
  });

  it("does not count digits in the code-rendered footer", () => {
    expect(ruleIds(clean())).not.toContain("truth.number_outside_slot");
    expect(clean().draft.footer).toMatch(/\d/);
  });

  it("accepts proof with a permission in the valid set", () => {
    const input = {
      ...clean(),
      valid_proof_permission_refs: ["perm-ok"],
      claim_ledger: [factEntry({ is_proof: true, proof_permission_ref: "perm-ok" })]
    };
    expect(ruleIds(input)).not.toContain("truth.proof_permission_invalid");
  });

  it("uses only rule ids, categories and stages from the critic rulebook", () => {
    const source = readFileSync(join(criticSrc, "rulebook.ts"), "utf8");
    const pattern = /rule_id:\s*"([a-z_.]+)",\s*category:\s*"([a-z_]+)",\s*stage:\s*"(code|model|both)"/g;
    const rulebook = new Map(Array.from(source.matchAll(pattern), (m) => [m[1] as string, { category: m[2], stage: m[3] }]));
    expect(rulebook.size).toBeGreaterThanOrEqual(17);
    expect(/rulebook_version:\s*"1\.0\.2"/.test(source)).toBe(true);
    for (const [ruleId, rule] of Object.entries(CODE_STAGE_RULES)) {
      expect(rulebook.get(ruleId)?.category, ruleId).toBe(rule.category);
      expect(rulebook.get(ruleId)?.stage, ruleId).not.toBe("model");
    }
    for (const [ruleId, rule] of rulebook) {
      if (rule.stage === "code" || rule.stage === "both") expect(Object.keys(CODE_STAGE_RULES)).toContain(ruleId);
    }
  });

  it("validates untrusted code stage input", () => {
    expect(inspectCodeStageInput(clean()).ok).toBe(true);
    const bad = inspectCodeStageInput({ ...clean(), account_tier: "E" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("E_VALIDATION");
    const leaked = inspectCodeStageInput({ ...clean(), draft: { ...clean().draft, writerReasoning: "x" } });
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) expect(leaked.error.code).toBe("E_POLICY_BLOCK");
  });
});

describe("deep reviewer-input scan (TD-1-16)", () => {
  it("accepts input with no prohibited key", () => {
    expect(inspectCriticInputDeep({ draft: { body: "x" }, list: [{ a: 1 }] }).ok).toBe(true);
  });

  it("finds prohibited keys at any depth, case and separator insensitive", () => {
    const input = {
      draft: { meta: { "Writer-Reasoning": "x" } },
      list: [{ nested: [{ draftHistory: [] }] }],
      MODEL_CONFIDENCE: 0.5,
      "chain of thought": "y"
    };
    const result = inspectCriticInputDeep(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_POLICY_BLOCK");
      const paths = (result.error.issues ?? []).map((issue) => issue.path);
      expect(paths).toEqual(
        expect.arrayContaining(["draft.meta.Writer-Reasoning", "list.0.nested.0.draftHistory", "MODEL_CONFIDENCE", "chain of thought"])
      );
    }
  });

  it("checks every prohibited key and survives cycles", () => {
    for (const key of PROHIBITED_REVIEW_KEYS) {
      const result = inspectCriticInputDeep({ outer: { [key]: true } });
      expect(result.ok).toBe(false);
    }
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(inspectCriticInputDeep(cyclic).ok).toBe(true);
  });

  it("rejects a non-object root", () => {
    const result = inspectCriticInputDeep("text");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("E_VALIDATION");
  });

  it("leaves inspectReviewerInput top-level only", () => {
    const raw = JSON.parse(readFileSync(join(fixtureRoot, "review", "valid.reviewer-input.json"), "utf8")) as Record<string, unknown>;
    const nested = inspectReviewerInput({ ...raw, evidence_refs: [], extra: { writer_reasoning: "x" } });
    expect(nested.ok).toBe(false);
    if (!nested.ok) expect(nested.error.code).toBe("E_VALIDATION");
  });

  it("keeps the prohibited list equal to the critic prompt package copy", () => {
    const source = readFileSync(join(criticSrc, "review-input.ts"), "utf8");
    const block = /CRITIC_PROHIBITED_INPUT_KEYS = \[([^\]]*)\]/.exec(source)?.[1] ?? "";
    const keys = Array.from(block.matchAll(/"([a-z_]+)"/g), (m) => m[1]);
    expect(keys).toEqual([...PROHIBITED_REVIEW_KEYS]);
  });
});
