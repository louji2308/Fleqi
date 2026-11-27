import { z } from "zod";
import {
  AgentNameSchema,
  EffortSchema,
  LlmModeSchema,
  PromptRefSchema,
  RunIdSchema,
  WorkspaceIdSchema,
  type ContractResult,
  type Effort,
  type EvidenceMode,
  type LlmUsage
} from "@fleqi/domain";
import { LlmAliasSchema, type LlmAlias } from "./registry.js";

/**
 * LLMPort (agent-build-plan §8, §8.6). Code names aliases, never model IDs.
 *
 * Forced `tool_choice` cannot be expressed: the request has no such field and
 * the schema is strict, so an extra key fails validation. Adapters always send
 * `tool_choice: auto` when tools are present (TT §5.1 rule 5).
 */

export const SystemBlockSchema = z
  .object({
    text: z.string().min(1),
    /** Put a cache breakpoint after this block. Order blocks most-shared first (TT §5.1 rule 4). */
    cache: z.boolean()
  })
  .strict();
export type SystemBlock = z.infer<typeof SystemBlockSchema>;

export const TextBlockSchema = z.object({ type: z.literal("text"), text: z.string() }).strict();
export const ToolUseBlockSchema = z
  .object({ type: z.literal("tool_use"), id: z.string().min(1), name: z.string().min(1), input: z.unknown() })
  .strict();
export const ToolResultBlockSchema = z
  .object({
    type: z.literal("tool_result"),
    toolUseId: z.string().min(1),
    content: z.string(),
    isError: z.boolean().optional()
  })
  .strict();
/** Thinking blocks are carried back unchanged in a tool loop. */
export const ThinkingBlockSchema = z
  .object({ type: z.literal("thinking"), thinking: z.string(), signature: z.string() })
  .strict();
export const RedactedThinkingBlockSchema = z
  .object({ type: z.literal("redacted_thinking"), data: z.string() })
  .strict();

export const ContentBlockSchema = z.discriminatedUnion("type", [
  TextBlockSchema,
  ToolUseBlockSchema,
  ToolResultBlockSchema,
  ThinkingBlockSchema,
  RedactedThinkingBlockSchema
]);
export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const LlmMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.union([z.string().min(1), z.array(ContentBlockSchema).min(1)])
  })
  .strict();
export type LlmMessage = z.infer<typeof LlmMessageSchema>;

/** Strict tool (`strict: true` is always sent). */
export const LlmToolSchema = z
  .object({
    name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    description: z.string().min(1),
    inputSchema: z.record(z.unknown())
  })
  .strict();
export type LlmTool = z.infer<typeof LlmToolSchema>;

export const LlmRequestSchema = z
  .object({
    alias: LlmAliasSchema,
    promptRef: PromptRefSchema,
    effort: EffortSchema,
    system: z.array(SystemBlockSchema),
    messages: z.array(LlmMessageSchema).min(1),
    /** JSON schema sent as `output_config.format`. */
    outputJsonSchema: z.record(z.unknown()).optional(),
    tools: z.array(LlmToolSchema).max(20).optional(),
    maxTokens: z.number().int().positive(),
    mode: LlmModeSchema,
    runId: RunIdSchema,
    workspaceId: WorkspaceIdSchema,
    agent: AgentNameSchema,
    /** Sample-data run: outputs must carry the Simulated label downstream. */
    simulated: z.boolean(),
    /** Allowed to run once cumulative spend passes the $80 gate-critical line (agent-build-plan §16.5). */
    gateCritical: z.boolean().optional(),
    /** Result of a prior `countTokens` for this exact request; avoids a second count. */
    countedInputTokens: z.number().int().nonnegative().optional(),
    /** Per-run token budget (agent-build-plan §9). Fails closed when used + this call would exceed it. */
    tokenBudget: z
      .object({ limit: z.number().int().positive(), used: z.number().int().nonnegative() })
      .strict()
      .optional()
  })
  .strict();
export type LlmRequest = z.infer<typeof LlmRequestSchema>;

/** Why the response ended, after `stop_reason` is checked (refusal is an error, never a value). */
export type LlmResponseKind = "complete" | "tool_use" | "cut_off";

export type LlmOrigin = "anthropic" | "replay" | "fake";

export interface LlmResponse {
  kind: LlmResponseKind;
  content: ContentBlock[];
  /** Present when `outputJsonSchema` was sent, the response is complete and the text parsed as JSON. */
  parsedJson?: unknown;
  /** Set when the text of a structured response did not parse; the runtime decides on repair. */
  jsonParseError?: string;
  stopReason: string;
  usage: LlmUsage;
  alias: LlmAlias;
  effort: Effort;
  /** Model ID the provider reports as served. */
  modelId: string;
  requestId: string;
  costUsdEstimate: number;
  evidenceMode: EvidenceMode;
  origin: LlmOrigin;
}

export interface TokenCount {
  inputTokens: number;
  modelId: string;
}

export interface BatchItem {
  /** `^[a-zA-Z0-9_-]{1,64}$`, unique within the batch. */
  customId: string;
  request: LlmRequest;
}

export interface BatchHandle {
  batchId: string;
  requestCount: number;
}

export interface BatchStatus {
  batchId: string;
  status: "in_progress" | "canceling" | "ended";
  counts: { processing: number; succeeded: number; errored: number; canceled: number; expired: number };
}

export interface BatchResultItem {
  customId: string;
  result: ContractResult<LlmResponse>;
}

export interface LlmBatchPort {
  submit(items: BatchItem[]): Promise<ContractResult<BatchHandle>>;
  poll(batchId: string): Promise<ContractResult<BatchStatus>>;
  /** `items` are only needed when this process did not submit the batch (for example after a restart). */
  fetch(batchId: string, items?: BatchItem[]): Promise<ContractResult<BatchResultItem[]>>;
  /** Delete once results are stored (TT §5.1 rule 4: batch data kept up to 29 days). */
  delete(batchId: string): Promise<ContractResult<{ batchId: string; deleted: true }>>;
}

export interface LLMPort {
  complete(req: LlmRequest): Promise<ContractResult<LlmResponse>>;
  countTokens(req: LlmRequest): Promise<ContractResult<TokenCount>>;
  batch: LlmBatchPort;
}
