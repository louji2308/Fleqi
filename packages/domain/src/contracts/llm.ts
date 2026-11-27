import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import { EvidenceModeSchema } from "./evidence.js";
import { IsoDateTimeSchema, LlmCallIdSchema, RunIdSchema, WorkspaceIdSchema } from "./ids.js";
import { AgentNameSchema } from "./run.js";

/**
 * Model aliases, effort, prompt references and the `results.llm_call` record
 * (contract v0.2.0).
 *
 * Follows ARCH A6.7 (aliases are the only way code names a model; the registry
 * maps alias to model ID, effort and route), ARCH A8.7 (`results.llm_call`
 * NOT NULL run_id, alias, model_id, prompt_version, effort; usage non-negative,
 * INV-27) and agent-build-plan A7 and A9. Model IDs are configuration (CF-02):
 * they appear here only as data, never as a type.
 */
export const ModelAliasSchema = z.enum(["strong", "mid", "small", "critic", "critic-strong", "embed"]);
export type ModelAlias = z.infer<typeof ModelAliasSchema>;

export const EffortSchema = z.enum(["low", "medium", "high", "xhigh", "max"]);
export type Effort = z.infer<typeof EffortSchema>;

/** `<agent>.<prompt>@<semver>`, for example `brain.section_builder@1.0.0`. */
export const PromptRefSchema = z
  .string()
  .regex(/^[a-z_]+\.[a-z_]+@\d+\.\d+\.\d+$/, "expected <agent>.<prompt>@<semver>");
export type PromptRef = z.infer<typeof PromptRefSchema>;

const tokenCount = () => z.number().int().nonnegative();

export const LlmUsageSchema = z
  .object({
    input_tokens: tokenCount(),
    output_tokens: tokenCount(),
    cache_read_input_tokens: tokenCount(),
    cache_creation_input_tokens: tokenCount(),
    thinking_tokens: tokenCount().optional()
  })
  .strict();
export type LlmUsage = z.infer<typeof LlmUsageSchema>;

/** The usage fields a provider response must report, as keys of `LlmUsageSchema`. */
export const LlmUsageKeySchema = LlmUsageSchema.keyof();
export type LlmUsageKey = z.infer<typeof LlmUsageKeySchema>;

export const LlmModeSchema = z.enum(["realtime", "batch"]);
export type LlmMode = z.infer<typeof LlmModeSchema>;

/** One model call, written by `code_workflow` (never by an agent). */
export const LlmCallSchema = z
  .object({
    contract_version: ContractVersionSchema,
    llm_call_id: LlmCallIdSchema,
    run_id: RunIdSchema,
    workspace_id: WorkspaceIdSchema,
    agent: AgentNameSchema,
    prompt_ref: PromptRefSchema,
    alias: ModelAliasSchema,
    model_id: z.string().min(1).max(120),
    effort: EffortSchema,
    mode: LlmModeSchema,
    stop_reason: z.string().min(1).max(60),
    usage: LlmUsageSchema,
    request_id: z.string(),
    evidence_mode: EvidenceModeSchema,
    started_at: IsoDateTimeSchema,
    ended_at: IsoDateTimeSchema,
    cost_usd_estimate: z.number().nonnegative().optional()
  })
  .strict();
export type LlmCall = z.infer<typeof LlmCallSchema>;

/**
 * Input to the alias preflight (agent-build-plan A16): one tiny, capped call
 * per alias to prove which model each alias serves and that usage fields are
 * reported, inside an approved spend ceiling. Carries no credential.
 */
export const AliasPreflightCheckSchema = z
  .object({
    alias: ModelAliasSchema,
    expected_model_id: z.string().min(1).max(120),
    effort: EffortSchema,
    max_tokens: z.number().int().min(1).max(256)
  })
  .strict();
export type AliasPreflightCheck = z.infer<typeof AliasPreflightCheckSchema>;

export const AliasPreflightInputSchema = z
  .object({
    contract_version: ContractVersionSchema,
    spend_ceiling_usd: z.number().positive(),
    synthetic_prompt: z.string(),
    checks: z.array(AliasPreflightCheckSchema).min(1),
    expected_usage_fields: z.array(LlmUsageKeySchema).min(1)
  })
  .strict();
export type AliasPreflightInput = z.infer<typeof AliasPreflightInputSchema>;

/** Redacted proof of one preflight check. `redacted` is always true: no key, header or prompt text. */
export const AliasPreflightReceiptSchema = z
  .object({
    contract_version: ContractVersionSchema,
    alias: ModelAliasSchema,
    served_model_id: z.string().min(1).max(120),
    usage: LlmUsageSchema,
    request_id: z.string(),
    cost_usd_estimate: z.number().nonnegative(),
    redacted: z.literal(true),
    issued_at: IsoDateTimeSchema
  })
  .strict();
export type AliasPreflightReceipt = z.infer<typeof AliasPreflightReceiptSchema>;
