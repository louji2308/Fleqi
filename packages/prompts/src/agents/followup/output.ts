import { z } from "zod";
import { ObjectionKeySchema, ReplyCategorySchema, ReplyIdSchema } from "@fleqi/domain";
import { dotPath, type IdRef, type OutputRules, type RuleIssue, type TextField } from "../../rules.js";
import { toolField, toolInput } from "../../reuse.js";

/**
 * followup.plan and followup.reply outputs (agent-build-plan 10.4).
 * No recipient and no time: the Workflow Engine computes due times, and any
 * such key is a policy block before the schema runs.
 */

/** One lead's plan: exactly the `update_ledger` input. */
export const FollowupPlanItemSchema = toolInput("update_ledger");

export const FollowupPlanOutputSchema = z.object({ plans: z.array(FollowupPlanItemSchema).min(1).max(50) }).strict();
export type FollowupPlanOutput = z.infer<typeof FollowupPlanOutputSchema>;

/** Close the reply with an outcome, or hand it to the owner as a task. */
export const FollowupReplyDispositionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("outcome"), outcome: toolField("set_outcome", "outcome") }).strict(),
  z
    .object({
      kind: z.literal("handoff"),
      owner_task_kind: toolField("create_owner_task", "kind"),
      note: toolField("create_owner_task", "note")
    })
    .strict()
]);

export const FollowupReplyOutputSchema = z
  .object({
    reply_id: ReplyIdSchema,
    category: ReplyCategorySchema,
    disposition: FollowupReplyDispositionSchema,
    objection_keys: z.array(ObjectionKeySchema).max(10)
  })
  .strict();
export type FollowupReplyOutput = z.infer<typeof FollowupReplyOutputSchema>;

export const followupPlanRules: OutputRules<FollowupPlanOutput> = {
  textFields(output): TextField[] {
    return output.plans.map((plan, index) => ({
      path: dotPath("plans", index, "selection_grounds"),
      text: plan.selection_grounds
    }));
  },
  idRefs(output): IdRef[] {
    const refs: IdRef[] = [];
    output.plans.forEach((plan, index) => {
      const base = dotPath("plans", index);
      refs.push({ kind: "lead_ids", path: dotPath(base, "lead_id"), id: plan.lead_id });
      refs.push({ kind: "play_ids", path: dotPath(base, "play_id"), id: plan.play_id });
      if (plan.offer_id !== null) refs.push({ kind: "offer_ids", path: dotPath(base, "offer_id"), id: plan.offer_id });
      refs.push({ kind: "step_ids", path: dotPath(base, "next_step_id"), id: plan.next_step_id });
      plan.stop_rule_ids.forEach((id, s) => {
        refs.push({ kind: "stop_rule_ids", path: dotPath(base, "stop_rule_ids", s), id });
      });
    });
    return refs;
  },
  extra(output): RuleIssue[] {
    const seen = new Set<string>();
    const issues: RuleIssue[] = [];
    output.plans.forEach((plan, index) => {
      if (seen.has(plan.lead_id)) {
        issues.push({ path: dotPath("plans", index, "lead_id"), message: "a lead may appear in one plan only" });
      }
      seen.add(plan.lead_id);
    });
    return issues;
  }
};

export const followupReplyRules: OutputRules<FollowupReplyOutput> = {
  textFields(output): TextField[] {
    return output.disposition.kind === "handoff" ? [{ path: "disposition.note", text: output.disposition.note }] : [];
  },
  idRefs(output): IdRef[] {
    return [
      { kind: "reply_ids", path: "reply_id", id: output.reply_id },
      ...output.objection_keys.map(
        (id, index): IdRef => ({ kind: "objection_keys", path: dotPath("objection_keys", index), id })
      )
    ];
  }
};
