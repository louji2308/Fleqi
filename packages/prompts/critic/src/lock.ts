import { createHash } from "node:crypto";
import { CONTRACT_VERSION, collectSchemaKeys } from "@fleqi/domain";
import { CriticReviewOutputSchema } from "./output.js";
import { CRITIC_PROMPT_DEFINITIONS, type CriticPromptDefinition } from "./review-prompt.js";

/**
 * Lock for `critic.review` (agent-build-plan A8.5): `id@semver` to a content
 * hash, committed as `packages/prompts/critic/prompts.lock.json`. The writer
 * registry of `@fleqi/prompts` refuses non-writer prompts, so the Critic keeps
 * its own lock with the same rule: a content change without a version bump
 * fails the test. The hash covers the definition and the output contract
 * (domain contract version and verdict submission keys).
 */

/** JSON with object keys sorted at every depth, no whitespace, `undefined` members dropped. */
export function criticCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const text = JSON.stringify(value);
    if (text === undefined) throw new Error("criticCanonicalJson: value is not JSON-serialisable");
    return text;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : criticCanonicalJson(item))).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const members = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${criticCanonicalJson(record[key])}`);
  return `{${members.join(",")}}`;
}

export function criticOutputContractDescriptor(): { contract_version: string; schema: string; keys: string[] } {
  return {
    contract_version: CONTRACT_VERSION,
    schema: "VerdictSubmissionSchema",
    keys: [...collectSchemaKeys(CriticReviewOutputSchema)].sort()
  };
}

export function criticContentHash(def: CriticPromptDefinition): string {
  return createHash("sha256")
    .update(criticCanonicalJson({ definition: def, outputContract: criticOutputContractDescriptor() }), "utf8")
    .digest("hex");
}

export type CriticPromptLock = Record<string, string>;

export function computeCriticLock(defs: readonly CriticPromptDefinition[] = CRITIC_PROMPT_DEFINITIONS): CriticPromptLock {
  const lock: CriticPromptLock = {};
  for (const def of [...defs].sort((a, b) => a.version.localeCompare(b.version))) {
    const key = `${def.id}@${def.version}`;
    if (key in lock) throw new Error(`duplicate prompt ${key}`);
    lock[key] = criticContentHash(def);
  }
  return lock;
}

/** File form: sorted keys, two-space indent, trailing newline. */
export function formatCriticLock(lock: CriticPromptLock): string {
  const sorted: CriticPromptLock = {};
  for (const key of Object.keys(lock).sort()) sorted[key] = lock[key] as string;
  return `${JSON.stringify(sorted, null, 2)}\n`;
}
