import { PROMPTS, type PromptDefinition, type PromptId, type PromptRegistry } from "@fleqi/prompts";
import type { PromptRef } from "@fleqi/domain";
import type { PromptResolver } from "./runAgent.js";

/**
 * Resolve `id@version` to a prompt definition: the writer registry of
 * `@fleqi/prompts`, plus definitions authored elsewhere (the Critic's, from
 * its own package). Runs with a mission pass the refs pinned in `mission.pin`
 * (INV-33), so a registry change never moves a running mission.
 */
export function promptResolver(extra: readonly PromptDefinition[] = [], registry: PromptRegistry = PROMPTS): PromptResolver {
  return (ref: PromptRef) => {
    const at = ref.lastIndexOf("@");
    const id = ref.slice(0, at);
    const version = ref.slice(at + 1);
    return extra.find((def) => def.id === id && def.version === version) ?? registry.get(id as PromptId, version);
  };
}
