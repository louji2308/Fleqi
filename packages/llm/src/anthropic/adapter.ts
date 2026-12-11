import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import Anthropic, { APIError } from "@anthropic-ai/sdk";
import type { ContractError, ContractResult, LlmMode, LlmUsage } from "@fleqi/domain";
import { fail, ok, redact } from "../errors.js";
import {
  LlmRequestSchema,
  type BatchHandle,
  type BatchItem,
  type BatchResultItem,
  type BatchStatus,
  type ContentBlock,
  type LlmRequest,
  type LlmResponse,
  type LLMPort,
  type TokenCount
} from "../port.js";
import { costUsd, worstCaseCostUsd, type BilledTokens, type CacheTtl } from "../pricing.js";
import { createRegistry, type ModelPrice, type Registry, type ResolvedAlias } from "../registry.js";
import { checkRunTokenBudget, type SpendGuard } from "../spend.js";

type MessageCreateParams = Anthropic.Messages.MessageCreateParamsNonStreaming;
type Message = Anthropic.Messages.Message;

export const LLM_KEY_FILE_ENV = "FLEQI_LLM_KEY_FILE";
export const ANTHROPIC_BASE_URL = "https://api.anthropic.com";
export const MAX_RETRIES = 3;
export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_MAX_MS = 30_000;
/** Explicit API cache-breakpoint limit (prompt caching docs: 4 slots per request). */
export const MAX_CACHE_BREAKPOINTS = 4;

export function defaultKeyFilePath(): string {
  return join(homedir(), ".fleqi", "llm-key.txt");
}

export interface AnthropicAdapterOptions {
  /** Every chargeable call is authorised and recorded here. Required: there is no unguarded live adapter. */
  spendGuard: SpendGuard;
  registry?: Registry;
  /** Defaults to `FLEQI_LLM_KEY_FILE`, then `~/.fleqi/llm-key.txt`. Read lazily at the first call. */
  keyFile?: string;
  env?: Record<string, string | undefined>;
  /** Pinned so `ANTHROPIC_BASE_URL` in the environment cannot redirect the key. */
  baseURL?: string;
  /** Injected in tests; defaults to the global fetch. */
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Per-request timeout; passing one also skips the SDK's non-streaming max_tokens guess. */
  timeoutMs?: number;
}

interface CallContext {
  req: LlmRequest;
  resolved: ResolvedAlias;
}

const PROTECTED_NO_CALL = "no model call was made; nothing was written";
const PROTECTED_NO_OUTPUT = "the response was discarded; nothing was written from it";

function cacheTtlFor(mode: LlmMode): CacheTtl {
  return mode === "batch" ? "1h" : "5m";
}

function toBlockParam(block: ContentBlock): Anthropic.Messages.ContentBlockParam {
  switch (block.type) {
    case "text":
      return { type: "text", text: block.text };
    case "tool_use":
      return { type: "tool_use", id: block.id, name: block.name, input: block.input };
    case "tool_result":
      return {
        type: "tool_result",
        tool_use_id: block.toolUseId,
        content: block.content,
        ...(block.isError !== undefined ? { is_error: block.isError } : {})
      };
    case "thinking":
      return { type: "thinking", thinking: block.thinking, signature: block.signature };
    case "redacted_thinking":
      return { type: "redacted_thinking", data: block.data };
  }
}

function safeToken(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(value) ? value : undefined;
}

