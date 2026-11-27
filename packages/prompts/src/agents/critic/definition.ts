import { AGENT_DB_ROLE, AGENT_TOOL_GRANTS } from "@fleqi/domain";
import { AgentDefinitionSchema, type AgentDefinition } from "../../definition.js";

/**
 * Critic and Ethics Gateway, CMP-12 (ARCH 6.1, agent-build-plan 10.6). Only
 * the agent tuple lives here. The `critic.review` prompt text is authored by
 * a separate actor and is not part of this package's prompt registry.
 */
export const CRITIC_AGENT: AgentDefinition = AgentDefinitionSchema.parse({
  agent: "critic",
  promptIds: ["critic.review"],
  alias: { kind: "rule", rule: "critic_route", candidates: ["critic", "critic-strong"] },
  auxiliaryAliases: [],
  effort: { "critic.review": "medium" },
  grants: { reads: [...AGENT_TOOL_GRANTS.critic.reads], writes: [...AGENT_TOOL_GRANTS.critic.writes] },
  dbRole: AGENT_DB_ROLE.critic,
  runTokenBudget: { tokens: 16_000, unit: "review" },
  triggers: ["every_template", "every_draft", "every_revision"],
  mode: "both",
  contextSpec: {
    sections: [
      { name: "rulebook", layer: "global", required: true, cutOrder: null, source: "get_policy" },
      { name: "draft", layer: "item", required: true, cutOrder: null, source: "get_draft" },
      { name: "claim_ledger", layer: "item", required: true, cutOrder: null, source: "get_claim_ledger" },
      { name: "evidence_card", layer: "item", required: true, cutOrder: null, source: "get_evidence_card" },
      { name: "brand_guide_example_emails", layer: "workspace", required: false, cutOrder: 1, source: "get_policy" }
    ],
    neverCut: ["draft", "claim_ledger", "evidence_card", "rulebook"],
    cutFirst: ["brand_guide_example_emails"],
    splitBy: null,
    elseAction: "no verdict; the draft goes to a person",
    untrustedAllowed: true
  }
});