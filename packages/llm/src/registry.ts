import { z } from "zod";
import { EffortSchema, type ContractResult, type Effort } from "@fleqi/domain";
import { fail, ok } from "./errors.js";

/**
 * Alias registry (agent-build-plan §9, ARCH §6.7, CF-02).
 *
 * This file is the only place in `src` that names a model ID: everything else
 * resolves an alias through `createRegistry`. Prices live with the model entry
 * so the pricing module never has to name a model either.
 */

/** Aliases served by an LLM. `embed` is a Track B embedding route, not served here. */
export const LlmAliasSchema = z.enum(["strong", "mid", "small", "critic", "critic-strong"]);
export type LlmAlias = z.infer<typeof LlmAliasSchema>;

export const CriticAliasSchema = z.enum(["critic", "critic-strong"]);
export type CriticAlias = z.infer<typeof CriticAliasSchema>;

/** USD per million tokens. Cache and batch modifiers are applied in pricing.ts. */
export const ModelPriceSchema = z
  .object({
    inputPerMTok: z.number().nonnegative(),
    outputPerMTok: z.number().nonnegative(),
    /** Cache hit multiplier of the base input price (0.05 on Opus/Sonnet 5.5, 0.1 elsewhere). */
    cacheReadMultiplier: z.number().nonnegative(),
    /** Higher prices once the whole prompt (input + cache reads + cache writes) exceeds the threshold. */
    longPrompt: z
      .object({
        thresholdTokens: z.number().int().positive(),
        inputPerMTok: z.number().nonnegative(),
        outputPerMTok: z.number().nonnegative()
      })
      .strict()
      .optional()
  })
  .strict();
export type ModelPrice = z.infer<typeof ModelPriceSchema>;

export const ModelEntrySchema = z
  .object({
    /** Haiku 1 < Sonnet 2 < Opus 3 (agent-build-plan §9). */
    rank: z.number().int().min(1),
    price: ModelPriceSchema,
    /** Fail closed above this prompt size (TT §5.1 rule 2: Haiku under 100k). */
    maxPromptTokens: z.number().int().positive().optional()
  })
  .strict();
export type ModelEntry = z.infer<typeof ModelEntrySchema>;

export const AliasConfigSchema = z
  .object({
    modelId: z.string().min(1).max(120),
    defaultEffort: EffortSchema
  })
  .strict();

export const RegistryConfigSchema = z
  .object({
    models: z.record(z.string().min(1).max(120), ModelEntrySchema),
    aliases: z
      .object({
        strong: AliasConfigSchema,
        mid: AliasConfigSchema,
        small: AliasConfigSchema,
        critic: AliasConfigSchema,
        "critic-strong": AliasConfigSchema
      })
      .strict()
  })
  .strict()
  .superRefine((config, ctx) => {
    for (const [alias, entry] of Object.entries(config.aliases)) {
      if (config.models[entry.modelId] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["aliases", alias, "modelId"],
          message: "alias points at a model with no catalogue entry (rank and price)"
        });
      }
    }
  });
export type RegistryConfig = z.infer<typeof RegistryConfigSchema>;

/**
 * Defaults as published on 2026-11-27 (agent-build-plan §9; prices TT §5.1 and
 * https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-11-27).
 * Served IDs are confirmed by the TD-1-13 preflight, not by this table.
 */
export const DEFAULT_REGISTRY_CONFIG: RegistryConfig = {
  models: {
    "claude-opus-5-5": {
      rank: 3,
      price: { inputPerMTok: 4, outputPerMTok: 20, cacheReadMultiplier: 0.05 }
    },
    "claude-sonnet-5-5": {
      rank: 2,
      price: { inputPerMTok: 2, outputPerMTok: 10, cacheReadMultiplier: 0.05 }
    },
    "claude-haiku-5-5": {
      rank: 1,
      price: {
        inputPerMTok: 0.1,
        outputPerMTok: 0.5,
        cacheReadMultiplier: 0.1,
        longPrompt: { thresholdTokens: 100_000, inputPerMTok: 0.5, outputPerMTok: 2.5 }
      },
      maxPromptTokens: 100_000
    }
  },
  aliases: {
    strong: { modelId: "claude-opus-5-5", defaultEffort: "high" },
    mid: { modelId: "claude-sonnet-5-5", defaultEffort: "medium" },
    small: { modelId: "claude-haiku-5-5", defaultEffort: "low" },
    critic: { modelId: "claude-sonnet-5-5", defaultEffort: "medium" },
    "critic-strong": { modelId: "claude-opus-5-5", defaultEffort: "medium" }
  }
};

export interface ResolvedAlias {
  alias: LlmAlias;
  modelId: string;
  rank: number;
  defaultEffort: Effort;
  price: ModelPrice;
  maxPromptTokens?: number;
}

export interface Registry {
  resolve(alias: LlmAlias): ResolvedAlias;
  /** Look up a served model ID (for pricing a response); undefined when not catalogued. */
  model(modelId: string): ModelEntry | undefined;
  /**
   * Resolve the Critic for a draft written by `writerAlias` (INV-15, FM-21).
   * Refuses unless the Critic's model rank is strictly above the writer's.
   */
  resolveCritic(writerAlias: LlmAlias, kind: CriticAlias): ContractResult<ResolvedAlias>;
}

export function createRegistry(config: RegistryConfig = DEFAULT_REGISTRY_CONFIG): Registry {
  const parsed = RegistryConfigSchema.parse(config);

  const resolve = (alias: LlmAlias): ResolvedAlias => {
    const entry = parsed.aliases[alias];
    const model = parsed.models[entry.modelId];
    if (model === undefined) {
      throw new Error(`registry: alias ${alias} has no model entry`);
    }
    return {
      alias,
      modelId: entry.modelId,
      rank: model.rank,
      defaultEffort: entry.defaultEffort,
      price: model.price,
      ...(model.maxPromptTokens !== undefined ? { maxPromptTokens: model.maxPromptTokens } : {})
    };
  };

  return {
    resolve,
    model: (modelId) => parsed.models[modelId],
    resolveCritic(writerAlias, kind) {
      const writer = resolve(writerAlias);
      const critic = resolve(kind);
      if (critic.rank <= writer.rank || critic.modelId === writer.modelId) {
        return fail({
          code: "E_CRITIC_UNAVAILABLE",
          what_failed: `critic alias ${kind} is not stronger than writer alias ${writerAlias}`,
          retryable: false,
          what_was_protected: "the draft waits; nothing passes review without a stronger independent model",
          action: "none",
          reference_id: `registry:${writerAlias}->${kind}`
        });
      }
      return ok(critic);
    }
  };
}
