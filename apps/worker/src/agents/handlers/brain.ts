import { z } from "zod";
import {
  BrainSectionSchema,
  RunIdSchema,
  Sha256Schema,
  type BrainVersionId,
  type ContractResult,
  type FactVersionId,
  type ValidationIssue
} from "@fleqi/domain";
import type { BrainSectionBuilderOutput } from "@fleqi/prompts";
import type { ToolGatewayPort, RunToken } from "../ports/index.js";
import { section } from "../runtime/context.js";
import { err, fail, ok } from "../runtime/errors.js";
import { failed, missing, validateWriter, withIssues } from "./common.js";
import type { AgentHandler } from "./types.js";

/**
 * Buyer Brain section builder (agent-build-plan 10.1). Every fact starts
 * inferred; the agent never confirms. The Simulated label of a proposal is
 * copied by code from the cited source chunks, never set by the model.
 */

export const BrainSectionBuilderInputsSchema = z
  .object({
    section: BrainSectionSchema,
    /** Code-built search text for the section (not customer text). */
    query: z.string().min(1).max(500),
    limit: z.number().int().min(1).max(50).optional()
  })
  .strict();
type Inputs = z.infer<typeof BrainSectionBuilderInputsSchema>;

/** Passages shown as the item under review; the rest is the cut-first section. */
export const PASSAGES_UNDER_REVIEW = 5;

interface State {
  simulatedChunks: Record<string, boolean>;
  /** Passages the model was shown, by chunk id, for the citation span check. */
  passages: Record<string, { source_document_id: string; excerpt: string; is_third_party: boolean }>;
}

/**
 * Code checks the model cannot be trusted with: every proposal is for the run's
 * section, and every citation slices a non-empty span out of the excerpt of the
 * chunk it names (the founder is shown exactly that span).
 */
export function proposalIssues(output: BrainSectionBuilderOutput, section: string, state: State): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  output.proposals.forEach((proposal, index) => {
    const base = `proposals.${index}`;
    if (proposal.section !== section) {
      issues.push({ path: `${base}.section`, message: `section must be the run's section ${section}` });
    }
    let citesThirdParty = false;
    proposal.citations.forEach((citation, c) => {
      const path = `${base}.citations.${c}`;
      const passage = state.passages[citation.chunk_id];
      if (passage === undefined) {
        issues.push({ path: `${path}.chunk_id`, message: "chunk was not among the passages in this request" });
        return;
      }
      if (passage.is_third_party) {
        citesThirdParty = true;
        if (proposal.kind === "trust_fact") {
          issues.push({ path: `${path}.chunk_id`, message: "a trust fact must not cite a third-party passage (is_third_party true)" });
        }
      }
      if (passage.source_document_id !== citation.source_document_id) {
        issues.push({ path: `${path}.source_document_id`, message: "source document does not own the cited chunk" });
      }
      const length = passage.excerpt.length;
      if (citation.quote_end > length) {
        issues.push({ path: `${path}.quote_end`, message: `offset is past the end of the excerpt (length ${length})` });
      } else if (passage.excerpt.slice(citation.quote_start, citation.quote_end).trim().length === 0) {
        issues.push({ path: `${path}.quote_start`, message: "offsets select no text from the excerpt" });
      }
    });
    if (citesThirdParty && !proposal.from_third_party_text) {
      issues.push({ path: `${base}.from_third_party_text`, message: "a proposal citing a third-party passage must set from_third_party_text to true" });
    }
  });
  return issues;
}

