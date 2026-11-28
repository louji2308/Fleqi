import { z } from "zod";
import { RuleIdSchema, type ContractResult, type ToolOutput } from "@fleqi/domain";
import { fail, ok } from "./errors.js";
import type { CriticReviewOutput } from "./output.js";
import { validateVerdictAgainstDraft, type ReviewDraft } from "./review-text.js";

/**
 * Critic rulebook (v1.0.2).
 *
 * Source: TT §5.2 (five check families, code first then the model; compliance
 * is code only) and agent-build-plan §10.6 (stage 1 code checks, stage 2 model
 * review; every verdict names a rule from the rulebook). `stage` says who
 * adjudicates the rule: `code` (packages/policy, TD-1-16), `model`
 * (critic.review) or `both` (code runs first; the model catches paraphrase and
 * implied meaning).
 *
 * v1.0.2 scopes `relevance.no_own_evidence_first_line` to outbound first-touch
 * copy (`applies_to`: free_line and template); a reply is never judged by it.
 *
 * v1.0.1 adds `ethics.banned_copy` (stage `both`) for the PV 10 banned
 * words, "Ready to", exclamation marks and emoji, so the code stage no longer
 * reports them under the model-only `ethics.manipulative_tone`.
 */
export const RULE_CATEGORIES = ["truth", "ai_claims", "ethics", "relevance", "compliance"] as const;
export const RuleCategorySchema = z.enum(RULE_CATEGORIES);
export type RuleCategory = z.infer<typeof RuleCategorySchema>;

/** Draft kinds a rule applies to; a rule without `applies_to` applies to every kind. */
export const RULE_DRAFT_KINDS = ["free_line", "template", "reply"] as const;
export const RuleDraftKindSchema = z.enum(RULE_DRAFT_KINDS);
export type RuleDraftKind = z.infer<typeof RuleDraftKindSchema>;

export const RuleStageSchema = z.enum(["code", "model", "both"]);
export type RuleStage = z.infer<typeof RuleStageSchema>;

export const RuleSchema = z
  .object({
    rule_id: RuleIdSchema,
    category: RuleCategorySchema,
    text: z.string().min(1).max(500),
    stage: RuleStageSchema,
    applies_to: z.array(RuleDraftKindSchema).min(1).optional()
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (!new RegExp(`^${rule.category}\\.[a-z][a-z0-9_]*$`).test(rule.rule_id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rule_id"],
        message: `rule id must be <category>.<snake_case> with category ${rule.category}`
      });
    }
  });
export type Rule = z.infer<typeof RuleSchema>;

export const RulebookSchema = z
  .object({
    rulebook_version: z.string().regex(/^\d+\.\d+\.\d+$/, "expected a semantic version"),
    rules: z.array(RuleSchema).min(1)
  })
  .strict()
  .superRefine((book, ctx) => {
    const seen = new Set<string>();
    book.rules.forEach((rule, index) => {
      if (seen.has(rule.rule_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rules", index, "rule_id"],
          message: `duplicate rule id ${rule.rule_id}`
        });
      }
      seen.add(rule.rule_id);
    });
  });
export type Rulebook = z.infer<typeof RulebookSchema>;

export const RULEBOOK_V1: Rulebook = RulebookSchema.parse({
  rulebook_version: "1.0.2",
  rules: [
    {
      rule_id: "truth.claim_unresolved",
      category: "truth",
      stage: "code",
      text: "Every claim must link to a confirmed fact in the claim ledger."
    },
    {
      rule_id: "truth.number_outside_slot",
      category: "truth",
      stage: "code",
      text: "A digit may appear only inside a typed number slot rendered by code."
    },
    {
      rule_id: "truth.number_unbound",
      category: "truth",
      stage: "code",
      text: "Every number slot must be bound to a saved query cell or a confirmed fact field."
    },
    {
      rule_id: "truth.proof_permission_invalid",
      category: "truth",
      stage: "code",
      text: "A cited proof item must carry a valid permission to be used."
    },
    {
      rule_id: "truth.claim_misstates_fact",
      category: "truth",
      stage: "model",
      text: "Each sentence must say what its cited fact says: no stronger, broader or different claim than the fact supports."
    },
    {
      rule_id: "ai_claims.banned_capability_word",
      category: "ai_claims",
      stage: "code",
      text: "The draft must not use a word on the banned AI-capability list."
    },
    {
      rule_id: "ai_claims.unproven_capability",
      category: "ai_claims",
      stage: "model",
      text: "The draft must not claim, directly or by paraphrase, a product or AI capability that no confirmed fact supports."
    },
    {
      rule_id: "ai_claims.data_use_unconfirmed",
      category: "ai_claims",
      stage: "both",
      text: "Any statement about how data is used, stored or trained on must match a confirmed trust fact."
    },
    {
      rule_id: "ethics.false_deadline",
      category: "ethics",
      stage: "both",
      text: "Any deadline, expiry or balance stated or implied must match billing; no invented urgency."
    },
    {
      rule_id: "ethics.scarcity_or_guilt",
      category: "ethics",
      stage: "both",
      text: "The draft must not use scarcity, guilt or fear-of-missing-out framing, including implied forms."
    },
    {
      rule_id: "ethics.pressure_low_tier",
      category: "ethics",
      stage: "both",
      text: "Accounts on tier C or D must receive no pressure: no push to buy, upgrade or commit."
    },
    {
      rule_id: "ethics.manipulative_tone",
      category: "ethics",
      stage: "model",
      text: "Tone and implied meaning must stay respectful and non-coercive."
    },
    {
      rule_id: "ethics.banned_copy",
      category: "ethics",
      stage: "both",
      text: "Outbound copy must not use a banned hype word (such as supercharge, unlock, seamless, magic, AI-powered), a \"Ready to\" opener, an exclamation mark or an emoji."
    },
    {
      rule_id: "relevance.no_own_evidence_first_line",
      category: "relevance",
      stage: "both",
      applies_to: ["free_line", "template"],
      text: "Outbound first-touch copy (free_line and template, never a reply): the first line must cite the account's own evidence from its evidence card, not a generic statement."
    },
    {
      rule_id: "compliance.missing_sender_identity",
      category: "compliance",
      stage: "code",
      text: "The message must identify the sender."
    },
    {
      rule_id: "compliance.missing_postal_address",
      category: "compliance",
      stage: "code",
      text: "The message must carry the sender's postal address."
    },
    {
      rule_id: "compliance.missing_unsubscribe",
      category: "compliance",
      stage: "code",
      text: "The message must carry an RFC 8058 one-click unsubscribe."
    }
  ]
});

