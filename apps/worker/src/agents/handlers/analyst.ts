import { z } from "zod";
import {
  DiagnosticIdSchema,
  FindingIdSchema,
  IsoDateTimeSchema,
  Sha256Schema,
  type ContractResult,
  type ToolOutput,
  type ValidationIssue
} from "@fleqi/domain";
import type { AnalystExplainOutput, AnalystMergeOutput, SlotLike } from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { fail, ok } from "../runtime/errors.js";
import { failed, missing, validateWriter, withIssues } from "./common.js";
import type { AgentHandler, AssembleContext, Assembled, ShortCircuit } from "./types.js";

/**
 * Conversion Analyst (agent-build-plan 10.2). Numbers are slots bound to cells
 * of the run's saved query; a slot that names a row or column outside the
 * result set is rejected (gate: 0 numbers outside the result set). Stale data
 * or a match rate under 80% raises a data issue and never a finding (INV-17).
 */

export const MATCH_RATE_FLOOR = 0.8;

/** The analyst.explain answer for a result that cannot show a stall (same text as the prompt's NO_STALL_SHOWN). */
export const NO_STALL_SHOWN = "No stall shown";

/** Digit-free detail for the data issue: tokens and digits come out of the model's explanation. */
function noStallDetail(explanation: string): string {
  const text = explanation
    .replace(/\{\{n:[a-z_]+\}\}/g, " ")
    .replace(/\d/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1000);
  return text.length > 0 ? text : "The result does not show where accounts stall.";
}
const TOP_ROWS_DEFAULT = 10;

export const AnalystExplainInputsSchema = z
  .object({
    diagnostic_id: DiagnosticIdSchema,
    query_id: Sha256Schema,
    /** Identity match rate computed by code for this diagnostic. */
    match_rate: z.number().min(0).max(1).optional(),
    /** Data older than this is stale. */
    stale_before: IsoDateTimeSchema.optional(),
    top_rows: z.number().int().min(1).max(50).optional()
  })
  .strict();
type ExplainInputs = z.infer<typeof AnalystExplainInputsSchema>;

export const AnalystMergeInputsSchema = z
  .object({
    diagnostic_id: DiagnosticIdSchema,
    query_id: Sha256Schema,
    finding_ids: z.array(FindingIdSchema).min(2).max(10),
    top_rows: z.number().int().min(1).max(50).optional()
  })
  .strict();
type MergeInputs = z.infer<typeof AnalystMergeInputsSchema>;

interface State {
  result: ToolOutput<"run_saved_query">;
}

async function assembleAnalyst(
  ctx: AssembleContext<{ diagnostic_id: string; query_id: string; top_rows?: number | undefined }>,
  task: string
): Promise<ContractResult<Assembled<State>>> {
  const contract = await ctx.source("metric_contract", { diagnostic_id: ctx.inputs.diagnostic_id });
  if (!contract.ok) return contract;
  const run = await ctx.read("run_saved_query", { query_id: ctx.inputs.query_id });
  if (!run.ok) return run;
  if (run.value === null) return fail(missing("run_saved_query", "analyst"));
  const result = run.value;
  ctx.restrict("query_ids", [result.query_id]);
  const top = ctx.inputs.top_rows ?? TOP_ROWS_DEFAULT;
  const indexed = result.rows.map((row, index) => ({ row: index, cells: row }));
  const totals = {
    query_id: result.query_id,
    manifest_hash: result.manifest_hash,
    metric_contract_version: result.metric_contract_version,
    source_as_of: result.source_as_of,
    columns: result.columns,
    total_rows: result.total_rows,
    result_hash: result.result_hash,
    simulated: result.simulated,
    top_rows: indexed.slice(0, top)
  };
  const detail = indexed.slice(top);
  return ok({
    sections: [
      section("metric_contract", "segment", contract.value.text, contract.value.untrusted),
      // Cell text (step and plan names) comes from the company's own systems: wrapped as untrusted data.
      section("query_id_and_result_totals", "item", totals, { source: "run_saved_query", id: "query_id_and_result_totals" }),
      ...(detail.length === 0
        ? []
        : [section("detail_rows", "item", detail, { source: "run_saved_query", id: "detail_rows" })])
    ],
    item: [{ text: JSON.stringify({ task, diagnostic_id: ctx.inputs.diagnostic_id }) }],
    state: { result }
  });
}

/** Every slot must name the run's query and a row and column of its result set. */
function cellIssues(slots: readonly SlotLike[], base: string, result: ToolOutput<"run_saved_query">): ValidationIssue[] {
  const columns = new Set(result.columns.map((c) => c.name));
  const issues: ValidationIssue[] = [];
  slots.forEach((slot, index) => {
    const source = slot.source as SlotLike["source"] & { row?: number; column?: string };
    if (source.kind !== "query_cell") return;
    const path = `${base}.${index}.source`;
    if (source.query_id !== result.query_id) issues.push({ path: `${path}.query_id`, message: "slot names another query run" });
    if (source.row === undefined || source.row >= result.rows.length) {
      issues.push({ path: `${path}.row`, message: "row is outside the result set" });
    }
    if (source.column === undefined || !columns.has(source.column)) {
      issues.push({ path: `${path}.column`, message: "column is not in the result set" });
    }
  });
  return issues;
}

