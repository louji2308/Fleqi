import { z } from "zod";
import { RuleIdSchema, type ContractResult, type ToolOutput } from "@fleqi/domain";
import { fail, ok } from "./errors.js";
import type { CriticReviewOutput } from "./output.js";
import { validateVerdictAgainstDraft, type ReviewDraft } from "./review-text.js";

/**
 * Critic rulebook (v1.0.1).
 *
 * Source: TT §5.2 (five check families, code first then the model; compliance
 * is code only) and agent-build-plan §10.6 (stage 1 code checks, stage 2 model
 * review; every verdict names a rule from the rulebook). `stage` says who
 * adjudicates the rule: `code` (packages/policy, TD-1-16), `model`
 * (critic.review) or `both` (code runs first; the model catches paraphrase and
 * implied meaning).
 *
 * v1.0.1 adds `ethics.banned_copy` (stage `both`) for the PV §10 banned
 * words, "Ready to", exclamation marks and emoji, so the code stage no longer
 * reports them under the model-only `ethics.manipulative_tone`.
 */
export const RULE_CATEGORIES = ["truth", "ai_claims", "ethics", "relevance", "compliance"] as const;
export const RuleCategorySchema = z.enum(RULE_CATEGORIES);
export type RuleCategory = z.infer<typeof RuleCategorySchema>;

export const RuleStageSchema = z.enum(["code", "model", "both"]);
export type RuleStage = z.infer<typeof RuleStageSchema>;

export const RuleSchema = z
  .object({
    rule_id: RuleIdSchema,
    category: RuleCategorySchema,
    text: z.string().min(1).max(500),
    stage: RuleStageSchema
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
  rulebook_version: "1.0.1",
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
      text: "The first line must cite the account's own evidence from its evidence card, not a generic statement."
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

export interface VerdictReviewContext {
  draft_id?: string;
  review_round?: number;
  /** When given, the span must slice this draft's review text and the reason carries no digit (critic.review v1.0.0). */
  draft?: ReviewDraft;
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
