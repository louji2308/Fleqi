import { z } from "zod";
import { FindingIdSchema, extractNumberSlots } from "@fleqi/domain";
import {
  dotPath,
  slotIdRefs,
  type IdRef,
  type OutputRules,
  type RuleIssue,
  type SlotLike,
  type TextField
} from "../../rules.js";
import { toolField } from "../../reuse.js";

/**
 * analyst.explain and analyst.merge outputs (agent-build-plan 10.2).
 * Numbers appear only as `{{n:slot}}` tokens bound to a cell of the referenced
 * query run or to a fact field; code renders them.
 */

export const AnalystExplainOutputSchema = z
  .object({
    diagnostic_id: toolField("write_finding", "diagnostic_id"),
    explanation: toolField("write_finding", "explanation"),
    slots: toolField("write_finding", "slots"),
    evidence_card: z
      .object({
        stalled_step: toolField("write_evidence_card", "stalled_step"),
        slots: toolField("write_evidence_card", "slots")
      })
      .strict()
  })
  .strict();
export type AnalystExplainOutput = z.infer<typeof AnalystExplainOutputSchema>;

export const AnalystMergeOutputSchema = z
  .object({
    merged_finding_ids: z.array(FindingIdSchema).min(2).max(10),
    explanation: toolField("write_finding", "explanation"),
    slots: toolField("write_finding", "slots")
  })
  .strict();
export type AnalystMergeOutput = z.infer<typeof AnalystMergeOutputSchema>;

function unboundTokens(text: string, bound: readonly SlotLike[], field: string): RuleIssue[] {
  const ids = new Set(bound.map((slot) => slot.slot_id));
  return extractNumberSlots(text)
    .filter((id) => !ids.has(id))
    .map((id) => ({ path: field, message: `slot ${id} has no binding in the slot list` }));
}

function singleQuery(lists: Array<{ base: string; slots: readonly SlotLike[] }>): RuleIssue[] {
  const queries = new Map<string, string>();
  for (const { base, slots } of lists) {
    slots.forEach((slot, index) => {
      if (slot.source.kind === "query_cell" && !queries.has(slot.source.query_id)) {
        queries.set(slot.source.query_id, dotPath(base, index, "source", "query_id"));
      }
    });
  }
  if (queries.size <= 1) return [];
  const second = [...queries.values()][1] as string;
  return [{ path: second, message: "slots must reference cells of one query run" }];
}

export const analystExplainRules: OutputRules<AnalystExplainOutput> = {
  textFields(output): TextField[] {
    return [
      { path: "explanation", text: output.explanation },
      { path: dotPath("evidence_card", "stalled_step"), text: output.evidence_card.stalled_step }
    ];
  },
  idRefs(output): IdRef[] {
    return [...slotIdRefs(output.slots, "slots"), ...slotIdRefs(output.evidence_card.slots, "evidence_card.slots")];
  },
  extra(output): RuleIssue[] {
    return [
      ...unboundTokens(output.explanation, output.slots, "explanation"),
      ...unboundTokens(output.evidence_card.stalled_step, output.evidence_card.slots, "evidence_card.stalled_step"),
      ...singleQuery([
        { base: "slots", slots: output.slots },
        { base: "evidence_card.slots", slots: output.evidence_card.slots }
      ])
    ];
  }
};

export const analystMergeRules: OutputRules<AnalystMergeOutput> = {
  textFields(output): TextField[] {
    return [{ path: "explanation", text: output.explanation }];
  },
  idRefs(output): IdRef[] {
    return [
      ...output.merged_finding_ids.map(
        (id, index): IdRef => ({ kind: "finding_ids", path: dotPath("merged_finding_ids", index), id })
      ),
      ...slotIdRefs(output.slots, "slots")
    ];
  },
  extra(output): RuleIssue[] {
    const issues = [
      ...unboundTokens(output.explanation, output.slots, "explanation"),
      ...singleQuery([{ base: "slots", slots: output.slots }])
    ];
    if (new Set(output.merged_finding_ids).size !== output.merged_finding_ids.length) {
      issues.push({ path: "merged_finding_ids", message: "merged finding ids must be distinct" });
    }
    return issues;
  }
};
