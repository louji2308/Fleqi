import type { PromptDefinition } from "../../definition.js";
import { placeholderPrompt } from "../placeholder.js";

/** `messenger.brief`, `messenger.pack` and `messenger.answer` are declared and deferred (DL-105): no definition. */
export const MESSENGER_PROMPTS: readonly PromptDefinition[] = [
  placeholderPrompt({
    id: "messenger.template",
    owner: "conversion_messenger",
    alias: "mid",
    effort: "medium",
    maxTokens: 2048,
    toolLoop: null
  }),
  placeholderPrompt({
    id: "messenger.free_line",
    owner: "conversion_messenger",
    alias: "small",
    effort: "low",
    maxTokens: 1024,
    toolLoop: null
  })
];