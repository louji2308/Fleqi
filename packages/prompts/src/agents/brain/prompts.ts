import type { PromptDefinition } from "../../definition.js";
import { placeholderPrompt } from "../placeholder.js";

export const BRAIN_PROMPTS: readonly PromptDefinition[] = [
  placeholderPrompt({
    id: "brain.section_builder",
    owner: "buyer_brain",
    alias: "mid",
    effort: "medium",
    maxTokens: 8192,
    toolLoop: null
  })
];