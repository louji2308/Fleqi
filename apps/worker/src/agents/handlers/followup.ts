import { z } from "zod";
import {
  LeadIdSchema,
  MissionIdSchema,
  ReplyIdSchema,
  type ContractResult,
  type LeadStepId,
  type ToolOutput,
  type ValidationIssue
} from "@fleqi/domain";
import {
  ConfirmedCardContextSchema,
  type ConfirmedCardContext,
  type FollowupPlanOutput,
  type FollowupReplyOutput
} from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { err, fail, ok } from "../runtime/errors.js";
import { failed, missing, structuredContext, validateWriter, withIssues } from "./common.js";
import type { AgentHandler, AssembleContext } from "./types.js";

/**
 * Lead Follow-up (agent-build-plan 10.4). One run per treated lead. A lead the
 * gateway does not return for the mission (holdout or not treated) stops the
 * run before any model call (INV-03, INV-04). Play and offer IDs come from the
 * confirmed card only (CF-29). No recipient and no time: the Workflow Engine
 * computes due times.
 */

export const FollowupPlanInputsSchema = z.object({ mission_id: MissionIdSchema, lead_id: LeadIdSchema }).strict();
export const FollowupReplyInputsSchema = z
  .object({
    mission_id: MissionIdSchema,
    lead_id: LeadIdSchema,
    reply_id: ReplyIdSchema,
    /** CF-10: `small`, moved to `mid` by configuration when the macro-F1 gate fails. */
    reply_sorting_alias: z.enum(["small", "mid"]).optional()
  })
  .strict();
type PlanInputs = z.infer<typeof FollowupPlanInputsSchema>;
type ReplyInputs = z.infer<typeof FollowupReplyInputsSchema>;

type Lead = ToolOutput<"get_lead">["items"][number];

async function treatedLead(
  ctx: AssembleContext<{ mission_id: string; lead_id: string }>
): Promise<ContractResult<Lead>> {
  const leads = await ctx.read("get_lead", { mission_id: ctx.inputs.mission_id, limit: 50 }, { collect: false });
  if (!leads.ok) return leads;
  const lead = leads.value?.items.find((item) => item.lead_id === ctx.inputs.lead_id);
  if (lead === undefined) {
    return fail(
      err(
        "E_HOLDOUT_PROTECTED",
        "the lead is not in the mission's treatment list",
        "no model saw the account and nothing was written for it",
        "followup"
      )
    );
  }
  ctx.restrict("lead_ids", [lead.lead_id]);
  return ok(lead);
}

interface PlanState {
  card: ConfirmedCardContext;
}

