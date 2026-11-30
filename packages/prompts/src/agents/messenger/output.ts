import { z } from "zod";
import { dotPath, type IdRef, type OutputRules, type RuleIssue, type TextField } from "../../rules.js";
import { toolField, toolInput } from "../../reuse.js";

/**
 * messenger.template and messenger.free_line outputs (agent-build-plan 10.5).
 * Footer, signature and sender identity are added by code; nothing here
 * carries them.
 */

/** Fixed text, typed slots and exactly one free-line slot: the `write_template` input. */
export const MessengerTemplateOutputSchema = toolInput("write_template");
export type MessengerTemplateOutput = z.infer<typeof MessengerTemplateOutputSchema>;

/** Free line (160 characters at most) plus its claim ledger; each claim names exactly one of fact version ID and query ID. */
export const MessengerFreeLineOutputSchema = z
  .object({
    free_line: toolField("write_free_line", "free_line"),
    claims: toolField("write_claim_ledger", "entries")
  })
  .strict();
export type MessengerFreeLineOutput = z.infer<typeof MessengerFreeLineOutputSchema>;

/**
 * Template fixed text and subject make no factual claim (A6.5): `write_template`
 * has no claim ledger, so a statement about the product, plans, prices, trust,
 * data use, outcomes or the account would reach the Critic uncited. These
 * patterns catch the common shapes; the prompt and the Critic cover the rest.
 */
export const TEMPLATE_CLAIM_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: "product_capability", pattern: /\b(?:export(?:s|ed|ing)?|import(?:s|ed)?|integrat\w*|sync(?:s|ed)?|automat\w+|supports?|supported|works? with|connects? to|button|dashboard|feature|features|templates?|drafts? (?:follow|messages?|emails?)|generates?|stores?|stored)\b/i },
  { id: "plan_or_price", pattern: /\b(?:price|prices|pricing|costs?|per month|per year|monthly|annual|discount|free plan|paid plan|upgrade|credits?|plans?|billing|invoice)\b/i },
  { id: "trust_or_data", pattern: /\b(?:secure|secured|security|encrypt\w*|private|privacy|compliant|compliance|gdpr|soc|certified|your data|data is|we never|we do not|we don't)\b/i },
  { id: "outcome_or_comparison", pattern: /\b(?:save[sd]?|saving|faster|quicker|easier|better|improv\w+|increase[sd]?|boost\w*|grow\w*|results?|guarantee\w*|proven|best|only|more than|less than|times)\b/i },
  { id: "customers_or_proof", pattern: /\b(?:customers?|teams? (?:use|love|trust)|used by|trusted by|rated|reviews?|case stud\w+)\b/i },
  { id: "account_state", pattern: /\b(?:you (?:have|had|haven't|have not|did not|didn't|signed|created|connected|started|stopped|paused|left)|you've|your (?:trial|account|usage|workspace|data source)|has not|hasn't|have not|haven't)\b/i }
];
export const messengerTemplateRules: OutputRules<MessengerTemplateOutput> = {
  textFields(output): TextField[] {
    const fields: TextField[] = [{ path: "subject", text: output.subject }];
    output.blocks.forEach((block, index) => {
      if (block.text !== undefined) fields.push({ path: dotPath("blocks", index, "text"), text: block.text });
    });
    return fields;
  },
  idRefs(output): IdRef[] {
    const refs: IdRef[] = [
      { kind: "play_ids", path: "play_id", id: output.play_id },
      { kind: "step_ids", path: "step_id", id: output.step_id }
    ];
    output.blocks.forEach((block, index) => {
      if (block.slot_id !== undefined) {
        refs.push({ kind: "slot_ids", path: dotPath("blocks", index, "slot_id"), id: block.slot_id });
      }
    });
    return refs;
  },
  extra(output, context): RuleIssue[] {
    const issues: RuleIssue[] = [];
    const claimCheck = (path: string, text: string): void => {
      for (const { id, pattern } of TEMPLATE_CLAIM_PATTERNS) {
        if (pattern.test(text)) issues.push({ path, message: `template text must make no factual claim (${id}); put it in the cited free line` });
      }
    };
    claimCheck("subject", output.subject);
    output.blocks.forEach((block, index) => {
      if (block.kind === "fixed" && block.text !== undefined) claimCheck(dotPath("blocks", index, "text"), block.text);
    });
    // Fail closed: a slot block with no slot catalogue supplied cannot be checked.
    if (context.allowedIds.slot_ids === undefined) {
      output.blocks.forEach((block, index) => {
        if (block.kind === "slot") {
          issues.push({ path: dotPath("blocks", index, "slot_id"), message: "no slot catalogue was supplied; failing closed" });
        }
      });
    }
    return issues;
  }
};

export const messengerFreeLineRules: OutputRules<MessengerFreeLineOutput> = {
  textFields(output): TextField[] {
    return [
      { path: "free_line", text: output.free_line },
      ...output.claims.map((claim, index) => ({ path: dotPath("claims", index, "claim_text"), text: claim.claim_text }))
    ];
  },
  idRefs(output): IdRef[] {
    const refs: IdRef[] = [];
    output.claims.forEach((claim, index) => {
      if (claim.fact_version_id !== undefined) {
        refs.push({
          kind: "fact_version_ids",
          path: dotPath("claims", index, "fact_version_id"),
          id: claim.fact_version_id
        });
      }
      if (claim.query_id !== undefined) {
        refs.push({ kind: "query_ids", path: dotPath("claims", index, "query_id"), id: claim.query_id });
      }
    });
    return refs;
  }
};
