import { z } from "zod";
import {
  CONTRACT_VERSION,
  DraftIdSchema,
  EvidenceCardIdSchema,
  LeadTierSchema,
  VerdictRecordSchema,
  type ContractResult,
  type ToolOutput,
  type VerdictSubmission
} from "@fleqi/domain";
import {
  CriticReviewOutputSchema,
  RULEBOOK_V1,
  criticAliasFor,
  inspectCriticInputShape,
  nextStateAfterVerdict,
  parseCriticOutput,
  validateVerdictAgainstRulebook,
  type CriticReviewInput
} from "@fleqi/critic-prompts";
import { inspectCodeStageInput, inspectCriticInputDeep, runCodeStage, type CodeStageFinding, type CodeStageInput } from "@fleqi/policy";
import { zodToJsonSchema } from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { err, fail, ok } from "../runtime/errors.js";
import { failed, missing } from "./common.js";
import type { AgentHandler, ShortCircuit, WriteContext, WriteOutcome } from "./types.js";

/**
 * Critic and Ethics Gateway (agent-build-plan 10.6). Stage 1 is code
 * (`@fleqi/policy` `runCodeStage`); a block or revise from it is submitted
 * without a model call. Stage 2 sees only the inspected review input. The
 * independence fields are written here, from the run, never by the model
 * (INV-15). A third revise counts as block (SM-03). No verdict sends the draft
 * to a person; nothing ever defaults to pass.
 */

/** Recorded as reviewer model ID when stage 1 decided: no model reviewed the draft. */
export const CODE_STAGE_REVIEWER = "code_stage";

export const CriticReviewInputsSchema = z
  .object({
    draft_id: DraftIdSchema,
    evidence_card_id: EvidenceCardIdSchema,
    writer_alias: z.enum(["mid", "small"]),
    writer_model_id: z.string().min(1).max(120),
    is_template: z.boolean(),
    has_trust_pricing_or_credit_claim: z.boolean(),
    account_tier: LeadTierSchema
  })
  .strict();
type Inputs = z.infer<typeof CriticReviewInputsSchema>;

interface State {
  review: CriticReviewInput;
  codeStage: CodeStageInput;
  ruleIds: string[];
}

const PROTECTED = "the draft waits for a person; nothing passes without an independent review";

function spanOf(finding: CodeStageFinding, draft: ToolOutput<"get_draft">): { start: number; end: number } {
  if (finding.span !== undefined) {
    return { start: finding.span.start, end: Math.max(finding.span.end, finding.span.start + 1) };
  }
  return { start: 0, end: Math.max(1, draft.footer.length) };
}

async function submitVerdict(
  verdict: VerdictSubmission,
  reviewerModelId: string,
  ctx: WriteContext<Inputs, State>
): Promise<WriteOutcome> {
  const bound = nextStateAfterVerdict(verdict.review_round, verdict.decision);
  const submission: VerdictSubmission =
    bound.reason === "revision_limit_reached"
      ? {
          ...verdict,
          decision: "block",
          reason: `Revision limit reached; a third revise counts as block. ${verdict.reason}`.slice(0, 500)
        }
      : verdict;
  const record = {
    contract_version: CONTRACT_VERSION,
    ...submission,
    writer_alias: ctx.inputs.writer_alias,
    writer_model_id: ctx.inputs.writer_model_id,
    reviewer_alias: ctx.alias,
    reviewer_model_id: reviewerModelId,
    independence_level: "tier" as const,
    prompt_ref: ctx.promptRef,
    decided_at: ctx.now()
  };
  const precheck = VerdictRecordSchema.safeParse({ ...record, verdict_id: ctx.uuid() });
  if (!precheck.success) {
    return failed(
      err(
        "E_CRITIC_UNAVAILABLE",
        "verdict independence fields fail the record contract",
        PROTECTED,
        "critic.verdict",
        precheck.error.issues.map((i) => ({ path: i.path.join(".") || "<root>", message: i.message }))
      )
    );
  }
  const submitted = await ctx.write("submit_verdict", submission);
  if (!submitted.ok) return failed(submitted.error);
  const stored = await ctx.recordVerdict(VerdictRecordSchema.parse({ ...record, verdict_id: submitted.value.verdict_id }));
  if (!stored.ok) return failed(stored.error);
  return {
    kind: "done",
    review_state: bound.state,
    note: bound.reason,
    ids: { verdict_id: submitted.value.verdict_id }
  };
}

