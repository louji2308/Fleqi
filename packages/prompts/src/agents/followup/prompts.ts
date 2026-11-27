import type { PromptDefinition } from "../../definition.js";
import { placeholderPrompt } from "../placeholder.js";

/** `followup.recheck` is declared and deferred (DL-105): no definition. */
export const FOLLOWUP_PROMPTS: readonly PromptDefinition[] = [
  placeholderPrompt({
    id: "followup.plan",
    owner: "lead_followup",
    alias: "small",
    effort: "low",
    maxTokens: 4096,
    toolLoop: null
  }),
  placeholderPrompt({
    id: "followup.reply",
    owner: "lead_followup",
    alias: "small",
    effort: "low",
    maxTokens: 1024,
    toolLoop: null
  })
];