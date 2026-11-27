import { z } from "zod";
import { OfferIdSchema, PlayIdSchema, RuleIdSchema, SlotIdSchema, StepIdSchema, StopRuleIdSchema } from "@fleqi/domain";

/**
 * Shapes of the context sections that the assembler builds from code-side
 * sources (not model tools). A context spec names one by `schemaRef`; code
 * validates the section against it before rendering, so a prompt's wording
 * and the data it receives cannot drift apart.
 */

/** followup.plan `confirmed_card`: the founder-confirmed card, reduced to what a plan may choose from (CF-29). */
export const ConfirmedCardContextSchema = z
  .object({
    play_id: PlayIdSchema,
    offer_id: OfferIdSchema.nullable(),
    steps: z
      .array(z.object({ step_id: StepIdSchema, purpose: z.string().min(1).max(200).optional() }).strict())
      .min(1)
      .max(20),
    stop_rule_ids: z.array(StopRuleIdSchema).min(1).max(10)
  })
  .strict();
export type ConfirmedCardContext = z.infer<typeof ConfirmedCardContextSchema>;

/**
 * messenger.free_line `revision_request`: the verdict's rule and offending
 * span, never an earlier draft. `offending_span` is the character range the
 * Critic flagged; the assembler also resolves it to `offending_text` (the
 * flagged words only) because the writer never sees the draft it points into.
 */
export const RevisionRequestContextSchema = z
  .object({
    rule_id: RuleIdSchema,
    offending_span: z
      .object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() })
      .strict()
      .refine((span) => span.end >= span.start, { message: "end must not be before start" }),
    offending_text: z.string().min(1).max(300).optional()
  })
  .strict();
export type RevisionRequestContext = z.infer<typeof RevisionRequestContextSchema>;

/** messenger.template `slot_catalogue`: the slot IDs a template may place; equal to the evidence card's slots. */
export const SlotCatalogueContextSchema = z
  .object({ slots: z.array(z.object({ slot_id: SlotIdSchema }).strict()).max(30) })
  .strict();
export type SlotCatalogueContext = z.infer<typeof SlotCatalogueContextSchema>;

export const CONTEXT_SCHEMAS = {
  ConfirmedCardContextSchema,
  RevisionRequestContextSchema,
  SlotCatalogueContextSchema
} as const;
export type ContextSchemaRef = keyof typeof CONTEXT_SCHEMAS;
export const CONTEXT_SCHEMA_REFS = Object.keys(CONTEXT_SCHEMAS) as ContextSchemaRef[];
