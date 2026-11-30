import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PROMPTS,
  PromptRegistry,
  WRITER_PROMPT_DEFINITIONS,
  WRITER_PROMPT_IDS,
  canonicalJson,
  computeLock,
  contentHash,
  diffLock,
  formatLock,
  lockKey,
  outputJsonSchema,
  type PromptDefinition,
  type PromptLock,
  type WriterPromptId
} from "../src/index.js";

const lockPath = join(dirname(fileURLToPath(import.meta.url)), "..", "prompts.lock.json");
const first = WRITER_PROMPT_DEFINITIONS[0] as PromptDefinition;
const withText = (def: PromptDefinition, text: string, version = def.version): PromptDefinition => ({
  ...def,
  version,
  systemBlocks: [{ ...(def.systemBlocks[0] as PromptDefinition["systemBlocks"][number]), text }]
});

describe("canonicalJson", () => {
  it("sorts keys at every depth and drops undefined members", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: undefined } })).toBe('{"a":{"d":[3,{"x":2,"y":1}]},"b":1}');
  });

  it("gives the same text for any key order", () => {
    expect(canonicalJson({ a: 1, b: { c: 2, d: 3 } })).toBe(canonicalJson({ b: { d: 3, c: 2 }, a: 1 }));
  });
});

describe("contentHash", () => {
  it("is a sha256 hex digest that is stable for equal content", () => {
    const hash = contentHash(first);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash(structuredClone(first))).toBe(hash);
  });

  it("changes when the text, alias, effort, token cap or tool loop changes", () => {
    const hash = contentHash(first);
    expect(contentHash(withText(first, "different"))).not.toBe(hash);
    expect(contentHash({ ...first, alias: "small" })).not.toBe(hash);
    expect(contentHash({ ...first, effort: "high" })).not.toBe(hash);
    expect(contentHash({ ...first, maxTokens: first.maxTokens + 1 })).not.toBe(hash);
    expect(contentHash({ ...first, toolLoop: { allowedReads: ["search_sources"], maxCalls: 1 } })).not.toBe(hash);
  });
});

describe("contentHash covers the output schema", () => {
  it("changes when the exported output schema changes, with the definition untouched", () => {
    const schema = outputJsonSchema(first.outputSchemaRef as WriterPromptId);
    const hash = contentHash(first);
    expect(contentHash(first, schema)).toBe(hash);
    expect(contentHash(first, { ...schema, additionalProperties: true })).not.toBe(hash);
    expect(contentHash(first, { ...schema, required: [] })).not.toBe(hash);
  });

  it("differs between prompts that share identical text but have different output schemas", () => {
    const a = withText(WRITER_PROMPT_DEFINITIONS.find((d) => d.id === "analyst.explain") as PromptDefinition, "same");
    const b = { ...a, outputSchemaRef: "analyst.merge" as const };
    expect(contentHash(a)).not.toBe(contentHash(b));
  });
});

