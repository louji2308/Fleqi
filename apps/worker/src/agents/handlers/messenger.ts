import { z } from "zod";
import {
  DraftIdSchema,
  EvidenceCardIdSchema,
  LeadTierSchema,
  OffendingSpanSchema,
  PlayIdSchema,
  RuleIdSchema,
  StepIdSchema,
  type ContractResult,
  type ToolOutput
} from "@fleqi/domain";
import {
  RevisionRequestContextSchema,
  SlotCatalogueContextSchema,
  type ContextSection,
  type MessengerFreeLineOutput,
  type MessengerTemplateOutput,
  type RevisionRequestContext,
  type SlotCatalogueContext
} from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { err, fail, ok } from "../runtime/errors.js";
import { failed, missing, structuredContext, validateWriter } from "./common.js";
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
    has_offer_price_or_trust_slot: z.boolean(),
    /** Set by code on a revision: the review round of the latest verdict this run answers (INV-34: an ID-like counter, no text). */
    revision_round: z.number().int().min(1).max(2).optional()
  })
  .strict();
type TemplateInputs = z.infer<typeof MessengerTemplateInputsSchema>;
type FreeLineInputs = z.infer<typeof MessengerFreeLineInputsSchema>;

/**
 * What the `revision_request` context source returns in `data`: the latest
 * verdict's rule and span, plus the text of the draft that verdict reviewed.
 * The draft text only resolves the span; it is never rendered (the writer
 * never sees earlier drafts).
 */
export const RevisionSourceDataSchema = z
  .object({
    draft_id: DraftIdSchema,
    review_round: z.number().int().min(1).max(2),
    rule_id: RuleIdSchema,
    offending_span: OffendingSpanSchema,
    /** The draft free line the span's offsets index into. */
    draft_text: z.string()
  })
  .strict();

const MAX_OFFENDING_TEXT = 300;

function revisionRequest(
  data: z.infer<typeof RevisionSourceDataSchema>,
  inputs: { draft_id: string; revision_round: number }
): ContractResult<RevisionRequestContext> {
  if (data.draft_id !== inputs.draft_id || data.review_round !== inputs.revision_round) {
    return fail(
      err(
        "E_STATE_CONFLICT",
        "the revision verdict is not the latest verdict for this draft",
        "no model call was made; no earlier verdict or draft reached the writer",
        "messenger.free_line"
      )
    );
  }
  const words = data.draft_text.slice(data.offending_span.start, data.offending_span.end).trim();
  return structuredContext(
    {
      text: "",
      data: {
        rule_id: data.rule_id,
        offending_span: data.offending_span,
        ...(words.length === 0 ? {} : { offending_text: words.slice(0, MAX_OFFENDING_TEXT) })
      }
    },
    RevisionRequestContextSchema,
    "revision_request",
    "messenger.free_line"
  );
}

interface State {
  template: ToolOutput<"get_template"> | null;
}

async function assembleMessenger(
  ctx: AssembleContext<{ play_id: string; step_id: string; evidence_card_id: string }>,
  options: {
    templateRequired: boolean;
    task: unknown;
    extra?: (card: ToolOutput<"get_evidence_card">) => Promise<ContractResult<ContextSection[]>>;
  }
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
  const extra = options.extra === undefined ? ok<ContextSection[]>([]) : await options.extra(card.value);
  if (!extra.ok) return extra;
  const sections: ContextSection[] = [
    section("template", "item", template.value ?? "none"),
    section("evidence_card", "item", card.value),
    section("cited_facts", "segment", facts.value?.items ?? []),
    ...(proof.value === null || proof.value.items.length === 0
      ? []
      : [section("uncited_facts_and_proof", "segment", proof.value.items)]),
    ...extra.value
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
      task: { task: "write the template for one play step", play_id: ctx.inputs.play_id, step_id: ctx.inputs.step_id },
      async extra(card) {
        // A template places only the evidence card's slots; the card also narrows the slot allow-list (an old template's slots do not widen it).
        const catalogue = structuredContext<SlotCatalogueContext>(
          { text: "", data: { slots: card.slots.map((slot) => ({ slot_id: slot.slot_id })) } },
          SlotCatalogueContextSchema,
          "slot_catalogue",
          "messenger.template"
        );
        if (!catalogue.ok) return catalogue;
        ctx.restrict("slot_ids", catalogue.value.slots.map((slot) => slot.slot_id));
        return ok([section("slot_catalogue", "item", catalogue.value)]);
      }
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
      task: { task: "write the free line and its claim ledger for one draft", draft_id: ctx.inputs.draft_id },
      async extra() {
        const round = ctx.inputs.revision_round;
        if (round === undefined) return ok([]);
        // A revision gets the latest verdict's rule and flagged words only, never a draft; a source that cannot supply them stops the run.
        const source = await ctx.source("revision_request", { draft_id: ctx.inputs.draft_id, review_round: String(round) });
        if (!source.ok) return source;
        const data = structuredContext(source.value, RevisionSourceDataSchema, "revision_request", "messenger.free_line");
        if (!data.ok) return data;
        const request = revisionRequest(data.value, { draft_id: ctx.inputs.draft_id, revision_round: round });
        if (!request.ok) return request;
        return ok([section("revision_request", "item", request.value)]);
      }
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
