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
    // Fail closed: a slot block with no slot catalogue supplied cannot be checked.
    if (context.allowedIds.slot_ids !== undefined) return [];
    const issues: RuleIssue[] = [];
    output.blocks.forEach((block, index) => {
      if (block.kind === "slot") {
        issues.push({ path: dotPath("blocks", index, "slot_id"), message: "no slot catalogue was supplied; failing closed" });
      }
    });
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