function dataIssue(inputs: ExplainInputs, state: State): ShortCircuit<ExplainInputs, State> | null {
  const lowMatch = inputs.match_rate !== undefined && inputs.match_rate < MATCH_RATE_FLOOR;
  const stale = inputs.stale_before !== undefined && Date.parse(state.result.source_as_of) < Date.parse(inputs.stale_before);
  if (!lowMatch && !stale) return null;
  const kind = lowMatch ? ("match_rate_low" as const) : ("stale" as const);
  return {
    reason: `data issue ${kind}; no finding is written`,
    async write(ctx) {
      const raised = await ctx.write("raise_data_issue", {
        kind,
        detail: lowMatch ? "Identity match rate is below the floor for findings." : "Source data is older than the freshness limit.",
        query_id: state.result.query_id
      });
      if (!raised.ok) return failed(raised.error);
      return {
        kind: "done",
        status: "handoff",
        stop_reason: "stale_data",
        note: "data issue raised instead of a finding",
        ids: { data_issue_id: raised.value.data_issue_id }
      };
    }
  };
}

export const analystExplainHandler: AgentHandler<ExplainInputs, State, AnalystExplainOutput> = {
  promptId: "analyst.explain",
  agent: "conversion_analyst",
  inputs: AnalystExplainInputsSchema,
  assemble: (ctx) => assembleAnalyst(ctx, "explain the stalled step of one diagnostic"),
  beforeModel: (inputs, state) => ok(dataIssue(inputs, state)),
  validate(raw, ctx) {
    const value = validateWriter("analyst.explain", raw, ctx);
    if (!value.ok) return value;
    const issues = [
      ...(value.value.diagnostic_id === ctx.inputs.diagnostic_id
        ? []
        : [{ path: "diagnostic_id", message: "diagnostic id differs from the run's diagnostic" }]),
      ...cellIssues(value.value.slots, "slots", ctx.state.result),
      ...cellIssues(value.value.evidence_card.slots, "evidence_card.slots", ctx.state.result)
    ];
    return withIssues(value, issues, "validate:analyst.explain");
  },
  async write(output, ctx) {
    if (output.evidence_card.stalled_step === NO_STALL_SHOWN) {
      const detail = noStallDetail(output.explanation);
      const raised = await ctx.write("raise_data_issue", { kind: "other", detail, query_id: ctx.state.result.query_id });
      if (!raised.ok) return failed(raised.error);
      return { kind: "done", ids: { data_issue_id: raised.value.data_issue_id } };
    }
    const finding = await ctx.write("write_finding", {
      diagnostic_id: ctx.inputs.diagnostic_id,
      query_id: ctx.state.result.query_id,
      explanation: output.explanation,
      slots: output.slots,
      simulated: ctx.simulated || ctx.state.result.simulated
    });
    if (!finding.ok) return failed(finding.error);
    const card = await ctx.write("write_evidence_card", {
      finding_id: finding.value.finding_id,
      query_id: ctx.state.result.query_id,
      stalled_step: output.evidence_card.stalled_step,
      slots: output.evidence_card.slots
    });
    if (!card.ok) return failed(card.error);
    return { kind: "done", ids: { finding_id: finding.value.finding_id, evidence_card_id: card.value.evidence_card_id } };
  }
};

export const analystMergeHandler: AgentHandler<MergeInputs, State, AnalystMergeOutput> = {
  promptId: "analyst.merge",
  agent: "conversion_analyst",
  inputs: AnalystMergeInputsSchema,
  async assemble(ctx) {
    const base = await assembleAnalyst(ctx, "merge overlapping findings of one diagnostic");
    if (!base.ok) return base;
    const findings = await ctx.source("findings_to_merge", { finding_ids: ctx.inputs.finding_ids.join(",") });
    if (!findings.ok) return findings;
    ctx.restrict("finding_ids", ctx.inputs.finding_ids);
    return ok({
      ...base.value,
      sections: [...base.value.sections, section("findings_to_merge", "item", findings.value.text, findings.value.untrusted)]
    });
  },
  validate(raw, ctx) {
    const value = validateWriter("analyst.merge", raw, ctx);
    if (!value.ok) return value;
    return withIssues(value, cellIssues(value.value.slots, "slots", ctx.state.result), "validate:analyst.merge");
  },
  async write(output, ctx) {
    const finding = await ctx.write("write_finding", {
      diagnostic_id: ctx.inputs.diagnostic_id,
      query_id: ctx.state.result.query_id,
      explanation: output.explanation,
      slots: output.slots,
      simulated: ctx.simulated || ctx.state.result.simulated
    });
    if (!finding.ok) return failed(finding.error);
    return { kind: "done", ids: { finding_id: finding.value.finding_id, merged_finding_ids: [...output.merged_finding_ids] } };
  }
};