export function createAnthropicAdapter(options: AnthropicAdapterOptions): LLMPort {
  const registry = options.registry ?? createRegistry();
  const guard = options.spendGuard;
  const env = options.env ?? process.env;
  const keyFile = options.keyFile ?? env[LLM_KEY_FILE_ENV] ?? defaultKeyFilePath();
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeoutMs = options.timeoutMs ?? 600_000;
  const batchMeta = new Map<string, Map<string, CallContext>>();

  let client: Anthropic | undefined;
  let key: string | undefined;

  const scrub = (error: ContractError): ContractError => ({
    ...error,
    what_failed: redact(error.what_failed, [key]),
    what_was_protected: redact(error.what_was_protected, [key]),
    reference_id: redact(error.reference_id, [key])
  });
  const failure = <T>(error: ContractError): ContractResult<T> => fail<T>(scrub(error));

  async function getClient(reference: string): Promise<ContractResult<Anthropic>> {
    if (client !== undefined) return ok(client);
    let loaded: string | undefined;
    try {
      const raw = await readFile(keyFile, "utf8");
      loaded = raw
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0);
    } catch {
      loaded = undefined;
    }
    // Hosted instances have no home-directory file: a key supplied through the
    // environment is the explicit alternative, never a default or a fallback
    // credential. The spend guard still authorises every chargeable call.
    loaded ??= env["ANTHROPIC_API_KEY"]?.trim() || undefined;
    if (loaded === undefined) {
      return failure({
        code: "E_ENVIRONMENT_NOT_APPROVED",
        what_failed: `LLM key file is missing, unreadable or empty (set ${LLM_KEY_FILE_ENV} or ANTHROPIC_API_KEY)`,
        retryable: false,
        what_was_protected: PROTECTED_NO_CALL,
        action: "check_connection",
        reference_id: reference
      });
    }
    key = loaded;
    client = new Anthropic({
      apiKey: loaded,
      baseURL: options.baseURL ?? ANTHROPIC_BASE_URL,
      maxRetries: 0,
      timeout: timeoutMs,
      logLevel: "off",
      ...(options.fetch !== undefined ? { fetch: options.fetch } : {})
    });
    return ok(client);
  }

  function validate(input: unknown): ContractResult<LlmRequest> {
    const parsed = LlmRequestSchema.safeParse(input);
    if (!parsed.success) {
      return failure({
        code: "E_VALIDATION",
        what_failed: "LLM request does not match the LLMPort request contract",
        retryable: false,
        what_was_protected: PROTECTED_NO_CALL,
        action: "none",
        reference_id: "llm:request",
        issues: parsed.error.issues.slice(0, 20).map((issue) => ({
          path: issue.path.join("."),
          message: issue.message
        }))
      });
    }
    const breakpoints = parsed.data.system.filter((block) => block.cache).length;
    if (breakpoints > MAX_CACHE_BREAKPOINTS) {
      return failure({
        code: "E_VALIDATION",
        what_failed: `request has ${breakpoints} cache breakpoints; the API allows ${MAX_CACHE_BREAKPOINTS}`,
        retryable: false,
        what_was_protected: PROTECTED_NO_CALL,
        action: "none",
        reference_id: parsed.data.runId
      });
    }
    return ok(parsed.data);
  }

  function toParams(req: LlmRequest, resolved: ResolvedAlias): MessageCreateParams {
    const ttl = cacheTtlFor(req.mode);
    const params: MessageCreateParams = {
      model: resolved.modelId,
      max_tokens: req.maxTokens,
      messages: req.messages.map((message) => ({
        role: message.role,
        content:
          typeof message.content === "string" ? message.content : message.content.map(toBlockParam)
      })) as MessageCreateParams["messages"],
      output_config: {
        effort: req.effort,
        ...(req.outputJsonSchema !== undefined
          ? { format: { type: "json_schema" as const, schema: req.outputJsonSchema } }
          : {})
      }
    };
    if (req.system.length > 0) {
      params.system = req.system.map((block) => ({
        type: "text" as const,
        text: block.text,
        ...(block.cache ? { cache_control: { type: "ephemeral" as const, ttl } } : {})
      }));
    }
    if (req.tools !== undefined && req.tools.length > 0) {
      params.tools = req.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema as Anthropic.Messages.Tool.InputSchema,
        strict: true
      }));
      params.tool_choice = { type: "auto" };
    }
    return params;
  }

  async function withRetry<T>(op: string, reference: string, call: () => Promise<T>): Promise<ContractResult<T>> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return ok(await call());
      } catch (error) {
        const transient =
          error instanceof APIError &&
          error.status !== undefined &&
          (error.status === 429 || error.status >= 500 || error.type === "overloaded_error") &&
          error.headers?.get("x-should-retry") !== "false";
        if (transient && attempt < MAX_RETRIES) {
          const retryAfterSeconds = Number(error.headers?.get("retry-after"));
          const backoff = BACKOFF_BASE_MS * 2 ** attempt;
          const wait = Math.min(
            BACKOFF_MAX_MS,
            Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.max(backoff, retryAfterSeconds * 1000) : backoff
          );
          await sleep(wait);
          continue;
        }
        return failure(mapError(op, reference, error, transient));
      }
    }
  }

  function mapError(op: string, reference: string, error: unknown, exhausted: boolean): ContractError {
    if (!(error instanceof APIError)) {
      return {
        code: "E_VALIDATION",
        what_failed: `Anthropic ${op} failed before a response was received`,
        retryable: false,
        what_was_protected: PROTECTED_NO_OUTPUT,
        action: "contact_support",
        reference_id: reference
      };
    }
    const status = error.status;
    const type = safeToken(error.type) ?? "unknown_error";
    const requestId = safeToken(error.requestID) ?? reference;
    if (status === undefined) {
      return {
        code: "E_RATE_LIMITED",
        what_failed: `Anthropic ${op} could not connect`,
        retryable: true,
        what_was_protected: PROTECTED_NO_OUTPUT,
        action: "check_connection",
        reference_id: requestId
      };
    }
    if (status === 429 || status >= 500 || type === "overloaded_error") {
      return {
        code: "E_RATE_LIMITED",
        what_failed: `Anthropic ${op} failed: HTTP ${status} ${type}${exhausted ? ` after ${MAX_RETRIES} retries on the same model` : ""}`,
        retryable: true,
        what_was_protected: "same model only; no fallback model was tried; nothing was written",
        action: "retry",
        reference_id: requestId
      };
    }
    if (status === 401 || status === 403) {
      return {
        code: "E_ENVIRONMENT_NOT_APPROVED",
        what_failed: `Anthropic ${op} was not authorised: HTTP ${status} ${type}`,
        retryable: false,
        what_was_protected: PROTECTED_NO_OUTPUT,
        action: "check_connection",
        reference_id: requestId
      };
    }
    const code = safeToken(error.errorCode);
    return {
      code: "E_VALIDATION",
      what_failed: `Anthropic ${op} was rejected: HTTP ${status} ${type}${code !== undefined ? ` (${code})` : ""}`,
      retryable: false,
      what_was_protected: PROTECTED_NO_OUTPUT,
      action: "contact_support",
      reference_id: requestId
    };
  }

  async function count(req: LlmRequest, resolved: ResolvedAlias): Promise<ContractResult<number>> {
    const sdk = await getClient(req.runId);
    if (!sdk.ok) return sdk;
    const params = toParams(req, resolved);
    const result = await withRetry("count_tokens", req.runId, () =>
      sdk.value.messages.countTokens({
        model: params.model,
        messages: params.messages,
        ...(params.system !== undefined ? { system: params.system } : {}),
        ...(params.tools !== undefined ? { tools: params.tools, tool_choice: { type: "auto" as const } } : {}),
        ...(params.output_config !== undefined ? { output_config: params.output_config } : {})
      })
    );
    if (!result.ok) return result;
    return ok(result.value.input_tokens);
  }

  /** Token-size checks shared by real-time and batch calls. Returns the worst-case cost. */
  async function preflight(req: LlmRequest, resolved: ResolvedAlias): Promise<ContractResult<number>> {
    let inputTokens = req.countedInputTokens;
    if (inputTokens === undefined) {
      const counted = await count(req, resolved);
      if (!counted.ok) return counted;
      inputTokens = counted.value;
    }
    if (resolved.maxPromptTokens !== undefined && inputTokens > resolved.maxPromptTokens) {
      return failure({
        code: "E_BUDGET_EXCEEDED",
        what_failed: `prompt of ${inputTokens} tokens exceeds the ${resolved.maxPromptTokens}-token limit for alias ${resolved.alias}`,
        retryable: false,
        what_was_protected: PROTECTED_NO_CALL,
        action: "none",
        reference_id: req.runId
      });
    }
    if (req.tokenBudget !== undefined) {
      const budget = checkRunTokenBudget(req.tokenBudget, inputTokens + req.maxTokens, req.runId);
      if (!budget.ok) return budget;
    }
    const anyCache = req.system.some((block) => block.cache);
    return ok(
      worstCaseCostUsd(
        resolved.price,
        { inputTokens, maxTokens: req.maxTokens, cacheTtl: anyCache ? cacheTtlFor(req.mode) : null },
        req.mode
      )
    );
  }

  function usageOf(message: Message): { usage: LlmUsage; billed: BilledTokens } {
    const u = message.usage;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    const thinking = u.output_tokens_details?.thinking_tokens;
    const usage: LlmUsage = {
      input_tokens: u.input_tokens,
      output_tokens: u.output_tokens,
      cache_read_input_tokens: cacheRead,
      cache_creation_input_tokens: cacheWrite,
      ...(typeof thinking === "number" ? { thinking_tokens: thinking } : {})
    };
    // Without a TTL breakdown the writes are priced at the dearer 1-hour rate.
    const split = u.cache_creation ?? { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: cacheWrite };
    const billed: BilledTokens = {
      inputTokens: u.input_tokens,
      outputTokens: u.output_tokens,
      cacheReadTokens: cacheRead,
      cacheWrite5mTokens: split.ephemeral_5m_input_tokens,
      cacheWrite1hTokens: split.ephemeral_1h_input_tokens
    };
    return { usage, billed };
  }

  function priceFor(servedModelId: string, resolved: ResolvedAlias): ModelPrice {
    return registry.model(servedModelId)?.price ?? resolved.price;
  }

  /** Record the billed call, then turn the message into a typed result. */
  async function settle(
    message: Message,
    requestId: string,
    ctx: CallContext,
    batchId?: string
  ): Promise<ContractResult<LlmResponse>> {
    const { req, resolved } = ctx;
    const { usage, billed } = usageOf(message);
    const cost = costUsd(priceFor(message.model, resolved), billed, req.mode);
    const line = await guard.append({
      kind: "call",
      runId: req.runId,
      promptRef: req.promptRef,
      alias: req.alias,
      modelId: message.model,
      mode: req.mode,
      requestId,
      usage,
      costUsd: cost,
      ...(batchId !== undefined ? { batchId } : {})
    });
    if (!line.ok) return line;

    const stop = message.stop_reason;
    if (stop === "refusal") {
      const category = safeToken(message.stop_details?.category) ?? "uncategorised";
      return failure({
        code: "E_REFUSAL",
        what_failed: `model refused (${category}) for ${req.promptRef}`,
        retryable: false,
        what_was_protected: "failed closed: the output was discarded and no fallback model was tried",
        action: "none",
        reference_id: requestId
      });
    }
    let kind: LlmResponse["kind"];
    if (stop === "end_turn" || stop === "stop_sequence") kind = "complete";
    else if (stop === "tool_use") kind = "tool_use";
    else if (stop === "max_tokens" || stop === "model_context_window_exceeded") kind = "cut_off";
    else {
      return failure({
        code: "E_SCHEMA_VIOLATION",
        what_failed: `unexpected stop_reason ${safeToken(stop) ?? "null"} for ${req.promptRef}`,
        retryable: false,
        what_was_protected: PROTECTED_NO_OUTPUT,
        action: "none",
        reference_id: requestId
      });
    }
    const content = message.content.flatMap((block): ContentBlock[] => {
      switch (block.type) {
        case "text":
          return [{ type: "text", text: block.text }];
        case "tool_use":
          return [{ type: "tool_use", id: block.id, name: block.name, input: block.input }];
        case "thinking":
          return [{ type: "thinking", thinking: block.thinking, signature: block.signature }];
        case "redacted_thinking":
          return [{ type: "redacted_thinking", data: block.data }];
        default:
          return [];
      }
    });
    const response: LlmResponse = {
      kind,
      content,
      stopReason: stop,
      usage,
      alias: req.alias,
      effort: req.effort,
      modelId: message.model,
      requestId,
      costUsdEstimate: cost,
      evidenceMode: "live",
      origin: "anthropic"
    };
    if (req.outputJsonSchema !== undefined && kind === "complete") {
      const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
      try {
        response.parsedJson = JSON.parse(text) as unknown;
      } catch {
        response.jsonParseError = "response text is not valid JSON";
      }
    }
    return ok(response);
  }

  function resolveFor(req: LlmRequest): ResolvedAlias {
    return registry.resolve(req.alias);
  }

  async function complete(input: LlmRequest): Promise<ContractResult<LlmResponse>> {
    const valid = validate(input);
    if (!valid.ok) return valid;
    const req = valid.value;
    const resolved = resolveFor(req);
    if (req.mode !== "realtime") {
      return failure({
        code: "E_VALIDATION",
        what_failed: "complete() serves real-time requests; submit batch requests through batch.submit",
        retryable: false,
        what_was_protected: PROTECTED_NO_CALL,
        action: "none",
        reference_id: req.runId
      });
    }
    const sdk = await getClient(req.runId);
    if (!sdk.ok) return sdk;
    const estimate = await preflight(req, resolved);
    if (!estimate.ok) return estimate;
    const auth = await guard.authorize({
      estimateUsd: estimate.value,
      ...(req.gateCritical !== undefined ? { gateCritical: req.gateCritical } : {}),
      reference: req.runId
    });
    if (!auth.ok) return auth;
    try {
      const params = toParams(req, resolved);
      const sent = await withRetry("messages.create", req.runId, () =>
        sdk.value.messages.create(params).withResponse()
      );
      if (!sent.ok) return sent;
      const requestId = safeToken(sent.value.request_id) ?? safeToken(sent.value.data.id) ?? req.runId;
      return await settle(sent.value.data, requestId, { req, resolved });
    } finally {
      guard.release(auth.value.reservationId);
    }
  }

  async function countTokens(input: LlmRequest): Promise<ContractResult<TokenCount>> {
    const valid = validate(input);
    if (!valid.ok) return valid;
    const resolved = resolveFor(valid.value);
    const counted = await count(valid.value, resolved);
    if (!counted.ok) return counted;
    return ok({ inputTokens: counted.value, modelId: resolved.modelId });
  }

  async function submit(items: BatchItem[]): Promise<ContractResult<BatchHandle>> {
    const contexts = new Map<string, CallContext>();
    for (const item of items) {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(item.customId) || contexts.has(item.customId)) {
        return failure({
          code: "E_VALIDATION",
          what_failed: "batch custom IDs must be unique and match ^[a-zA-Z0-9_-]{1,64}$",
          retryable: false,
          what_was_protected: PROTECTED_NO_CALL,
          action: "none",
          reference_id: "llm:batch"
        });
      }
      const valid = validate(item.request);
      if (!valid.ok) return valid;
      if (valid.value.mode !== "batch") {
        return failure({
          code: "E_VALIDATION",
          what_failed: `batch item ${item.customId} is not marked mode=batch`,
          retryable: false,
          what_was_protected: PROTECTED_NO_CALL,
          action: "none",
          reference_id: valid.value.runId
        });
      }
      contexts.set(item.customId, { req: valid.value, resolved: resolveFor(valid.value) });
    }
    const first = [...contexts.values()][0];
    if (first === undefined) {
      return failure({
        code: "E_VALIDATION",
        what_failed: "batch has no requests",
        retryable: false,
        what_was_protected: PROTECTED_NO_CALL,
        action: "none",
        reference_id: "llm:batch"
      });
    }
    const sdk = await getClient(first.req.runId);
    if (!sdk.ok) return sdk;
    let total = 0;
    for (const ctx of contexts.values()) {
      const estimate = await preflight(ctx.req, ctx.resolved);
      if (!estimate.ok) return estimate;
      total += estimate.value;
    }
    const allGateCritical = [...contexts.values()].every((ctx) => ctx.req.gateCritical === true);
    const auth = await guard.authorize({ estimateUsd: total, gateCritical: allGateCritical, reference: first.req.runId });
    if (!auth.ok) return auth;
    try {
      const created = await withRetry("batches.create", first.req.runId, () =>
        sdk.value.messages.batches.create({
          requests: [...contexts.entries()].map(([customId, ctx]) => ({
            custom_id: customId,
            params: toParams(ctx.req, ctx.resolved)
          }))
        })
      );
      if (!created.ok) return created;
      const batchId = created.value.id;
      const same = <K extends "runId" | "promptRef" | "alias">(field: K): string =>
        [...contexts.values()].every((ctx) => ctx.req[field] === first.req[field]) ? first.req[field] : "mixed";
      const hold = await guard.append({
        kind: "batch_hold",
        runId: same("runId"),
        promptRef: same("promptRef"),
        alias: same("alias"),
        modelId: [...contexts.values()].every((ctx) => ctx.resolved.modelId === first.resolved.modelId)
          ? first.resolved.modelId
          : "mixed",
        mode: "batch",
        requestId: batchId,
        costUsd: total,
        batchId
      });
      if (!hold.ok) return hold;
      batchMeta.set(batchId, contexts);
      return ok({ batchId, requestCount: contexts.size });
    } finally {
      guard.release(auth.value.reservationId);
    }
  }

  async function poll(batchId: string): Promise<ContractResult<BatchStatus>> {
    const sdk = await getClient(batchId);
    if (!sdk.ok) return sdk;
    const got = await withRetry("batches.retrieve", batchId, () => sdk.value.messages.batches.retrieve(batchId));
    if (!got.ok) return got;
    const counts = got.value.request_counts;
    return ok({
      batchId,
      status: got.value.processing_status,
      counts: {
        processing: counts.processing,
        succeeded: counts.succeeded,
        errored: counts.errored,
        canceled: counts.canceled,
        expired: counts.expired
      }
    });
  }

  async function fetchResults(batchId: string, items?: BatchItem[]): Promise<ContractResult<BatchResultItem[]>> {
    let contexts = batchMeta.get(batchId);
    if (contexts === undefined && items !== undefined) {
      contexts = new Map();
      for (const item of items) {
        const valid = validate(item.request);
        if (!valid.ok) return valid;
        contexts.set(item.customId, { req: valid.value, resolved: resolveFor(valid.value) });
      }
    }
    if (contexts === undefined) {
      return failure({
        code: "E_STATE_CONFLICT",
        what_failed: "batch request metadata is not held by this process; pass the submitted items to fetch",
        retryable: false,
        what_was_protected: "batch results were not read or recorded",
        action: "none",
        reference_id: batchId
      });
    }
    const status = await poll(batchId);
    if (!status.ok) return status;
    if (status.value.status !== "ended") {
      return failure({
        code: "E_STATE_CONFLICT",
        what_failed: `batch is ${status.value.status}, not ended`,
        retryable: true,
        what_was_protected: "batch results were not read or recorded",
        action: "retry",
        reference_id: batchId
      });
    }
    const hold = await guard.batchHoldOutstanding(batchId);
    if (!hold.ok) return hold;
    if (hold.value.settled) {
      return failure({
        code: "E_STATE_CONFLICT",
        what_failed: "batch results were already fetched and recorded",
        retryable: false,
        what_was_protected: "the spend ledger was not charged twice",
        action: "none",
        reference_id: batchId
      });
    }
    const sdk = await getClient(batchId);
    if (!sdk.ok) return sdk;
    const decoded = await withRetry("batches.results", batchId, async () => {
      const rows: Anthropic.Messages.Batches.MessageBatchIndividualResponse[] = [];
      for await (const row of await sdk.value.messages.batches.results(batchId)) rows.push(row);
      return rows;
    });
    if (!decoded.ok) return decoded;
    const out: BatchResultItem[] = [];
    for (const row of decoded.value) {
      const ctx = contexts.get(row.custom_id);
      if (ctx === undefined) {
        out.push({
          customId: row.custom_id,
          result: failure({
            code: "E_STATE_CONFLICT",
            what_failed: "batch result has a custom ID that was not submitted",
            retryable: false,
            what_was_protected: PROTECTED_NO_OUTPUT,
            action: "none",
            reference_id: batchId
          })
        });
        continue;
      }
      const result = row.result;
      if (result.type === "succeeded") {
        out.push({ customId: row.custom_id, result: await settle(result.message, result.message.id, ctx, batchId) });
      } else {
        out.push({
          customId: row.custom_id,
          result: failure({
            code: result.type === "errored" ? "E_VALIDATION" : "E_STATE_CONFLICT",
            what_failed: `batch request ${result.type}`,
            retryable: result.type !== "errored",
            what_was_protected: "not billed by the provider; nothing was written",
            action: result.type === "errored" ? "contact_support" : "retry",
            reference_id: batchId
          })
        });
      }
    }
    if (hold.value.outstandingUsd !== 0) {
      const release = await guard.append({
        kind: "batch_release",
        runId: hold.value.runId,
        promptRef: hold.value.promptRef,
        alias: hold.value.alias,
        modelId: hold.value.modelId,
        mode: "batch",
        requestId: batchId,
        costUsd: -hold.value.outstandingUsd,
        batchId
      });
      if (!release.ok) return release;
    }
    batchMeta.delete(batchId);
    return ok(out);
  }

  async function remove(batchId: string): Promise<ContractResult<{ batchId: string; deleted: true }>> {
    const sdk = await getClient(batchId);
    if (!sdk.ok) return sdk;
    const deleted = await withRetry("batches.delete", batchId, () => sdk.value.messages.batches.delete(batchId));
    if (!deleted.ok) return deleted;
    return ok({ batchId, deleted: true });
  }

  return {
    complete,
    countTokens,
    batch: { submit, poll, fetch: fetchResults, delete: remove }
  };
}

