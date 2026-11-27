import { z } from "zod";
import { FactVersionIdSchema, Sha256Schema } from "./ids.js";

/**
 * Typed number slots (contract v0.2.0).
 *
 * Follows ARCH A6.6 (model-written text MUST NOT contain a digit; a number is
 * a typed slot `{{n:<slot_id>}}` bound to a `query_id` cell or a fact field and
 * rendered by code), INV-11 and AD-25. The helpers are the shared primitive for
 * the Critic's digit-outside-slot check and every agent output validator.
 */

/** Slot token. Non-global on purpose: a shared global RegExp keeps `lastIndex` state. */
export const NUMBER_SLOT_PATTERN = /\{\{n:([a-z0-9_]{1,64})\}\}/;

/** Slot ID as it appears inside `{{n:<slot_id>}}`. */
export const SlotIdSchema = z
  .string()
  .regex(/^[a-z0-9_]{1,64}$/, "expected a slot id of 1 to 64 lowercase letters, digits or underscores");
export type SlotId = z.infer<typeof SlotIdSchema>;

const queryCellSource = z
  .object({
    kind: z.literal("query_cell"),
    query_id: Sha256Schema,
    row: z.number().int().nonnegative(),
    column: z.string().min(1).max(120)
  })
  .strict();

const factFieldSource = z
  .object({
    kind: z.literal("fact_field"),
    fact_version_id: FactVersionIdSchema,
    field: z.string().min(1).max(120)
  })
  .strict();

/** Where a slot's value comes from: a `query_run` cell or a confirmed fact field. */
export const SlotSourceSchema = z.discriminatedUnion("kind", [queryCellSource, factFieldSource]);
export type SlotSource = z.infer<typeof SlotSourceSchema>;

export const SlotBindingSchema = z
  .object({
    slot_id: SlotIdSchema,
    source: SlotSourceSchema
  })
  .strict();
export type SlotBinding = z.infer<typeof SlotBindingSchema>;

/** Slot IDs in order of appearance, duplicates kept. */
export function extractNumberSlots(text: string): string[] {
  const pattern = new RegExp(NUMBER_SLOT_PATTERN.source, "g");
  return Array.from(text.matchAll(pattern), (match) => match[1] as string);
}

/**
 * True when a digit appears outside a `{{n:...}}` token. Any Unicode decimal
 * digit counts, so non-ASCII digits cannot bypass the rule.
 */
export function containsUnslottedDigit(text: string): boolean {
  const pattern = new RegExp(NUMBER_SLOT_PATTERN.source, "g");
  return /\p{Nd}/u.test(text.replace(pattern, ""));
}