export const criticReviewHandler: AgentHandler<Inputs, State, VerdictSubmission> = {
  promptId: "critic.review",
  agent: "critic",
  inputs: CriticReviewInputsSchema,
  outputJsonSchema: zodToJsonSchema(CriticReviewOutputSchema),
  alias(inputs, registry) {
    const routed = criticAliasFor({
      writer_alias: inputs.writer_alias,
      is_template: inputs.is_template,
      has_trust_pricing_or_credit_claim: inputs.has_trust_pricing_or_credit_claim,
      account_tier: inputs.account_tier
    });
    if (!routed.ok) return routed;
    const resolved = registry.resolveCritic(inputs.writer_alias, routed.value);
    if (!resolved.ok) return resolved;
    if (resolved.value.modelId === inputs.writer_model_id) {
      return fail(err("E_CRITIC_UNAVAILABLE", "the reviewer would be the model that wrote the draft", PROTECTED, "critic.route"));
    }
    return ok(routed.value);
  },
  async assemble(ctx) {
    const policy = await ctx.read("get_policy", {});
    if (!policy.ok) return policy;
    const draft = await ctx.read("get_draft", { draft_id: ctx.inputs.draft_id });
    if (!draft.ok) return draft;
    const ledger = await ctx.read("get_claim_ledger", { draft_id: ctx.inputs.draft_id });
    if (!ledger.ok) return ledger;
    const card = await ctx.read("get_evidence_card", { evidence_card_id: ctx.inputs.evidence_card_id });
    if (!card.ok) return card;
    if (policy.value === null || draft.value === null || ledger.value === null || card.value === null) {
      return fail(missing("a critic read", "critic.review"));
    }
    const facts = await ctx.source("critic_code_stage", { draft_id: ctx.inputs.draft_id });
    if (!facts.ok) return facts;

    const review = inspectCriticInputShape({
      draft: draft.value,
      claim_ledger: ledger.value,
      evidence_card: card.value,
      rulebook_version: policy.value.rulebook_version,
      review_round: draft.value.review_round,
      account_tier: ctx.inputs.account_tier
    });
    if (!review.ok) return review;
    const deep = inspectCriticInputDeep(review.value);
    if (!deep.ok) return deep;

    const data = facts.value.data;
    const codeStage = inspectCodeStageInput({
      ...(typeof data === "object" && data !== null ? data : {}),
      draft: {
        subject: draft.value.subject,
        body: draft.value.body,
        footer: draft.value.footer,
        free_line: draft.value.free_line
      },
      account_tier: ctx.inputs.account_tier
    });
    if (!codeStage.ok) return codeStage;

    const input = review.value;
    return ok({
      sections: [
        section("rulebook", "global", policy.value),
        section("draft", "item", input.draft, { source: "get_draft", id: "draft" }),
        section("claim_ledger", "item", input.claim_ledger),
        section("evidence_card", "item", input.evidence_card)
      ],
      item: [
        {
          text: JSON.stringify({
            task: "review the current draft against the rulebook",
            review_round: input.review_round,
            account_tier: input.account_tier,
            rulebook_version: input.rulebook_version
          })
        }
      ],
      state: { review: input, codeStage: codeStage.value, ruleIds: policy.value.rules.map((r) => r.rule_id) }
    });
  },
  beforeModel(inputs, state): ContractResult<ShortCircuit<Inputs, State> | null> {
    const result = runCodeStage(state.codeStage);
    if (result.outcome === "clean") return ok(null);
    const finding = result.findings.find((f) => f.severity === result.outcome) ?? result.findings[0];
    if (finding === undefined) return ok(null);
    const verdict: VerdictSubmission = {
      draft_id: inputs.draft_id,
      review_round: state.review.review_round,
      decision: result.outcome,
      rule_id: finding.rule_id as VerdictSubmission["rule_id"],
      offending_span: spanOf(finding, state.review.draft),
      reason: finding.message.slice(0, 500)
    };
    return ok({
      reason: `code stage ${result.outcome}: ${finding.rule_id}`,
      write: (ctx) => submitVerdict(verdict, CODE_STAGE_REVIEWER, ctx)
    });
  },
  validate(raw, ctx) {
    const parsed = parseCriticOutput(raw);
    if (!parsed.ok) return parsed;
    const checked = validateVerdictAgainstRulebook(parsed.value, RULEBOOK_V1, {
      draft_id: ctx.inputs.draft_id,
      review_round: ctx.state.review.review_round
    });
    if (!checked.ok) return checked;
    if (checked.value.rule_id !== null && !ctx.state.ruleIds.includes(checked.value.rule_id)) {
      return fail(
        err("E_SCHEMA_VIOLATION", "verdict cites a rule outside the served rulebook", PROTECTED, "critic.review", [
          { path: "rule_id", message: "must be a rule returned by get_policy" }
        ])
      );
    }
    return checked;
  },
  async write(output, ctx) {
    if (ctx.model === null) return failed(err("E_CRITIC_UNAVAILABLE", "no reviewer model identity", PROTECTED, "critic.review"));
    return submitVerdict(output, ctx.model.modelId, ctx);
  }
};
