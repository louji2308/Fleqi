import { z } from "zod";
import { dotPath, type IdRef, type OutputRules, type TextField } from "../../rules.js";
import { toolField, toolInput } from "../../reuse.js";

/**
 * brain.section_builder output, parsed form (agent-build-plan 10.1).
 *
 * In production this prompt runs with Citations, so the raw response is cited
 * text and a deterministic parser produces this shape. `simulated` is not a
 * model field: the runtime copies it from the source document.
 */

/** Proposal kind that each section may use; proof items go through `add_proof_item`, not this output. */
const KIND_FOR_SECTION = {
  facts: "fact",
  trust_facts: "trust_fact",
  objections: "objection",
  company_settings: "company_setting"
} as const;

export const BrainProposalSchema = z
  .object({
    section: toolField("propose_fact", "section"),
    kind: toolField("propose_fact", "kind"),
    statement: toolField("propose_fact", "statement"),
    citations: toolField("propose_fact", "citations"),
    trust_source_document_id: toolField("propose_fact", "trust_source_document_id"),
    from_third_party_text: toolField("propose_fact", "from_third_party_text")
  })
  .strict()
  .superRefine((proposal, ctx) => {
    // Delegate to the tool contract so the trust-fact source rule (INV-22) stays defined once.
    const asTool = toolInput("propose_fact").safeParse({ ...proposal, simulated: false });
    if (!asTool.success) {
      for (const issue of asTool.error.issues) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message });
      }
    }
    const expected = proposal.section === "proof" ? undefined : KIND_FOR_SECTION[proposal.section];
    if (expected === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["section"],
        message: "proof items are written through add_proof_item, not proposed as facts"
      });
    } else if (proposal.kind !== expected) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["kind"],
        message: `section ${proposal.section} takes kind ${expected}, got ${proposal.kind}`
      });
    }
  });
export type BrainProposal = z.infer<typeof BrainProposalSchema>;

export const BrainSectionBuilderOutputSchema = z
  .object({ proposals: z.array(BrainProposalSchema).max(50) })
  .strict();
export type BrainSectionBuilderOutput = z.infer<typeof BrainSectionBuilderOutputSchema>;

export const brainSectionBuilderRules: OutputRules<BrainSectionBuilderOutput> = {
  textFields(output): TextField[] {
    return output.proposals.map((proposal, index) => ({
      path: dotPath("proposals", index, "statement"),
      text: proposal.statement
    }));
  },
  idRefs(output): IdRef[] {
    const refs: IdRef[] = [];
    output.proposals.forEach((proposal, index) => {
      proposal.citations.forEach((citation, c) => {
        const base = dotPath("proposals", index, "citations", c);
        refs.push({
          kind: "source_document_ids",
          path: dotPath(base, "source_document_id"),
          id: citation.source_document_id
        });
        refs.push({ kind: "chunk_ids", path: dotPath(base, "chunk_id"), id: citation.chunk_id });
      });
      if (proposal.trust_source_document_id !== undefined) {
        refs.push({
          kind: "source_document_ids",
          path: dotPath("proposals", index, "trust_source_document_id"),
          id: proposal.trust_source_document_id
        });
      }
    });
    return refs;
  }
};
