import { z } from "zod";
import { FindingIdSchema } from "@fleqi/domain";
import { dotPath, type IdRef, type OutputRules, type RuleIssue, type TextField } from "../../rules.js";
import { toolInput } from "../../reuse.js";

/**
 * orchestrator.shortlist, orchestrator.decide and orchestrator.lesson outputs
 * (agent-build-plan 10.3). The model never sees raw untrusted text; it selects
 * IDs from tool results and writes digit-free judgement text.
 */

export const OrchestratorShortlistOutputSchema = z
  .object({
    shortlisted_finding_ids: z.array(FindingIdSchema).min(1).max(5),
    grounds: z.string().min(1).max(800)
  })
  .strict();
export type OrchestratorShortlistOutput = z.infer<typeof OrchestratorShortlistOutputSchema>;

/**
 * The fields of the `create_mission_card` input and nothing else. The holdout
 * share is a setting (code), so a `holdout_share` key is an unrecognised key
 * and is rejected by the strict schema as `E_SCHEMA_VIOLATION`; it is not in
 * the forbidden-key list, which covers recipient, time, tool name and role.
 */
export const OrchestratorDecideOutputSchema = toolInput("create_mission_card");
export type OrchestratorDecideOutput = z.infer<typeof OrchestratorDecideOutputSchema>;

export const OrchestratorLessonOutputSchema = toolInput("write_library_entry");
export type OrchestratorLessonOutput = z.infer<typeof OrchestratorLessonOutputSchema>;

export const orchestratorShortlistRules: OutputRules<OrchestratorShortlistOutput> = {
  textFields(output): TextField[] {
    return [{ path: "grounds", text: output.grounds }];
  },
  idRefs(output): IdRef[] {
    return output.shortlisted_finding_ids.map(
      (id, index): IdRef => ({ kind: "finding_ids", path: dotPath("shortlisted_finding_ids", index), id })
    );
  },
  extra(output): RuleIssue[] {
    return new Set(output.shortlisted_finding_ids).size === output.shortlisted_finding_ids.length
      ? []
      : [{ path: "shortlisted_finding_ids", message: "shortlisted finding ids must be distinct" }];
  }
};

export const orchestratorDecideRules: OutputRules<OrchestratorDecideOutput> = {
  textFields(output): TextField[] {
    const fields: TextField[] = [
      { path: "hypothesis", text: output.hypothesis },
      { path: "grounds.judgement", text: output.grounds.judgement }
    ];
    if (output.skip_reason !== null) fields.push({ path: "skip_reason", text: output.skip_reason });
    return fields;
  },
  idRefs(output): IdRef[] {
    const refs: IdRef[] = [
      { kind: "finding_ids", path: "finding_id", id: output.finding_id },
      { kind: "play_ids", path: "play_id", id: output.play_id },
      { kind: "metric_ids", path: "metric_id", id: output.metric_id },
      { kind: "segment_ids", path: "segment_id", id: output.segment_id },
      { kind: "forecast_band_ids", path: "forecast_band_id", id: output.forecast_band_id }
    ];
    if (output.offer_id !== null) refs.push({ kind: "offer_ids", path: "offer_id", id: output.offer_id });
    output.grounds.receipt_ids.forEach((id, index) => {
      refs.push({ kind: "receipt_ids", path: dotPath("grounds", "receipt_ids", index), id });
    });
    return refs;
  },
  extra(output, context): RuleIssue[] {
    const top = context.topRankedFindingId;
    if (top !== undefined && output.finding_id !== top && output.skip_reason === null) {
      return [{ path: "skip_reason", message: "a skip reason is required when the chosen finding is not top-ranked" }];
    }
    return [];
  }
};

export const orchestratorLessonRules: OutputRules<OrchestratorLessonOutput> = {
  textFields(output): TextField[] {
    return [{ path: "lesson", text: output.lesson }];
  },
  idRefs(output): IdRef[] {
    return [
      { kind: "mission_ids", path: "mission_id", id: output.mission_id },
      { kind: "play_ids", path: "play_id", id: output.play_id },
      { kind: "segment_ids", path: "segment_id", id: output.segment_id }
    ];
  }
};
