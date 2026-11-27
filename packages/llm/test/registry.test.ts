import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_REGISTRY_CONFIG, createRegistry, type RegistryConfig } from "../src/registry.js";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

async function listTs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listTs(full)));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("registry defaults (agent-build-plan §9)", () => {
  const registry = createRegistry();

  it.each([
    ["strong", "claude-opus-5-5", 3, "high"],
    ["mid", "claude-sonnet-5-5", 2, "medium"],
    ["small", "claude-haiku-5-5", 1, "low"],
    ["critic", "claude-sonnet-5-5", 2, "medium"],
    ["critic-strong", "claude-opus-5-5", 3, "medium"]
  ] as const)("%s → %s rank %i effort %s", (alias, modelId, rank, effort) => {
    const resolved = registry.resolve(alias);
    expect(resolved).toMatchObject({ alias, modelId, rank, defaultEffort: effort });
  });

  it("caps Haiku prompts at 100k tokens (TT §5.1 rule 2)", () => {
    expect(registry.resolve("small").maxPromptTokens).toBe(100_000);
  });
});

describe("resolveCritic (INV-15, FM-21)", () => {
  const registry = createRegistry();

  it("allows critic for a small writer and critic-strong for a mid writer", () => {
    const forSmall = registry.resolveCritic("small", "critic");
    const forMid = registry.resolveCritic("mid", "critic-strong");
    expect(forSmall.ok && forSmall.value.rank).toBe(2);
    expect(forMid.ok && forMid.value.rank).toBe(3);
  });

  it.each([
    ["mid", "critic"],
    ["strong", "critic-strong"],
    ["strong", "critic"],
    ["critic-strong", "critic-strong"]
  ] as const)("refuses writer %s reviewed by %s", (writer, critic) => {
    const result = registry.resolveCritic(writer, critic);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_CRITIC_UNAVAILABLE");
      expect(result.error.retryable).toBe(false);
    }
  });

  it("refuses when config points the critic at the writer's model", () => {
    const config: RegistryConfig = structuredClone(DEFAULT_REGISTRY_CONFIG);
    config.aliases.critic.modelId = config.aliases.small.modelId;
    const result = createRegistry(config).resolveCritic("small", "critic");
    expect(result.ok).toBe(false);
  });

  it("rejects a config whose alias has no catalogued model", () => {
    const config: RegistryConfig = structuredClone(DEFAULT_REGISTRY_CONFIG);
    config.aliases.mid.modelId = "not-catalogued";
    expect(() => createRegistry(config)).toThrow();
  });
});

describe("model IDs live only in registry.ts (CF-02)", () => {
  it("no other src file contains a model ID string", async () => {
    const offenders: string[] = [];
    for (const file of await listTs(SRC)) {
      if (relative(SRC, file) === "registry.ts") continue;
      const text = await readFile(file, "utf8");
      if (/claude-[a-z]+-\d/i.test(text) || /\b(opus|sonnet|haiku)\b/i.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""))) {
        offenders.push(relative(SRC, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
