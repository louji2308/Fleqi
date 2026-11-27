import type { ContractError, ContractResult, LlmUsage } from "@fleqi/domain";
import { fail, ok } from "../errors.js";
import {
  LlmRequestSchema,
  type BatchHandle,
  type BatchItem,
  type BatchResultItem,
  type BatchStatus,
  type ContentBlock,
  type LlmRequest,
  type LlmResponse,
  type LlmResponseKind,
  type LLMPort,
  type TokenCount
} from "../port.js";

/**
 * FakeLlm — scripted LLMPort for tests only (`@fleqi/llm/testing`).
 *
 * Every response is labelled `origin: "fake"`, `evidenceMode: "simulated"`,
 * a `fake:` model ID and zero cost, so a fake result can never pass for a live
 * call or close a live gate (agent-build-plan §8.6, ND-09).
 */
export interface FakeReply {
  text?: string;
  /** Returned as `parsedJson` (and as the text) when the request carries an output schema. */
  json?: unknown;
  content?: ContentBlock[];
  kind?: LlmResponseKind;
  stopReason?: string;
  usage?: Partial<LlmUsage>;
}

export type FakeStep =
  | FakeReply
  | { error: ContractError }
  | { refusal: true }
  | ((req: LlmRequest) => FakeReply | { error: ContractError } | { refusal: true });

export interface FakeLlmOptions {
  /** Token counter used by `countTokens`; defaults to characters / 4. */
  countTokens?: (req: LlmRequest) => number;
}

function roughTokens(req: LlmRequest): number {
  const text = JSON.stringify({ s: req.system, m: req.messages, t: req.tools, o: req.outputJsonSchema });
  return Math.ceil(text.length / 4);
}

export class FakeLlm implements LLMPort {
  readonly calls: LlmRequest[] = [];
  private readonly steps: FakeStep[];
  private readonly counter: (req: LlmRequest) => number;
  private sequence = 0;
  private readonly batches = new Map<string, BatchItem[]>();

  constructor(steps: FakeStep[] = [], options: FakeLlmOptions = {}) {
    this.steps = [...steps];
    this.counter = options.countTokens ?? roughTokens;
  }

  push(...steps: FakeStep[]): this {
    this.steps.push(...steps);
    return this;
  }

  get remaining(): number {
    return this.steps.length;
  }

  async complete(input: LlmRequest): Promise<ContractResult<LlmResponse>> {
    const parsed = LlmRequestSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: "E_VALIDATION",
        what_failed: "LLM request does not match the LLMPort request contract",
        retryable: false,
        what_was_protected: "FakeLlm made no call",
        action: "none",
        reference_id: "fake:request",
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
      });
    }
    const req = parsed.data;
    this.calls.push(req);
    const next = this.steps.shift();
    if (next === undefined) {
      return fail({
        code: "E_VALIDATION",
        what_failed: "FakeLlm script exhausted",
        retryable: false,
        what_was_protected: "FakeLlm made no call",
        action: "none",
        reference_id: req.runId
      });
    }
    const step = typeof next === "function" ? next(req) : next;
    this.sequence += 1;
    const requestId = `fake-${this.sequence}`;
    if ("error" in step) return fail(step.error);
    if ("refusal" in step) {
      return fail({
        code: "E_REFUSAL",
        what_failed: `model refused (fake) for ${req.promptRef}`,
        retryable: false,
        what_was_protected: "failed closed: the output was discarded and no fallback model was tried",
        action: "none",
        reference_id: requestId
      });
    }
    const kind = step.kind ?? "complete";
    const text = step.text ?? (step.json !== undefined ? JSON.stringify(step.json) : "");
    const content = step.content ?? (text.length > 0 ? [{ type: "text" as const, text }] : []);
    const usage: LlmUsage = {
      input_tokens: step.usage?.input_tokens ?? this.counter(req),
      output_tokens: step.usage?.output_tokens ?? Math.ceil(text.length / 4),
      cache_read_input_tokens: step.usage?.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: step.usage?.cache_creation_input_tokens ?? 0,
      ...(step.usage?.thinking_tokens !== undefined ? { thinking_tokens: step.usage.thinking_tokens } : {})
    };
    const response: LlmResponse = {
      kind,
      content,
      stopReason: step.stopReason ?? (kind === "cut_off" ? "max_tokens" : kind === "tool_use" ? "tool_use" : "end_turn"),
      usage,
      alias: req.alias,
      effort: req.effort,
      modelId: `fake:${req.alias}`,
      requestId,
      costUsdEstimate: 0,
      evidenceMode: "simulated",
      origin: "fake"
    };
    if (req.outputJsonSchema !== undefined && kind === "complete") {
      if (step.json !== undefined) response.parsedJson = step.json;
      else {
        try {
          response.parsedJson = JSON.parse(text) as unknown;
        } catch {
          response.jsonParseError = "response text is not valid JSON";
        }
      }
    }
    return ok(response);
  }

  async countTokens(req: LlmRequest): Promise<ContractResult<TokenCount>> {
    return ok({ inputTokens: this.counter(req), modelId: `fake:${req.alias}` });
  }

  readonly batch = {
    submit: async (items: BatchItem[]): Promise<ContractResult<BatchHandle>> => {
      const batchId = `fake-batch-${this.batches.size + 1}`;
      this.batches.set(batchId, items);
      return ok({ batchId, requestCount: items.length });
    },
    poll: async (batchId: string): Promise<ContractResult<BatchStatus>> => {
      const items = this.batches.get(batchId);
      if (items === undefined) return this.unknownBatch(batchId);
      return ok({
        batchId,
        status: "ended",
        counts: { processing: 0, succeeded: items.length, errored: 0, canceled: 0, expired: 0 }
      });
    },
    fetch: async (batchId: string): Promise<ContractResult<BatchResultItem[]>> => {
      const items = this.batches.get(batchId);
      if (items === undefined) return this.unknownBatch(batchId);
      const out: BatchResultItem[] = [];
      for (const item of items) out.push({ customId: item.customId, result: await this.complete(item.request) });
      return ok(out);
    },
    delete: async (batchId: string): Promise<ContractResult<{ batchId: string; deleted: true }>> => {
      this.batches.delete(batchId);
      return ok({ batchId, deleted: true as const });
    }
  };

  private unknownBatch<T>(batchId: string): ContractResult<T> {
    return fail({
      code: "E_STATE_CONFLICT",
      what_failed: "unknown fake batch",
      retryable: false,
      what_was_protected: "FakeLlm made no call",
      action: "none",
      reference_id: batchId
    });
  }
}
