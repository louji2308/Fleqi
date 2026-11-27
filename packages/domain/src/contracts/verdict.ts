import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import { DraftIdSchema, IsoDateTimeSchema, RuleIdSchema, VerdictIdSchema } from "./ids.js";
import { ModelAliasSchema, PromptRefSchema } from "./llm.js";

/**
 * Critic verdict (contract v0.2.0).
 *
 * Follows ARCH A6.7 (every verdict stores writer and reviewer alias and model
 * ID plus `independence_level`, written by the Gateway handler from the run
 * context, never by the model), ARCH A8.7 (`verdict` append-only), INV-15 and
 * agent-build-plan A10.6 (decision, rule ID from the rulebook, offending span,
 * short reason).
 *
 * Two shapes on purpose: `VerdictSubmissionSchema` is what the model may send
 * and has no independence field; `VerdictRecordSchema` is what is stored.
 */
export const VerdictDecisionSchema = z.enum(["pass", "revise", "block"]);
export type VerdictDecision = z.infer<typeof VerdictDecisionSchema>;

export const OffendingSpanSchema = z
  .object({
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative()
  })
  .strict()
  .refine((span) => span.end > span.start, { path: ["end"], message: "end must be greater than start" });
export type OffendingSpan = z.infer<typeof OffendingSpanSchema>;

const verdictSubmissionBase = z
  .object({
    draft_id: DraftIdSchema,
    review_round: z.number().int().min(1).max(3),
    decision: VerdictDecisionSchema,
    rule_id: RuleIdSchema.nullable(),
    offending_span: OffendingSpanSchema.nullable(),
    reason: z.string().min(1).max(500)
  })
  .strict();

type SubmissionShape = z.infer<typeof verdictSubmissionBase>;

function refineDecision(value: SubmissionShape, ctx: z.RefinementCtx): void {
  if (value.decision === "pass") {
    if (value.rule_id !== null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["rule_id"], message: "a pass carries no rule id" });
    }
    if (value.offending_span !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["offending_span"],
        message: "a pass carries no offending span"
      });
    }
    return;
  }
  if (value.rule_id === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["rule_id"],
      message: `a ${value.decision} must name the rulebook rule`
    });
  }
  if (value.offending_span === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["offending_span"],
      message: `a ${value.decision} must name the offending span`
    });
  }
}

/** Model-facing `submit_verdict` input. Never carries independence fields. */
export const VerdictSubmissionSchema = verdictSubmissionBase.superRefine(refineDecision);
export type VerdictSubmission = z.infer<typeof VerdictSubmissionSchema>;

const WRITER_ALIASES: readonly string[] = ["mid", "small"];
const REVIEWER_ALIASES: readonly string[] = ["critic", "critic-strong"];

/** Stored `verdict` row: the submission plus handler-written independence fields. */
export const VerdictRecordSchema = verdictSubmissionBase
  .extend({
    contract_version: ContractVersionSchema,
    verdict_id: VerdictIdSchema,
    writer_alias: ModelAliasSchema,
    writer_model_id: z.string().min(1).max(120),
    reviewer_alias: ModelAliasSchema,
    reviewer_model_id: z.string().min(1).max(120),
    independence_level: z.literal("tier"),
    prompt_ref: PromptRefSchema,
    decided_at: IsoDateTimeSchema
  })
  .strict()
  .superRefine((record, ctx) => {
    refineDecision(record, ctx);
    if (!REVIEWER_ALIASES.includes(record.reviewer_alias)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reviewer_alias"],
        message: "the reviewer alias must be critic or critic-strong"
      });
    }
    if (!WRITER_ALIASES.includes(record.writer_alias)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["writer_alias"],
        message: "the writer alias must be mid or small"
      });
    }
    if (record.reviewer_model_id === record.writer_model_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reviewer_model_id"],
        message: "the reviewer must not be the model that wrote the draft (CF-03)"
      });
    }
  });
export type VerdictRecord = z.infer<typeof VerdictRecordSchema>;
