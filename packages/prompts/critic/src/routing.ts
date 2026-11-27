import { z } from "zod";
import { LeadTierSchema, type ContractResult } from "@fleqi/domain";
import { fail, ok } from "./errors.js";

/**
 * Critic alias routing (ARCH §6.7; agent-build-plan §10.6): `critic-strong`
 * for drafts written by `mid`, every template, trust, pricing or credit
 * claims and tier A; `critic` for the remaining drafts written by `small`.
 * Any other writer alias has no permitted reviewer, so the Critic is
 * unavailable and nothing is reviewed (fail closed, FM-21).
 */
export type CriticAlias = "critic" | "critic-strong";

export interface CriticRoutingInput {
  writer_alias: string;
  is_template: boolean;
  has_trust_pricing_or_credit_claim: boolean;
  account_tier: string;
}

const RoutingFlagsSchema = z
  .object({
    is_template: z.boolean(),
    has_trust_pricing_or_credit_claim: z.boolean(),
    account_tier: LeadTierSchema
  })
  .strict();

const WRITER_ALIASES: readonly string[] = ["mid", "small"];
const REFERENCE = "critic.routing";

export function criticAliasFor(input: CriticRoutingInput): ContractResult<CriticAlias> {
  if (!WRITER_ALIASES.includes(input.writer_alias)) {
    return fail(
      "E_CRITIC_UNAVAILABLE",
      `no Critic route for writer alias ${JSON.stringify(input.writer_alias)}`,
      "a draft is reviewed only by a Critic routed for its writer; without one nothing is approved or sent",
      REFERENCE
    );
  }
  const { writer_alias, ...rest } = input;
  const flags = RoutingFlagsSchema.safeParse(rest);
  if (!flags.success) {
    return fail(
      "E_VALIDATION",
      "critic routing input is malformed",
      "routing reads only typed flags and the account tier",
      REFERENCE,
      flags.error.issues.map((issue) => ({ path: issue.path.join(".") || "<root>", message: issue.message }))
    );
  }
  const { is_template, has_trust_pricing_or_credit_claim, account_tier } = flags.data;
  const strong = writer_alias === "mid" || is_template || has_trust_pricing_or_credit_claim || account_tier === "A";
  return ok(strong ? "critic-strong" : "critic");
}
