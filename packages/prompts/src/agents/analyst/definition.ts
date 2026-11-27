import { AGENT_DB_ROLE, AGENT_TOOL_GRANTS } from "@fleqi/domain";
import { AgentDefinitionSchema, type AgentDefinition } from "../../definition.js";

/** Conversion Analyst, CMP-08 (ARCH 6.1, agent-build-plan 10.2). */
export const ANALYST_AGENT: AgentDefinition = AgentDefinitionSchema.parse({
  agent: "conversion_analyst",
  promptIds: ["analyst.explain", "analyst.merge"],
  alias: { kind: "fixed", alias: "mid" },
  auxiliaryAliases: [],
  effort: { "analyst.explain": "medium", "analyst.merge": "medium" },
  grants: {
    reads: [...AGENT_TOOL_GRANTS.conversion_analyst.reads],
    writes: [...AGENT_TOOL_GRANTS.conversion_analyst.writes]
  },
  dbRole: AGENT_DB_ROLE.conversion_analyst,
  runTokenBudget: { tokens: 20_000, unit: "diagnostic" },
  triggers: ["daily_after_refresh", "mission_needs_numbers"],
  mode: "both",
  contextSpec: {
    sections: [
      { name: "metric_contract", layer: "segment", required: true, cutOrder: null, source: "assembler" },
      { name: "query_id_and_result_totals", layer: "item", required: true, cutOrder: null, source: "run_saved_query" },
      { name: "detail_rows", layer: "item", required: false, cutOrder: 1, source: "run_saved_query" }
    ],
    neverCut: ["metric_contract", "query_id_and_result_totals"],
    cutFirst: ["detail_rows"],
    splitBy: "segment, then a merge run",
    elseAction: "data issue, not a finding",
    untrustedAllowed: true
  }
});