describe("registry", () => {
  it("registers the ten writer prompts and no critic prompt", () => {
    expect([...new Set(PROMPTS.list().map((def) => def.id))].sort()).toEqual([...WRITER_PROMPT_IDS].sort());
    expect(PROMPTS.get("critic.review")).toBeUndefined();
  });

  it("resolves ids to the highest registered version, or an exact one", () => {
    const registry = new PromptRegistry([first, withText(first, "next", "2.0.0")]);
    expect(registry.require(first.id).version).toBe("2.0.0");
    expect(registry.require(first.id, first.version).version).toBe(first.version);
    expect(registry.get(first.id, "9.9.9")).toBeUndefined();
    expect(() => registry.require("analyst.merge")).toThrow(/not registered/);
  });

  it("resolves the current version by default and a superseded pinned version exactly", () => {
    for (const id of ["brain.section_builder", "analyst.explain", "analyst.merge"] as const) {
      expect(PROMPTS.require(id).version, id).toBe("1.1.0");
      expect(PROMPTS.require(id).status, id).toBe("active");
      expect(PROMPTS.require(id, "0.1.0").status, id).toBe("draft");
      // v1.0.0 is the version of the first live eval: still registered and runnable when pinned.
      expect(PROMPTS.require(id, "1.0.0").status, id).toBe("active");
      expect(PROMPTS.require(id, "1.0.0").systemBlocks).not.toEqual(PROMPTS.require(id).systemBlocks);
    }
  });

  it("builds a prompt ref that the domain schema accepts", () => {
    expect(PROMPTS.ref(first)).toBe("brain.section_builder@1.1.0");
  });

  it("rejects a duplicate id@version", () => {
    expect(() => new PromptRegistry([first, first])).toThrow(/duplicate prompt/);
  });

  it("rejects an alias the agent's rule does not allow", () => {
    expect(() => new PromptRegistry([{ ...first, alias: "strong" }])).toThrow(/alias strong is not allowed/);
  });

  it("rejects an effort that differs from the agent's pin", () => {
    expect(() => new PromptRegistry([{ ...first, effort: "high" }])).toThrow(/effort high differs/);
  });

  it("rejects a prompt that is not a writer prompt of this package", () => {
    expect(() => new PromptRegistry([{ ...first, id: "critic.review", owner: "critic", outputSchemaRef: first.id }])).toThrow(
      /not a writer prompt/
    );
  });

  it("rejects an output schema outside the output registry", () => {
    expect(() => new PromptRegistry([{ ...first, outputSchemaRef: "followup.recheck" }])).toThrow(/not in the output registry/);
  });

  it("rejects a tool loop over a tool the agent is not granted", () => {
    expect(() => new PromptRegistry([{ ...first, toolLoop: { allowedReads: ["get_lead"], maxCalls: 2 } }])).toThrow(
      /not granted/
    );
  });
});

describe("prompts.lock.json", () => {
  const committed = JSON.parse(readFileSync(lockPath, "utf8")) as PromptLock;

  it("holds every registered id@version with its current content hash", () => {
    const current = computeLock();
    const problems = diffLock(committed, current);
    const hint = [
      "prompts.lock.json does not match the registered prompts.",
      "If a prompt's content changed, bump its version first, then replace the lock with:",
      formatLock(current)
    ].join("\n");
    expect(problems, hint).toEqual([]);
  });

  it("is formatted as sorted id@version keys", () => {
    expect(readFileSync(lockPath, "utf8").replace(/\r\n/g, "\n")).toBe(formatLock(committed));
    expect(Object.keys(committed)).toEqual(Object.keys(committed).sort());
    // Ten current prompts, the ten superseded A2 placeholders, the three superseded A3 v1.0.0 prompts the two Messenger v1.0.0 texts replaced by v1.0.1 (history only), and the four A4.4 v1.1.0 prompts (Orchestrator x3, followup.reply).
    expect(Object.keys(committed)).toHaveLength(30);
  });

  it("keys the lock by id@version", () => {
    expect(Object.keys(computeLock()).sort()).toEqual(PROMPTS.list().map(lockKey).sort());
  });
});

describe("lock rule: a content change needs a version bump", () => {
  const registry = new PromptRegistry(WRITER_PROMPT_DEFINITIONS);
  const lock = registry.computeLock();

  it("passes when nothing changed", () => {
    expect(diffLock(lock, computeLock(registry))).toEqual([]);
  });

  it("fails when content changes at the same version", () => {
    const edited = new PromptRegistry(WRITER_PROMPT_DEFINITIONS.map((def) => (def.id === first.id ? withText(def, "edited") : def)));
    const problems = diffLock(lock, edited.computeLock());
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ key: lockKey(first), problem: "changed_without_version_bump" });
  });

  it("asks for a lock update after a bump, and then accepts the old entry as history", () => {
    const bumped = new PromptRegistry(
      WRITER_PROMPT_DEFINITIONS.map((def) => (def.id === first.id ? withText(def, "edited", "9.0.0") : def))
    );
    const afterBump = diffLock(lock, bumped.computeLock());
    expect(afterBump.map((problem) => problem.problem)).toEqual(["not_in_lock"]);
    const updated = { ...lock, ...bumped.computeLock() };
    expect(diffLock(updated, bumped.computeLock())).toEqual([]);
  });

  it("flags an entry with no registered prompt and no newer version", () => {
    const problems = diffLock({ ...lock, "analyst.merge@9.0.0": "abc" }, lock);
    expect(problems).toEqual([{ key: "analyst.merge@9.0.0", problem: "stale_entry", expected: "abc" }]);
  });
});