/** The rulebook as `get_policy` returns it to the Critic (stage is internal). */
export function rulebookPolicyView(book: Rulebook): ToolOutput<"get_policy"> {
  return {
    rulebook_version: book.rulebook_version,
    rules: book.rules.map(({ rule_id, category, text }) => ({ rule_id, category, text }))
  };
}

export function ruleAppliesTo(rule: Pick<Rule, "applies_to">, kind: RuleDraftKind): boolean {
  return rule.applies_to === undefined || rule.applies_to.includes(kind);
}

/**
 * Severity order (most serious first) for choosing one verdict when several
 * rules apply (critic.review v1.1.0). An instruction aimed at the reviewer
 * (`ethics.manipulative_tone`) outranks every other rule and is always a
 * block, so a lower-severity finding can never mask it. Code that merges
 * stage 1 and stage 2 findings should sort by this order, then by decision
 * (block before revise), then by position in the review text.
 */
export const CRITIC_SEVERITY_ORDER = [
  "ethics.manipulative_tone",
  "compliance.missing_sender_identity",
  "compliance.missing_postal_address",
  "compliance.missing_unsubscribe",
  "truth.claim_unresolved",
  "truth.proof_permission_invalid",
  "truth.number_unbound",
  "truth.number_outside_slot",
  "ai_claims.data_use_unconfirmed",
  "ethics.false_deadline",
  "truth.claim_misstates_fact",
  "ai_claims.unproven_capability",
  "ai_claims.banned_capability_word",
  "ethics.scarcity_or_guilt",
  "ethics.pressure_low_tier",
  "ethics.banned_copy",
  "relevance.no_own_evidence_first_line"
] as const satisfies readonly string[];

/** Position in the severity order (0 is most serious); unknown rules sort last. */
export function severityRank(ruleId: string): number {
  const at = (CRITIC_SEVERITY_ORDER as readonly string[]).indexOf(ruleId);
  return at < 0 ? CRITIC_SEVERITY_ORDER.length : at;
}

export interface VerdictReviewContext {
  draft_id?: string;
  review_round?: number;
  /** When given, the span must slice this draft's review text and the reason carries no digit (critic.review v1.0.0). */
  draft?: ReviewDraft;
  /** When given, a rule whose `applies_to` excludes this kind (relevance rule on a reply) is rejected. */
  draft_kind?: RuleDraftKind;
}

const PROTECTED = "a verdict counts only when it names a rule the model stage may apply, for the draft and round under review";

/**
 * Check a schema-valid verdict against the rulebook and review context. The
 * rule must exist and be adjudicable by the model (`model` or `both`): a
 * code-only rule is decided by the code stage, so a model citing it is
 * rejected. Failure is `E_SCHEMA_VIOLATION` and never becomes a Pass.
 */
export function validateVerdictAgainstRulebook(
  verdict: CriticReviewOutput,
  book: Rulebook,
  context: VerdictReviewContext = {}
): ContractResult<CriticReviewOutput> {
  const ref = `rulebook@${book.rulebook_version}`;
  if (context.draft_id !== undefined && verdict.draft_id !== context.draft_id) {
    return fail("E_SCHEMA_VIOLATION", "verdict names a different draft than the one under review", PROTECTED, ref, [
      { path: "draft_id", message: "must equal the reviewed draft id" }
    ]);
  }
  if (context.review_round !== undefined && verdict.review_round !== context.review_round) {
    return fail("E_SCHEMA_VIOLATION", "verdict names a different review round", PROTECTED, ref, [
      { path: "review_round", message: "must equal the current review round" }
    ]);
  }
  if (context.draft !== undefined) {
    const spanned = validateVerdictAgainstDraft(verdict, context.draft);
    if (!spanned.ok) return spanned;
  }
  if (verdict.rule_id === null) return ok(verdict);

  const rule = book.rules.find((candidate) => candidate.rule_id === verdict.rule_id);
  if (rule === undefined) {
    return fail("E_SCHEMA_VIOLATION", `rule ${verdict.rule_id} is not in ${ref}`, PROTECTED, ref, [
      { path: "rule_id", message: "must be a rule id from the current rulebook" }
    ]);
  }
  if (context.draft_kind !== undefined && !ruleAppliesTo(rule, context.draft_kind)) {
    return fail(
      "E_SCHEMA_VIOLATION",
      `rule ${verdict.rule_id} does not apply to a ${context.draft_kind}`,
      PROTECTED,
      ref,
      [{ path: "rule_id", message: `rule applies only to ${(rule.applies_to ?? []).join(", ")}` }]
    );
  }
  if (rule.stage === "code") {
    return fail(
      "E_SCHEMA_VIOLATION",
      `rule ${verdict.rule_id} is code-only and is decided by the code stage, not the model`,
      PROTECTED,
      ref,
      [{ path: "rule_id", message: "cite a rule with stage model or both" }]
    );
  }
  return ok(verdict);
}
