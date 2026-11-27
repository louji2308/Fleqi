import { createHash } from "node:crypto";
import { PromptRefSchema, type PromptRef } from "@fleqi/domain";
import { AGENT_DEFINITIONS, REGISTERED_PROMPT_DEFINITIONS } from "./agents/index.js";
import {
  PromptDefinitionSchema,
  aliasCandidates,
  type AgentDefinition,
  type PromptDefinition
} from "./definition.js";
import { outputJsonSchema, type JsonSchema } from "./json-schema.js";
import { WRITER_OUTPUT_SPECS } from "./output-registry.js";
import { PROMPT_REGISTRY, type PromptId, type WriterPromptId } from "./prompt-ids.js";

/**
 * Prompt registry (agent-build-plan 8.5): `id@semver` entries, content hashes
 * and the `prompts.lock.json` check. A hash change without a version bump is a
 * test failure; that is the whole of the CI rule.
 */

/** JSON with object keys sorted at every depth, no whitespace, `undefined` members dropped. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const text = JSON.stringify(value);
    if (text === undefined) throw new Error("canonicalJson: value is not JSON-serialisable");
    return text;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const members = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${members.join(",")}}`;
}

/**
 * Hash of the definition and of the JSON schema exported from its output
 * schema, so an output-schema change needs a version bump too. Refinements are
 * not part of the exported schema (see json-schema.ts) and are not covered.
 */
export function contentHash(
  def: PromptDefinition,
  outputSchema: JsonSchema = outputJsonSchema(def.outputSchemaRef as WriterPromptId)
): string {
  return createHash("sha256").update(canonicalJson({ definition: def, outputSchema }), "utf8").digest("hex");
}

export function lockKey(def: Pick<PromptDefinition, "id" | "version">): string {
  return `${def.id}@${def.version}`;
}

function compareSemver(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (left[i] as number) - (right[i] as number);
    if (diff !== 0) return diff;
  }
  return 0;
}

export type PromptLock = Record<string, string>;

export class PromptRegistry {
  private readonly byKey = new Map<string, PromptDefinition>();

  constructor(
    definitions: readonly PromptDefinition[],
    private readonly agents: Readonly<Record<string, AgentDefinition>> = AGENT_DEFINITIONS
  ) {
    for (const raw of definitions) {
      const def = PromptDefinitionSchema.parse(raw);
      const key = lockKey(def);
      if (this.byKey.has(key)) throw new Error(`duplicate prompt ${key}`);
      this.assertConsistent(def);
      this.byKey.set(key, def);
    }
  }

  private assertConsistent(def: PromptDefinition): void {
    const fail = (why: string): never => {
      throw new Error(`prompt ${lockKey(def)}: ${why}`);
    };
    const registration = PROMPT_REGISTRY.find((entry) => entry.id === def.id);
    if (registration === undefined || registration.owner !== "@fleqi/prompts") {
      fail("not a writer prompt of this package");
    }
    if (registration?.agent !== def.owner) fail(`owner ${def.owner} differs from the prompt inventory`);
    const agent = this.agents[def.owner];
    if (agent === undefined) return fail(`no agent definition for ${def.owner}`);
    if (!agent.promptIds.includes(def.id)) fail("not listed in the agent's promptIds");
    if (agent.effort[def.id] !== def.effort) fail(`effort ${def.effort} differs from the agent's pinned ${String(agent.effort[def.id])}`);
    if (!aliasCandidates(agent.alias).includes(def.alias)) fail(`alias ${def.alias} is not allowed by the agent's alias rule`);
    if (!(def.outputSchemaRef in WRITER_OUTPUT_SPECS)) fail(`output schema ${def.outputSchemaRef} is not in the output registry`);
    if (def.toolLoop !== null) {
      if (agent.mode === "batch") fail("a batch-only agent has no tool loop (plan 8.2)");
      for (const tool of def.toolLoop.allowedReads) {
        if (!agent.grants.reads.includes(tool)) fail(`tool loop reads ${tool}, which the agent is not granted`);
      }
    }
  }

  /** Highest version of the id, or the exact version when given. */
  get(id: PromptId, version?: string): PromptDefinition | undefined {
    if (version !== undefined) return this.byKey.get(`${id}@${version}`);
    return this.list()
      .filter((def) => def.id === id)
      .sort((a, b) => compareSemver(b.version, a.version))[0];
  }

  require(id: PromptId, version?: string): PromptDefinition {
    const def = this.get(id, version);
    if (def === undefined) throw new Error(`prompt ${id}${version === undefined ? "" : `@${version}`} is not registered`);
    return def;
  }

  list(): PromptDefinition[] {
    return [...this.byKey.values()];
  }

  ref(def: Pick<PromptDefinition, "id" | "version">): PromptRef {
    return PromptRefSchema.parse(lockKey(def));
  }

  hash(id: PromptId, version?: string): string {
    return contentHash(this.require(id, version));
  }

  computeLock(): PromptLock {
    const lock: PromptLock = {};
    for (const def of [...this.byKey.values()].sort((a, b) => lockKey(a).localeCompare(lockKey(b)))) {
      lock[lockKey(def)] = contentHash(def);
    }
    return lock;
  }
}

/** Every writer prompt version of this package, current and superseded. `critic.review` lives in its own package. */
export const PROMPTS = new PromptRegistry(REGISTERED_PROMPT_DEFINITIONS);

/** The lock the registered prompts produce right now; `prompts.lock.json` must equal it. */
export function computeLock(registry: PromptRegistry = PROMPTS): PromptLock {
  return registry.computeLock();
}

/** File form of a lock: sorted keys, two-space indent, trailing newline. */
export function formatLock(lock: PromptLock): string {
  const sorted: PromptLock = {};
  for (const key of Object.keys(lock).sort()) sorted[key] = lock[key] as string;
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

export interface LockProblem {
  key: string;
  problem: "changed_without_version_bump" | "not_in_lock" | "stale_entry";
  expected?: string;
  actual?: string;
}

/**
 * Compare the committed lock with the computed one. An id@version in the lock
 * but not registered is allowed only as history: the same id is registered at
 * a higher version.
 */
export function diffLock(committed: PromptLock, current: PromptLock): LockProblem[] {
  const problems: LockProblem[] = [];
  for (const [key, hash] of Object.entries(current)) {
    const locked = committed[key];
    if (locked === undefined) problems.push({ key, problem: "not_in_lock", actual: hash });
    else if (locked !== hash) problems.push({ key, problem: "changed_without_version_bump", expected: locked, actual: hash });
  }
  for (const key of Object.keys(committed)) {
    if (key in current) continue;
    const at = key.lastIndexOf("@");
    const id = key.slice(0, at);
    const version = key.slice(at + 1);
    const superseded = Object.keys(current).some((other) => {
      const otherAt = other.lastIndexOf("@");
      return other.slice(0, otherAt) === id && compareSemver(other.slice(otherAt + 1), version) > 0;
    });
    if (!superseded) problems.push({ key, problem: "stale_entry", expected: committed[key] });
  }
  return problems;
}