export const followupPlanHandler: AgentHandler<PlanInputs, PlanState, FollowupPlanOutput> = {
  promptId: "followup.plan",
  agent: "lead_followup",
  inputs: FollowupPlanInputsSchema,
  async assemble(ctx) {
    const lead = await treatedLead(ctx);
    if (!lead.ok) return lead;
    const reply = await ctx.read("read_reply", { lead_id: ctx.inputs.lead_id }, { allowMissing: true });
    if (!reply.ok) return reply;
    const source = await ctx.source("confirmed_card", { mission_id: ctx.inputs.mission_id });
    if (!source.ok) return source;
    const parsed = structuredContext(source.value, ConfirmedCardContextSchema, "confirmed_card", "followup.plan");
    if (!parsed.ok) return parsed;
    const card = parsed.value;
    // CF-29: a plan chooses from the confirmed card only, so the card narrows every catalogue allow-list.
    ctx.restrict("play_ids", [card.play_id]);
    ctx.restrict("offer_ids", card.offer_id === null ? [] : [card.offer_id]);
    ctx.restrict("step_ids", card.steps.map((step) => step.step_id));
    ctx.restrict("stop_rule_ids", card.stop_rule_ids);
    return ok({
      sections: [
        section("lead_row", "item", lead.value, { source: "get_lead", id: "lead_row" }),
        reply.value === null
          ? section("latest_reply", "item", "none")
          : section("latest_reply", "item", reply.value, { source: "read_reply", id: "latest_reply" }),
        section("confirmed_card", "segment", card)
      ],
      item: [{ text: JSON.stringify({ task: "plan the next step for one treated lead", lead_id: ctx.inputs.lead_id }) }],
      state: { card }
    });
  },
  validate(raw, ctx) {
    const value = validateWriter("followup.plan", raw, ctx);
    if (!value.ok) return value;
    const { card } = ctx.state;
    const issues: ValidationIssue[] = [];
    if (value.value.plans.length !== 1) issues.push({ path: "plans", message: "plan exactly the one lead in the item" });
    value.value.plans.forEach((plan, index) => {
      const at = `plans.${index}`;
      if (plan.lead_id !== ctx.inputs.lead_id) issues.push({ path: `${at}.lead_id`, message: "the plan must be for the lead in the item" });
      if (plan.play_id !== card.play_id) issues.push({ path: `${at}.play_id`, message: "play_id must be the confirmed card's play" });
      if (plan.offer_id !== card.offer_id) {
        issues.push({ path: `${at}.offer_id`, message: "offer_id must be the confirmed card's offer, or null when it has none" });
      }
      if (card.stop_rule_ids.some((id) => !plan.stop_rule_ids.includes(id as never))) {
        issues.push({ path: `${at}.stop_rule_ids`, message: "every stop rule of the confirmed card must be listed" });
      }
    });
    return withIssues(value, issues, "validate:followup.plan");
  },
  async write(output, ctx) {
    const steps: LeadStepId[] = [];
    for (const plan of output.plans) {
      const ledger = await ctx.write("update_ledger", plan);
      if (!ledger.ok) return failed(ledger.error);
      const scheduled = await ctx.write("schedule_step", { lead_id: plan.lead_id, step_id: plan.next_step_id });
      if (!scheduled.ok) return failed(scheduled.error);
      steps.push(ledger.value.lead_step_id, scheduled.value.lead_step_id);
    }
    return { kind: "done", ids: { lead_step_ids: steps } };
  }
};

export const followupReplyHandler: AgentHandler<ReplyInputs, null, FollowupReplyOutput> = {
  promptId: "followup.reply",
  agent: "lead_followup",
  inputs: FollowupReplyInputsSchema,
  alias: (inputs) => ok(inputs.reply_sorting_alias ?? "small"),
  async assemble(ctx) {
    const lead = await treatedLead(ctx);
    if (!lead.ok) return lead;
    const reply = await ctx.read("read_reply", { lead_id: ctx.inputs.lead_id, reply_id: ctx.inputs.reply_id });
    if (!reply.ok) return reply;
    if (reply.value === null) return fail(missing("read_reply", "followup.reply"));
    ctx.restrict("reply_ids", [reply.value.reply_id]);
    const blockers = await ctx.read("get_blockers", { lead_id: ctx.inputs.lead_id });
    if (!blockers.ok) return blockers;
    return ok({
      sections: [
        section("lead_row", "item", lead.value, { source: "get_lead", id: "lead_row" }),
        section("latest_reply", "item", reply.value, { source: "read_reply", id: "latest_reply" }),
        section("objection_tags", "item", blockers.value?.blockers ?? [])
      ],
      item: [{ text: JSON.stringify({ task: "sort one reply into a category and an outcome or handoff", reply_id: ctx.inputs.reply_id }) }],
      state: null
    });
  },
  validate: (raw, ctx) => validateWriter("followup.reply", raw, ctx),
  async write(output, ctx) {
    const ids: Record<string, string | string[]> = {};
    if (output.disposition.kind === "outcome") {
      const set = await ctx.write("set_outcome", {
        lead_id: ctx.inputs.lead_id,
        reply_id: output.reply_id,
        reply_category: output.category,
        outcome: output.disposition.outcome
      });
      if (!set.ok) return failed(set.error);
    } else {
      const task = await ctx.write("create_owner_task", {
        lead_id: ctx.inputs.lead_id,
        kind: output.disposition.owner_task_kind,
        note: output.disposition.note
      });
      if (!task.ok) return failed(task.error);
      ids.owner_task_id = task.value.owner_task_id;
    }
    if (output.objection_keys.length > 0) {
      const tagged = await ctx.write("tag_for_brain", { reply_id: output.reply_id, objection_keys: output.objection_keys });
      if (!tagged.ok) return failed(tagged.error);
    }
    return { kind: "done", ids };
  }
};
