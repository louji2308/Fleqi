import { AGENT_DB_ROLE, AGENT_TOOL_GRANTS } from "@fleqi/domain";
import { AgentDefinitionSchema, type AgentDefinition } from "../../definition.js";

/**
 * Conversion Messenger, CMP-11 (ARCH 6.1, agent-build-plan 10.5). Free line
 * and claim ledger use CF-16: `mid` for tier A or an offer, price or trust-fact
 * slot, otherwise `small`; templates are `mid`. Brief, pack and answer are
 * declared and deferred (DL-105).
 */
export const MESSENGER_AGENT: AgentDefinition = AgentDefinitionSchema.parse({
  agent: "conversion_messenger",
  promptIds: [
    "messenger.template",
    "messenger.free_line",
    "messenger.brief",
    "messenger.pack",
    "messenger.answer"
  ],
  alias: { kind: "rule", rule: "cf16", candidates: ["mid", "small"] },
  auxiliaryAliases: [],
  effort: {
    "messenger.template": "medium",
    "messenger.free_line": "low",
    "messenger.brief": "medium",
    "messenger.pack": "medium",
    "messenger.answer": "medium"
  },
  grants: {
    reads: [...AGENT_TOOL_GRANTS.conversion_messenger.reads],
    writes: [...AGENT_TOOL_GRANTS.conversion_messenger.writes]
  },
  dbRole: AGENT_DB_ROLE.conversion_messenger,
  runTokenBudget: { tokens: 12_000, unit: "draft" },
  triggers: ["draft_step_due", "brief_requested", "answer_requested"],
  mode: "both",
  contextSpec: {
    sections: [
      { name: "template", layer: "item", required: true, cutOrder: null, source: "get_template" },
      { name: "evidence_card", layer: "item", required: true, cutOrder: null, source: "get_evidence_card" },
      { name: "cited_facts", layer: "segment", required: true, cutOrder: null, source: "get_facts" },
      { name: "uncited_facts_and_proof", layer: "segment", required: false, cutOrder: 1, source: "get_facts" },
      {
        name: "slot_catalogue",
        layer: "item",
        required: false,
        cutOrder: 2,
        source: "assembler",
        schemaRef: "SlotCatalogueContextSchema"
      },
      {
        name: "revision_request",
        layer: "item",
        required: false,
        cutOrder: 3,
        source: "assembler",
        schemaRef: "RevisionRequestContextSchema"
      }
    ],
    neverCut: ["template", "evidence_card", "cited_facts"],
    cutFirst: ["uncited_facts_and_proof", "slot_catalogue", "revision_request"],
    splitBy: null,
    elseAction: "no draft; the account skips the step",
    untrustedAllowed: true
  }
});