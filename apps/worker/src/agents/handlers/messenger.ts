import { z } from "zod";
import {
  DraftIdSchema,
  EvidenceCardIdSchema,
  LeadTierSchema,
  PlayIdSchema,
  StepIdSchema,
  type ContractResult,
  type ToolOutput
} from "@fleqi/domain";
import type { ContextSection, MessengerFreeLineOutput, MessengerTemplateOutput } from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { fail, ok } from "../runtime/errors.js";
import { failed, missing, validateWriter } from "./common.js";
import type { AgentHandler, AssembleContext, Assembled } from "./types.js";

/**
 * Conversion Messenger (agent-build-plan 10.5). Confirmed facts only (the
 * gateway's `get_facts` returns confirmed facts); claim ledger IDs are limited
 * to IDs read in this run (INV-10). Free line and claim ledger route by CF-16.
 * Revision input is the verdict's rule and span plus current template and
 * evidence, never earlier drafts.
 */

export const MessengerTemplateInputsSchema = z
  .object({ play_id: PlayIdSchema, step_id: StepIdSchema, evidence_card_id: EvidenceCardIdSchema })
  .strict();
export const MessengerFreeLineInputsSchema = z
  .object({
    draft_id: DraftIdSchema,
    play_id: PlayIdSchema,
    step_id: StepIdSchema,
    evidence_card_id: EvidenceCardIdSchema,
    account_tier: LeadTierSchema,
    /** Set by code from the step's slots (CF-16). */
    has_offer_price_or_trust_slot: z.boolean()
  })
  .strict();
type TemplateInputs = z.infer<typeof MessengerTemplateInputsSchema>;
type FreeLineInputs = z.infer<typeof MessengerFreeLineInputsSchema>;

interface State {
  template: ToolOutput<"get_template"> | null;
}

async function assembleMessenger(
  ctx: AssembleContext<{ play_id: string; step_id: string; evidence_card_id: string }>,
  options: { templateRequired: boolean; task: unknown }
): Promise<ContractResult<Assembled<State>>> {
  const template = await ctx.read(
    "get_template",
    { play_id: ctx.inputs.play_id, step_id: ctx.inputs.step_id },
    { allowMissing: !options.templateRequired }
  );
  if (!template.ok) return template;
  if (options.templateRequired && template.value === null) return fail(missing("get_template", "messenger"));
  const card = await ctx.read("get_evidence_card", { evidence_card_id: ctx.inputs.evidence_card_id });
  if (!card.ok) return card;
  if (card.value === null) return fail(missing("get_evidence_card", "messenger"));
  const facts = await ctx.read("get_facts", { limit: 50 });
  if (!facts.ok) return facts;
  const proof = await ctx.read("get_facts", { section: "proof", limit: 20 });
  if (!proof.ok) return proof;
  ctx.restrict("play_ids", [ctx.inputs.play_id]);
  ctx.restrict("step_ids", [ctx.inputs.step_id]);
  const sections: ContextSection[] = [
    section("template", "item", template.value ?? "none"),
    section("evidence_card", "item", card.value),
    section("cited_facts", "segment", facts.value?.items ?? []),
    ...(proof.value === null || proof.value.items.length === 0
      ? []
      : [section("uncited_facts_and_proof", "segment", proof.value.items)])
  ];
  return ok({ sections, item: [{ text: JSON.stringify(options.task) }], state: { template: template.value } });
}

export const messengerTemplateHandler: AgentHandler<TemplateInputs, State, MessengerTemplateOutput> = {
  promptId: "messenger.template",
  agent: "conversion_messenger",
  inputs: MessengerTemplateInputsSchema,
  assemble: (ctx) =>
    assembleMessenger(ctx, {
      templateRequired: false,
      task: { task: "write the template for one play step", play_id: ctx.inputs.play_id, step_id: ctx.inputs.step_id }
    }),
  validate: (raw, ctx) => validateWriter("messenger.template", raw, ctx),
  async write(output, ctx) {
    const written = await ctx.write("write_template", output);
    if (!written.ok) return failed(written.error);
    return { kind: "done", ids: { template_version_id: written.value.template_version_id } };
  }
};

export const messengerFreeLineHandler: AgentHandler<FreeLineInputs, State, MessengerFreeLineOutput> = {
  promptId: "messenger.free_line",
  agent: "conversion_messenger",
  inputs: MessengerFreeLineInputsSchema,
  alias: (inputs) => ok(inputs.account_tier === "A" || inputs.has_offer_price_or_trust_slot ? "mid" : "small"),
  assemble: (ctx) =>
    assembleMessenger(ctx, {
      templateRequired: true,
      task: { task: "write the free line and its claim ledger for one draft", draft_id: ctx.inputs.draft_id }
    }),
  validate: (raw, ctx) => validateWriter("messenger.free_line", raw, ctx),
  async write(output, ctx) {
    const template = ctx.state.template;
    if (template === null) return failed(missing("get_template", "messenger.free_line"));
    const line = await ctx.write("write_free_line", {
      draft_id: ctx.inputs.draft_id,
      template_version_id: template.template_version_id,
      free_line: output.free_line
    });
    if (!line.ok) return failed(line.error);
    const ledger = await ctx.write("write_claim_ledger", { draft_id: ctx.inputs.draft_id, entries: output.claims });
    if (!ledger.ok) return failed(ledger.error);
    return {
      kind: "done",
      ids: {
        draft_free_line_id: line.value.draft_free_line_id,
        claim_ledger_entry_ids: [...ledger.value.claim_ledger_entry_ids]
      }
    };
  }
};
