import { describe, expect, it } from "vitest";
import { costUsd, worstCaseCostUsd } from "../src/pricing.js";
import { createRegistry } from "../src/registry.js";

const registry = createRegistry();
const strong = registry.resolve("strong").price;
const mid = registry.resolve("mid").price;
const small = registry.resolve("small").price;
const zero = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0 };

describe("pricing (TT §5.1, pricing page 2026-11-27)", () => {
  it("prices base input and output per million tokens", () => {
    expect(costUsd(strong, { ...zero, inputTokens: 1_000_000, outputTokens: 1_000_000 }, "realtime")).toBe(24);
    expect(costUsd(mid, { ...zero, inputTokens: 1_000_000, outputTokens: 1_000_000 }, "realtime")).toBe(12);
    expect(costUsd(small, { ...zero, inputTokens: 100_000, outputTokens: 100_000 }, "realtime")).toBe(0.06);
  });

  it("applies cache write 1.25x / 2x and per-model cache read multipliers", () => {
    expect(costUsd(mid, { ...zero, cacheWrite5mTokens: 1_000_000 }, "realtime")).toBe(2.5);
    expect(costUsd(mid, { ...zero, cacheWrite1hTokens: 1_000_000 }, "realtime")).toBe(4);
    expect(costUsd(strong, { ...zero, cacheReadTokens: 1_000_000 }, "realtime")).toBe(0.2);
    expect(costUsd(mid, { ...zero, cacheReadTokens: 1_000_000 }, "realtime")).toBe(0.1);
    expect(costUsd(small, { ...zero, cacheReadTokens: 100_000 }, "realtime")).toBe(0.001);
  });

  it("halves every token type in batch mode", () => {
    expect(costUsd(strong, { ...zero, inputTokens: 1_000_000, outputTokens: 1_000_000 }, "batch")).toBe(12);
    expect(costUsd(small, { ...zero, inputTokens: 100_000, outputTokens: 100_000 }, "batch")).toBe(0.03);
  });

  it("moves a Haiku request over 100k prompt tokens (cache reads included) to the long-prompt prices", () => {
    const tokens = { ...zero, inputTokens: 60_000, cacheReadTokens: 50_000, outputTokens: 1_000 };
    const expected = (60_000 * 0.5 + 50_000 * 0.5 * 0.1 + 1_000 * 2.5) / 1_000_000;
    expect(costUsd(small, tokens, "realtime")).toBeCloseTo(expected, 10);
    const under = { ...zero, inputTokens: 60_000, cacheReadTokens: 40_000, outputTokens: 1_000 };
    expect(costUsd(small, under, "realtime")).toBeCloseTo((60_000 * 0.1 + 40_000 * 0.01 + 1_000 * 0.5) / 1_000_000, 10);
  });

  it("worst case prices all input as a cache write when any block is cached, plus max output", () => {
    expect(worstCaseCostUsd(mid, { inputTokens: 1_000, maxTokens: 1_000, cacheTtl: null }, "realtime")).toBeCloseTo(0.012, 10);
    expect(worstCaseCostUsd(mid, { inputTokens: 1_000, maxTokens: 1_000, cacheTtl: "5m" }, "realtime")).toBeCloseTo(0.0125, 10);
    expect(worstCaseCostUsd(mid, { inputTokens: 1_000, maxTokens: 1_000, cacheTtl: "1h" }, "batch")).toBeCloseTo(0.007, 10);
  });
});
