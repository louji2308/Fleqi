import { AGENT_DB_ROLE, AGENT_TOOL_GRANTS } from "@fleqi/domain";
import { AgentDefinitionSchema, type AgentDefinition } from "../../definition.js";

/**
 * Conversion Orchestrator, CMP-09 (ARCH 6.1, agent-build-plan 10.3). Dual-LLM:
 * it never sees raw untrusted text, so `untrustedAllowed` is false.
 */
export const ORCHESTRATOR_AGENT: AgentDefinition = AgentDefinitionSchema.parse({
  agent: "conversion_orchestrator",
  promptIds: ["orchestrator.shortlist", "orchestrator.decide", "orchestrator.lesson"],
  alias: { kind: "fixed", alias: "strong" },
  auxiliaryAliases: [],
  effort: { "orchestrator.shortlist": "high", "orchestrator.decide": "high", "orchestrator.lesson": "high" },
  grants: {
    reads: [...AGENT_TOOL_GRANTS.conversion_orchestrator.reads],
    writes: [...AGENT_TOOL_GRANTS.conversion_orchestrator.writes]
  },
  dbRole: AGENT_DB_ROLE.conversion_orchestrator,
  runTokenBudget: { tokens: 60_000, unit: "run" },
  triggers: ["daily", "weekly", "labelled_result", "failed_run"],
  mode: "both",
  contextSpec: {
    sections: [
      { name: "offer_menu", layer: "workspace", required: true, cutOrder: null, source: "get_offer_menu" },
      {
        name: "shortlisted_findings_with_measurability",
        layer: "item",
        required: true,
        cutOrder: null,
        source: "get_ranked_findings"
      },
      { name: "older_lessons", layer: "segment", required: false, cutOrder: 1, source: "get_library" },
      { name: "lower_ranked_findings", layer: "item", required: false, cutOrder: 2, source: "get_ranked_findings" }
    ],
    neverCut: ["offer_menu", "shortlisted_findings_with_measurability"],
    cutFirst: ["older_lessons", "lower_ranked_findings"],
    splitBy: "shortlist round, then decision round",
    elseAction: "no mission; founder flagged",
    untrustedAllowed: false
  }
});