import type { LlmMode, LlmUsage } from "@fleqi/domain";
import type { ModelPrice } from "./registry.js";

/**
 * Cost estimation (TT §5.1 and §19; https://platform.claude.com/docs/en/about-claude/pricing).
 *
 * - Cache writes: 1.25x base input (5-minute TTL), 2x (1-hour TTL).
 * - Cache reads: per-model multiplier (0.05x on Opus/Sonnet 5.5, 0.1x otherwise).
 * - Batch: 50% off every token type; stacks with caching.
 * - Long prompts (Haiku 5.5 over 100k): the whole request moves to the higher
 *   input/output prices; cache reads and writes count toward the threshold.
 * Output tokens already include thinking tokens (billed as output).
 */
export const CACHE_WRITE_5M_MULTIPLIER = 1.25;
export const CACHE_WRITE_1H_MULTIPLIER = 2;
export const BATCH_MULTIPLIER = 0.5;

export type CacheTtl = "5m" | "1h";

export interface BilledTokens {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
}

const PER_TOKEN = 1 / 1_000_000;

function round(usd: number): number {
  return Math.round(usd * 1e8) / 1e8;
}

function ratesFor(price: ModelPrice, promptTokens: number): { input: number; output: number } {
  if (price.longPrompt !== undefined && promptTokens > price.longPrompt.thresholdTokens) {
    return { input: price.longPrompt.inputPerMTok, output: price.longPrompt.outputPerMTok };
  }
  return { input: price.inputPerMTok, output: price.outputPerMTok };
}

export function costUsd(price: ModelPrice, tokens: BilledTokens, mode: LlmMode): number {
  const promptTokens =
    tokens.inputTokens + tokens.cacheReadTokens + tokens.cacheWrite5mTokens + tokens.cacheWrite1hTokens;
  const rates = ratesFor(price, promptTokens);
  const usd =
    tokens.inputTokens * rates.input +
    tokens.cacheWrite5mTokens * rates.input * CACHE_WRITE_5M_MULTIPLIER +
    tokens.cacheWrite1hTokens * rates.input * CACHE_WRITE_1H_MULTIPLIER +
    tokens.cacheReadTokens * rates.input * price.cacheReadMultiplier +
    tokens.outputTokens * rates.output;
  return round(usd * PER_TOKEN * (mode === "batch" ? BATCH_MULTIPLIER : 1));
}

/** Domain usage only carries the cache-write total; attribute it to the request's TTL. */
export function billedFromUsage(usage: LlmUsage, ttl: CacheTtl): BilledTokens {
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens,
    cacheWrite5mTokens: ttl === "5m" ? usage.cache_creation_input_tokens : 0,
    cacheWrite1hTokens: ttl === "1h" ? usage.cache_creation_input_tokens : 0
  };
}

/**
 * Upper bound before a call: every input token priced as a cache write when any
 * block is cached (the dearest input rate), plus `maxTokens` of output.
 */
export function worstCaseCostUsd(
  price: ModelPrice,
  args: { inputTokens: number; maxTokens: number; cacheTtl: CacheTtl | null },
  mode: LlmMode
): number {
  const writeAll = args.cacheTtl !== null;
  return costUsd(
    price,
    {
      inputTokens: writeAll ? 0 : args.inputTokens,
      outputTokens: args.maxTokens,
      cacheReadTokens: 0,
      cacheWrite5mTokens: writeAll && args.cacheTtl === "5m" ? args.inputTokens : 0,
      cacheWrite1hTokens: writeAll && args.cacheTtl === "1h" ? args.inputTokens : 0
    },
    mode
  );
}