export const brainSectionBuilderHandler: AgentHandler<Inputs, State, BrainSectionBuilderOutput> = {
  promptId: "brain.section_builder",
  agent: "buyer_brain",
  inputs: BrainSectionBuilderInputsSchema,
  async assemble(ctx) {
    const current = await ctx.source("section_current_version", { section: ctx.inputs.section });
    if (!current.ok) return current;
    const found = await ctx.read("search_sources", {
      query: ctx.inputs.query,
      section: ctx.inputs.section,
      limit: ctx.inputs.limit ?? 20
    });
    if (!found.ok) return found;
    if (found.value === null) return fail(missing("search_sources", "brain.section_builder"));
    const items = found.value.items;
    const review = items.slice(0, PASSAGES_UNDER_REVIEW);
    const rest = items.slice(PASSAGES_UNDER_REVIEW);
    const sections = [
      section("section_current_version", "segment", current.value.text, current.value.untrusted),
      section("passage_under_review", "item", review, { source: "search_sources", id: "passage_under_review" }),
      ...(rest.length === 0
        ? []
        : [section("lowest_ranked_passages", "item", rest, { source: "search_sources", id: "lowest_ranked_passages" })])
    ];
    return ok({
      sections,
      item: [{ text: JSON.stringify({ task: "propose facts for one Brain section", section: ctx.inputs.section }) }],
      state: {
        simulatedChunks: Object.fromEntries(items.map((i) => [i.chunk_id, i.simulated])),
        passages: Object.fromEntries(items.map((i) => [i.chunk_id, { source_document_id: i.source_document_id, excerpt: i.excerpt, is_third_party: i.is_third_party }]))
      }
    });
  },
  validate(raw, ctx) {
    const value = validateWriter("brain.section_builder", raw, ctx);
    if (!value.ok) return value;
    return withIssues(value, proposalIssues(value.value, ctx.inputs.section, ctx.state), "validate:brain.section_builder");
  },
  async write(output, ctx) {
    const plain: FactVersionId[] = [];
    const trust: FactVersionId[] = [];
    for (const proposal of output.proposals) {
      const simulated = ctx.simulated || proposal.citations.some((c) => ctx.state.simulatedChunks[c.chunk_id] === true);
      const written = await ctx.write("propose_fact", { ...proposal, simulated });
      if (!written.ok) return failed(written.error);
      (proposal.kind === "trust_fact" ? trust : plain).push(written.value.fact_version_id);
    }
    for (const [ids, reason] of [
      [plain, "new_fact"],
      [trust, "trust_fact"]
    ] as const) {
      if (ids.length === 0) continue;
      const requested = await ctx.write("request_confirmation", { fact_version_ids: ids, reason });
      if (!requested.ok) return failed(requested.error);
    }
    return { kind: "done", ids: { fact_version_ids: [...plain, ...trust] } };
  }
};

/* -------------------------------------------------------------------------- */
/* Deterministic committer (INV-21)                                            */
/* -------------------------------------------------------------------------- */

export const BRAIN_BUILDER_COUNT = 5;

export interface BuilderRunSummary {
  run_id: string;
  status: string;
  stop_reason: string;
}

export type CommitDecision =
  | { committed: true; brain_version_id: BrainVersionId }
  | { committed: false; reason: string };

/**
 * Barrier then single commit: `commit_version` is called only when exactly
 * five distinct builder runs all completed. Otherwise nothing is written and
 * the prior Brain version stands. Code, not a model, makes this call.
 */
export async function commitBrainVersion(
  args: { token: RunToken; builders: readonly BuilderRunSummary[]; inputsHash: string },
  deps: { gateway: ToolGatewayPort }
): Promise<ContractResult<CommitDecision>> {
  if (args.token.claims.agent !== "buyer_brain") {
    return fail(err("E_TOKEN_INVALID", "commit needs a Buyer Brain run token", "no version was committed", "brain.commit"));
  }
  const hash = Sha256Schema.safeParse(args.inputsHash);
  if (!hash.success) {
    return fail(err("E_VALIDATION", "inputs hash is not a sha256 digest", "no version was committed", "brain.commit"));
  }
  const ids = args.builders.map((b) => b.run_id);
  if (args.builders.length !== BRAIN_BUILDER_COUNT || new Set(ids).size !== BRAIN_BUILDER_COUNT) {
    return ok({ committed: false, reason: `expected ${BRAIN_BUILDER_COUNT} distinct builder runs; prior version stands` });
  }
  const unfinished = args.builders.filter((b) => b.status !== "completed" || b.stop_reason !== "completed");
  if (unfinished.length > 0) {
    return ok({ committed: false, reason: "a builder run did not complete; prior version stands" });
  }
  const runIds = ids.map((id) => RunIdSchema.safeParse(id));
  if (runIds.some((r) => !r.success)) {
    return fail(err("E_VALIDATION", "builder run id is not a run id", "no version was committed", "brain.commit"));
  }
  const committed = await deps.gateway.call(args.token, "commit_version", {
    builder_run_ids: ids,
    inputs_hash: hash.data
  });
  if (!committed.ok) return committed;
  return ok({ committed: true, brain_version_id: committed.value.brain_version_id });
}
