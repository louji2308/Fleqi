import type { AgentName } from "@fleqi/domain";
import type { AgentDefinition, PromptDefinition } from "../definition.js";
import { ANALYST_AGENT } from "./analyst/definition.js";
import { ANALYST_PROMPTS } from "./analyst/prompts.js";
import { BRAIN_AGENT } from "./brain/definition.js";
import { BRAIN_PROMPTS } from "./brain/prompts.js";
import { CRITIC_AGENT } from "./critic/definition.js";
import { FOLLOWUP_AGENT } from "./followup/definition.js";
import { FOLLOWUP_PROMPTS } from "./followup/prompts.js";
import { MESSENGER_AGENT } from "./messenger/definition.js";
import { MESSENGER_PROMPTS } from "./messenger/prompts.js";
import { ORCHESTRATOR_AGENT } from "./orchestrator/definition.js";
import { ORCHESTRATOR_PROMPTS } from "./orchestrator/prompts.js";

export { ANALYST_AGENT, BRAIN_AGENT, CRITIC_AGENT, FOLLOWUP_AGENT, MESSENGER_AGENT, ORCHESTRATOR_AGENT };

export const AGENT_DEFINITIONS: Readonly<Record<AgentName, AgentDefinition>> = {
  buyer_brain: BRAIN_AGENT,
  conversion_analyst: ANALYST_AGENT,
  conversion_orchestrator: ORCHESTRATOR_AGENT,
  lead_followup: FOLLOWUP_AGENT,
  conversion_messenger: MESSENGER_AGENT,
  critic: CRITIC_AGENT
};

export function agentDefinition(agent: AgentName): AgentDefinition {
  return AGENT_DEFINITIONS[agent];
}

/** The ten writer prompt definitions. `critic.review` is not here: its text is authored elsewhere. */
export const WRITER_PROMPT_DEFINITIONS: readonly PromptDefinition[] = [
  ...BRAIN_PROMPTS,
  ...ANALYST_PROMPTS,
  ...ORCHESTRATOR_PROMPTS,
  ...FOLLOWUP_PROMPTS,
  ...MESSENGER_PROMPTS
];