import { PLACEHOLDER_PROMPT_TEXT, PromptDefinitionSchema, type PromptDefinition } from "../definition.js";

/** Version of every placeholder; A3/A4 publish the first real text as a higher version. */
export const PLACEHOLDER_VERSION = "0.1.0" as const;

export type PlaceholderInput = Pick<PromptDefinition, "id" | "owner" | "alias" | "effort" | "maxTokens" | "toolLoop">;

/** A draft prompt with no real text. The runtime refuses `draft` in live mode (`assertRunnable`). */
export function placeholderPrompt(input: PlaceholderInput): PromptDefinition {
  return PromptDefinitionSchema.parse({
    ...input,
    version: PLACEHOLDER_VERSION,
    systemBlocks: [{ id: "instructions", layer: "global", text: PLACEHOLDER_PROMPT_TEXT, cache: true }],
    outputSchemaRef: input.id,
    status: "draft"
  });
}