import type { PromptDefinition } from "../../definition.js";
import { placeholderPrompt } from "../placeholder.js";

export const ANALYST_PROMPTS: readonly PromptDefinition[] = [
  placeholderPrompt({
    id: "analyst.explain",
    owner: "conversion_analyst",
    alias: "mid",
    effort: "medium",
    maxTokens: 2048,
    toolLoop: null
  }),
  placeholderPrompt({
    id: "analyst.merge",
    owner: "conversion_analyst",
    alias: "mid",
    effort: "medium",
    maxTokens: 2048,
    toolLoop: null
  })
];