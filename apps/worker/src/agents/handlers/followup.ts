import { z } from "zod";
import {
  LeadIdSchema,
  MissionIdSchema,
  ReplyIdSchema,
  type ContractResult,
  type LeadStepId,
  type ToolOutput
} from "@fleqi/domain";
import type { FollowupPlanOutput, FollowupReplyOutput } from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { err, fail, ok } from "../runtime/errors.js";
import { failed, missing, validateWriter } from "./common.js";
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

export const followupPlanHandler: AgentHandler<PlanInputs, null, FollowupPlanOutput> = {
  promptId: "followup.plan",
  agent: "lead_followup",
  inputs: FollowupPlanInputsSchema,
  async assemble(ctx) {
    const lead = await treatedLead(ctx);
    if (!lead.ok) return lead;
    const reply = await ctx.read("read_reply", { lead_id: ctx.inputs.lead_id }, { allowMissing: true });
    if (!reply.ok) return reply;
    const card = await ctx.source("confirmed_card", { mission_id: ctx.inputs.mission_id });
    if (!card.ok) return card;
    return ok({
      sections: [
        section("lead_row", "item", lead.value, { source: "get_lead", id: "lead_row" }),
        reply.value === null
          ? section("latest_reply", "item", "none")
          : section("latest_reply", "item", reply.value, { source: "read_reply", id: "latest_reply" }),
        section("confirmed_card", "segment", card.value.text, card.value.untrusted)
      ],
      item: [{ text: JSON.stringify({ task: "plan the next step for one treated lead", lead_id: ctx.inputs.lead_id }) }],
      state: null
    });
  },
  validate: (raw, ctx) => validateWriter("followup.plan", raw, ctx),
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
