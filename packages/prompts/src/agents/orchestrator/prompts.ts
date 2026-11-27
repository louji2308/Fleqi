import { AGENT_TOOL_GRANTS } from "@fleqi/domain";
import type { PromptDefinition } from "../../definition.js";
import { placeholderPrompt } from "../placeholder.js";

/** The real-time loop of S-M05: the eight read tools, at most 8 calls (agent-build-plan 8.2). */
const REALTIME_LOOP = { allowedReads: [...AGENT_TOOL_GRANTS.conversion_orchestrator.reads], maxCalls: 8 };

export const ORCHESTRATOR_PROMPTS: readonly PromptDefinition[] = [
  placeholderPrompt({
    id: "orchestrator.shortlist",
    owner: "conversion_orchestrator",
    alias: "strong",
    effort: "high",
    maxTokens: 2048,
    toolLoop: REALTIME_LOOP
  }),
  placeholderPrompt({
    id: "orchestrator.decide",
    owner: "conversion_orchestrator",
    alias: "strong",
    effort: "high",
    maxTokens: 4096,
    toolLoop: REALTIME_LOOP
  }),
  placeholderPrompt({
    id: "orchestrator.lesson",
    owner: "conversion_orchestrator",
    alias: "strong",
    effort: "high",
    maxTokens: 2048,
    toolLoop: null
  })
];