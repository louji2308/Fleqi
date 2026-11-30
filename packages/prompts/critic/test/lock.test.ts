import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeCriticLock, criticContentHash, formatCriticLock } from "../src/lock.js";
import { CRITIC_REVIEW_PROMPT_V1_4_0 } from "../src/review-prompt.js";

const lockPath = join(dirname(fileURLToPath(import.meta.url)), "..", "prompts.lock.json");

describe("packages/prompts/critic/prompts.lock.json", () => {
  const committed = readFileSync(lockPath, "utf8").replace(/\r\n/g, "\n");

  it("matches the registered critic.review version; superseded versions stay as history", () => {
    const current = computeCriticLock();
    const lock = JSON.parse(committed) as Record<string, string>;
    for (const [key, hash] of Object.entries(current)) {
      expect(lock[key], `expected lock entry ${key}: ${hash}`).toBe(hash);
    }
    expect(Object.keys(lock).filter((key) => !(key in current))).toEqual(["critic.review@1.0.0", "critic.review@1.1.0", "critic.review@1.2.0", "critic.review@1.3.0", "critic.review@1.3.1"]);
    expect(Object.keys(current)).toEqual(["critic.review@1.4.0"]);
  });

  it("is in canonical file form", () => {
    expect(committed).toBe(formatCriticLock(JSON.parse(committed) as Record<string, string>));
  });

  it("changes the hash on any content change, so an unbumped edit fails the lock check", () => {
    const base = criticContentHash(CRITIC_REVIEW_PROMPT_V1_4_0);
    const edited = {
      ...CRITIC_REVIEW_PROMPT_V1_4_0,
      systemBlocks: CRITIC_REVIEW_PROMPT_V1_4_0.systemBlocks.map((b) => (b.id === "role" ? { ...b, text: `${b.text} ` } : b))
    };
    expect(criticContentHash(edited)).not.toBe(base);
    expect(criticContentHash({ ...CRITIC_REVIEW_PROMPT_V1_4_0, maxTokens: 4000 })).not.toBe(base);
    expect(criticContentHash(structuredClone(CRITIC_REVIEW_PROMPT_V1_4_0))).toBe(base);
  });
});
