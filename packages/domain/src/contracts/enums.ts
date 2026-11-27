import { z } from "zod";

/**
 * Agent-layer catalogues (contract v0.2.0).
 *
 * Reply categories, conversion states and Brain sections follow ORCHESTRATOR_FLOW
 * A7 (default catalogs). Mission types follow OF A4. Lead tiers A to D follow
 * ARCH A6.7 (tier A routing) and the Critic rule that tiers C and D take no
 * pressure copy (agent-build-plan A10.6).
 */

/** The nine reply categories (OF A7). */
export const ReplyCategorySchema = z.enum([
  "hand_raise",
  "question",
  "objection",
  "not_now",
  "not_interested",
  "wrong_person",
  "out_of_office",
  "unsubscribe_request",
  "says_something_is_wrong"
]);
export type ReplyCategory = z.infer<typeof ReplyCategorySchema>;

/** The five conversion states (OF A7). */
export const ConversionStateSchema = z.enum([
  "new",
  "activated_not_paying",
  "at_free_limit",
  "trial_ending",
  "gone_quiet"
]);
export type ConversionState = z.infer<typeof ConversionStateSchema>;

/** The five Buyer Brain sections (OF A7). */
export const BrainSectionSchema = z.enum([
  "facts",
  "trust_facts",
  "proof",
  "objections",
  "company_settings"
]);
export type BrainSection = z.infer<typeof BrainSectionSchema>;

/** Mission types (OF A4). The MVP runs one Execute mission. */
export const MissionTypeSchema = z.enum(["execute", "advise", "instrument"]);
export type MissionType = z.infer<typeof MissionTypeSchema>;

/** Lead tiers set by code (`ledger.lead_score`); agents read them, never set them. */
export const LeadTierSchema = z.enum(["A", "B", "C", "D"]);
export type LeadTier = z.infer<typeof LeadTierSchema>;
