import { AGENT_DB_ROLE, AGENT_TOOL_GRANTS } from "@fleqi/domain";
import { AgentDefinitionSchema, type AgentDefinition } from "../../definition.js";

/**
 * Lead Follow-up, CMP-10 (ARCH 6.1, agent-build-plan 10.4). `small` by default;
 * reply sorting moves to `mid` when macro-F1 is below 0.85 (CF-10).
 * `followup.recheck` is declared and deferred (DL-105).
 */
export const FOLLOWUP_AGENT: AgentDefinition = AgentDefinitionSchema.parse({
  agent: "lead_followup",
  promptIds: ["followup.plan", "followup.recheck", "followup.reply"],
  alias: { kind: "rule", rule: "cf10", candidates: ["small", "mid"] },
  auxiliaryAliases: [],
  effort: { "followup.plan": "low", "followup.recheck": "low", "followup.reply": "low" },
  grants: {
    reads: [...AGENT_TOOL_GRANTS.lead_followup.reads],
    writes: [...AGENT_TOOL_GRANTS.lead_followup.writes]
  },
  dbRole: AGENT_DB_ROLE.lead_followup,
  runTokenBudget: { tokens: 8_000, unit: "lead" },
  triggers: ["hourly_tick", "reply", "hand_raise"],
  mode: "both",
  contextSpec: {
    sections: [
      { name: "lead_row", layer: "item", required: true, cutOrder: null, source: "get_lead" },
      { name: "latest_reply", layer: "item", required: true, cutOrder: null, source: "read_reply" },
      { name: "older_events", layer: "item", required: false, cutOrder: 1, source: "get_lead" },
      { name: "older_replies", layer: "item", required: false, cutOrder: 2, source: "read_reply" },
      {
        name: "confirmed_card",
        layer: "segment",
        required: false,
        cutOrder: 3,
        source: "assembler",
        schemaRef: "ConfirmedCardContextSchema"
      }
    ],
    neverCut: ["lead_row", "latest_reply"],
    cutFirst: ["older_events", "older_replies", "confirmed_card"],
    splitBy: null,
    elseAction: "lead handed to its owner",
    untrustedAllowed: true
  }
});