import { AGENT_DB_ROLE, AGENT_TOOL_GRANTS } from "@fleqi/domain";
import { AgentDefinitionSchema, type AgentDefinition } from "../../definition.js";

/** Buyer Brain, CMP-07 (ARCH 6.1, agent-build-plan 10.1). The committer is code, not a prompt. */
export const BRAIN_AGENT: AgentDefinition = AgentDefinitionSchema.parse({
  agent: "buyer_brain",
  promptIds: ["brain.section_builder"],
  alias: { kind: "fixed", alias: "mid" },
  auxiliaryAliases: ["embed"],
  effort: { "brain.section_builder": "medium" },
  grants: { reads: [...AGENT_TOOL_GRANTS.buyer_brain.reads], writes: [...AGENT_TOOL_GRANTS.buyer_brain.writes] },
  dbRole: AGENT_DB_ROLE.buyer_brain,
  runTokenBudget: { tokens: 40_000, unit: "section_builder" },
  triggers: ["nightly", "onboarding", "new_sources", "fact_edited"],
  mode: "both",
  contextSpec: {
    sections: [
      { name: "section_current_version", layer: "segment", required: true, cutOrder: null, source: "assembler" },
      { name: "passage_under_review", layer: "item", required: true, cutOrder: null, source: "search_sources" },
      { name: "lowest_ranked_passages", layer: "item", required: false, cutOrder: 1, source: "search_sources" }
    ],
    neverCut: ["section_current_version", "passage_under_review"],
    cutFirst: ["lowest_ranked_passages"],
    splitBy: "source batches; long pages by heading",
    elseAction: "founder told the source is too large; no fact proposed",
    untrustedAllowed: true
  }
});