import type { AgentName } from "@fleqi/domain";
import type { AgentDefinition, PromptDefinition } from "../definition.js";
import { ANALYST_AGENT } from "./analyst/definition.js";
import { ANALYST_PROMPT_HISTORY, ANALYST_PROMPTS } from "./analyst/prompts.js";
import { BRAIN_AGENT } from "./brain/definition.js";
import { BRAIN_PROMPT_HISTORY, BRAIN_PROMPTS } from "./brain/prompts.js";
import { CRITIC_AGENT } from "./critic/definition.js";
import { FOLLOWUP_AGENT } from "./followup/definition.js";
import { FOLLOWUP_PROMPT_HISTORY, FOLLOWUP_PROMPTS } from "./followup/prompts.js";
import { MESSENGER_AGENT } from "./messenger/definition.js";
import { MESSENGER_PROMPT_HISTORY, MESSENGER_PROMPTS } from "./messenger/prompts.js";
import { ORCHESTRATOR_AGENT } from "./orchestrator/definition.js";
import { ORCHESTRATOR_PROMPT_HISTORY, ORCHESTRATOR_PROMPTS } from "./orchestrator/prompts.js";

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

/** The current version of each of the ten writer prompts. `critic.review` is not here: its text is authored elsewhere. */
export const WRITER_PROMPT_DEFINITIONS: readonly PromptDefinition[] = [
  ...BRAIN_PROMPTS,
  ...ANALYST_PROMPTS,
  ...ORCHESTRATOR_PROMPTS,
  ...FOLLOWUP_PROMPTS,
  ...MESSENGER_PROMPTS
];

/** Superseded writer prompt versions, still registered so pinned `id@version` refs resolve (INV-33). */
export const SUPERSEDED_PROMPT_DEFINITIONS: readonly PromptDefinition[] = [
  ...BRAIN_PROMPT_HISTORY,
  ...ANALYST_PROMPT_HISTORY,
  ...ORCHESTRATOR_PROMPT_HISTORY,
  ...FOLLOWUP_PROMPT_HISTORY,
  ...MESSENGER_PROMPT_HISTORY
];

/** Every registered writer prompt version: current and superseded. */
export const REGISTERED_PROMPT_DEFINITIONS: readonly PromptDefinition[] = [
  ...WRITER_PROMPT_DEFINITIONS,
  ...SUPERSEDED_PROMPT_DEFINITIONS
];