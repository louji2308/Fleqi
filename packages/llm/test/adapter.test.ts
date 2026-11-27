import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAnthropicAdapter } from "../src/anthropic/adapter.js";
import type { LlmRequest } from "../src/port.js";
import { SpendGuard } from "../src/spend.js";
import {
  FAKE_KEY,
  MODEL,
  apiError,
  makeRequest,
  messageBody,
  mockFetch,
  tempDir,
  writeKeyFile,
  type Reply
} from "./helpers.js";

async function setup(routes: Record<string, Reply[]>, options: { ceilingUsd?: number; keyFile?: string } = {}) {
  const dir = await tempDir();
  const keyFile = options.keyFile ?? (await writeKeyFile(dir));
  const ledgerPath = join(dir, "spend-ledger.jsonl");
  const guard = new SpendGuard({ ledgerPath, ceilingUsd: options.ceilingUsd ?? 1, env: {} });
  const mock = mockFetch(routes);
  const sleeps: number[] = [];
  const port = createAnthropicAdapter({
    spendGuard: guard,
    keyFile,
    env: {},
    fetch: mock.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    }
  });
  return { port, mock, sleeps, guard, ledgerPath, dir };
}

const create = "POST /v1/messages";
const count = "POST /v1/messages/count_tokens";

describe("request mapping", () => {
  it("maps system order, cache_control, output_config and effort; never forces tool_choice", async () => {
    const { port, mock } = await setup({ [create]: [{ status: 200, body: messageBody() }] });
    const schema = { type: "object", properties: { facts: { type: "array", items: { type: "string" } } }, required: ["facts"], additionalProperties: false };
    const result = await port.complete(
      makeRequest({
        outputJsonSchema: schema,
        tools: [{ name: "read_brain", description: "Read a Brain section", inputSchema: { type: "object", properties: {} } }]
      })
    );
    expect(result.ok).toBe(true);
    const sent = mock.calls.find((c) => c.path === "/v1/messages")!;
    const body = sent.body as Record<string, unknown>;
    expect(body.model).toBe(MODEL.mid);
    expect(body.max_tokens).toBe(1000);
    expect(body.system).toEqual([
      { type: "text", text: "global rulebook", cache_control: { type: "ephemeral", ttl: "5m" } },
      { type: "text", text: "workspace brand guide", cache_control: { type: "ephemeral", ttl: "5m" } },
      { type: "text", text: "single item instructions" }
    ]);
    expect(body.output_config).toEqual({ effort: "medium", format: { type: "json_schema", schema } });
    expect(body.tools).toEqual([
      { name: "read_brain", description: "Read a Brain section", input_schema: { type: "object", properties: {} }, strict: true }
    ]);
    expect(body.tool_choice).toEqual({ type: "auto" });
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("temperature");
    if (result.ok) {
      expect(result.value.parsedJson).toEqual({ facts: ["a"] });
      expect(result.value).toMatchObject({
        kind: "complete",
        modelId: MODEL.mid,
        requestId: "req_test_0001",
        evidenceMode: "live",
        origin: "anthropic",
        usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, thinking_tokens: 50 }
      });
      expect(result.value.costUsdEstimate).toBeCloseTo((1000 * 2 + 200 * 10) / 1_000_000, 10);
    }
  });

  it("omits tool_choice entirely when no tools are sent", async () => {
    const { port, mock } = await setup({ [create]: [{ status: 200, body: messageBody() }] });
    await port.complete(makeRequest());
    expect(mock.calls[0]!.body).not.toHaveProperty("tool_choice");
    expect(mock.calls[0]!.body).not.toHaveProperty("tools");
  });

  it("makes a forced tool_choice impossible to express (strict request contract)", async () => {
    const { port, mock } = await setup({ [create]: [{ status: 200, body: messageBody() }] });
    const forced = { ...makeRequest(), toolChoice: { type: "tool", name: "read_brain" } } as unknown as LlmRequest;
    const result = await port.complete(forced);
    expect(!result.ok && result.error.code).toBe("E_VALIDATION");
    expect(mock.calls).toHaveLength(0);
  });

  it("authenticates with the key from the key file (SDK 1.14 sends it as a Bearer token)", async () => {
    const { port, mock } = await setup({ [create]: [{ status: 200, body: messageBody() }] });
    await port.complete(makeRequest());
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]!.headers["authorization"]).toBe(`Bearer ${FAKE_KEY}`);
    expect(mock.calls[0]!.headers["anthropic-version"]).toBe("2026-10-21");
  });

  it("counts tokens through the API when no prior count is supplied", async () => {
    const { port, mock } = await setup({
      [count]: [{ status: 200, body: { input_tokens: 1234 } }],
      [create]: [{ status: 200, body: messageBody() }]
    });
    const { countedInputTokens: _omit, ...req } = makeRequest();
    const counted = await port.countTokens(req);
    expect(counted.ok && counted.value).toEqual({ inputTokens: 1234, modelId: MODEL.mid });
    const countBody = mock.calls[0]!.body as Record<string, unknown>;
    expect(countBody).toMatchObject({ model: MODEL.mid, output_config: { effort: "medium" } });
    expect(countBody).not.toHaveProperty("max_tokens");
    await port.complete(req);
    expect(mock.calls.map((c) => c.path)).toEqual(["/v1/messages/count_tokens", "/v1/messages/count_tokens", "/v1/messages"]);
  });

  it("rejects more than four cache breakpoints before any call", async () => {
    const { port, mock } = await setup({});
    const system = Array.from({ length: 5 }, (_, i) => ({ text: `block ${i}`, cache: true }));
    const result = await port.complete(makeRequest({ system }));
    expect(!result.ok && result.error.what_failed).toContain("cache breakpoints");
    expect(mock.calls).toHaveLength(0);
  });
});

describe("stop_reason handling (FM-17, FM-18)", () => {
  it("refusal → E_REFUSAL, non-retryable, still recorded in the ledger", async () => {
    const { port, ledgerPath } = await setup({
      [create]: [
        {
          status: 200,
          body: messageBody({
            content: [],
            stop_reason: "refusal",
            stop_details: { type: "refusal", category: "general_harms", explanation: "declined" }
          })
        }
      ]
    });
    const result = await port.complete(makeRequest());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_REFUSAL");
      expect(result.error.retryable).toBe(false);
      expect(result.error.what_failed).toContain("general_harms");
    }
    const ledger = (await readFile(ledgerPath, "utf8")).trim().split("\n");
    expect(ledger).toHaveLength(1);
  });

  it("max_tokens → typed cut_off result with no parsed JSON", async () => {
    const { port } = await setup({
      [create]: [{ status: 200, body: messageBody({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"facts":[' }] }) }]
    });
    const result = await port.complete(makeRequest({ outputJsonSchema: { type: "object" } }));
    expect(result.ok && result.value.kind).toBe("cut_off");
    expect(result.ok && result.value.parsedJson).toBeUndefined();
  });

  it("tool_use → kind tool_use with the tool call block", async () => {
    const { port } = await setup({
      [create]: [
        {
          status: 200,
          body: messageBody({
            stop_reason: "tool_use",
            content: [{ type: "tool_use", id: "toolu_1", name: "read_brain", input: { section: "facts" }, caller: null }]
          })
        }
      ]
    });
    const result = await port.complete(makeRequest());
    expect(result.ok && result.value.kind).toBe("tool_use");
    expect(result.ok && result.value.content).toEqual([{ type: "tool_use", id: "toolu_1", name: "read_brain", input: { section: "facts" } }]);
  });

  it("unparseable structured text is reported, not thrown", async () => {
    const { port } = await setup({
      [create]: [{ status: 200, body: messageBody({ content: [{ type: "text", text: "not json" }] }) }]
    });
    const result = await port.complete(makeRequest({ outputJsonSchema: { type: "object" } }));
    expect(result.ok && result.value.jsonParseError).toBe("response text is not valid JSON");
  });
});

describe("retries (FM-08, FM-20)", () => {
  it("retries 429 on the same model with 2s → 4s backoff, then succeeds", async () => {
    const { port, mock, sleeps } = await setup({
      [create]: [apiError(429, "rate_limit_error"), apiError(529, "overloaded_error"), { status: 200, body: messageBody() }]
    });
    const result = await port.complete(makeRequest());
    expect(result.ok).toBe(true);
    expect(sleeps).toEqual([2000, 4000]);
    const models = mock.calls.map((c) => (c.body as { model: string }).model);
    expect(models).toEqual([MODEL.mid, MODEL.mid, MODEL.mid]);
  });

  it("gives up after three retries with a retryable E_RATE_LIMITED and never switches model", async () => {
    const { port, mock, sleeps } = await setup({ [create]: [apiError(503, "api_error")] });
    const result = await port.complete(makeRequest());
    expect(mock.calls).toHaveLength(4);
    expect(new Set(mock.calls.map((c) => (c.body as { model: string }).model))).toEqual(new Set([MODEL.mid]));
    expect(sleeps).toEqual([2000, 4000, 8000]);
    expect(!result.ok && result.error).toMatchObject({ code: "E_RATE_LIMITED", retryable: true, action: "retry" });
  });

  it("honours retry-after but never waits more than 30s", async () => {
    const { port, sleeps } = await setup({
      [create]: [
        apiError(429, "rate_limit_error", { "retry-after": "20" }),
        apiError(429, "rate_limit_error", { "retry-after": "120" }),
        { status: 200, body: messageBody() }
      ]
    });
    await port.complete(makeRequest());
    expect(sleeps).toEqual([20000, 30000]);
  });

  it("does not retry a 5xx the API marks x-should-retry: false", async () => {
    const { port, mock, sleeps } = await setup({ [create]: [apiError(500, "api_error", { "x-should-retry": "false" })] });
    const result = await port.complete(makeRequest());
    expect(mock.calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    expect(!result.ok && result.error.code).toBe("E_RATE_LIMITED");
  });

  it("does not retry a 400", async () => {
    const { port, mock } = await setup({ [create]: [apiError(400, "invalid_request_error")] });
    const result = await port.complete(makeRequest());
    expect(mock.calls).toHaveLength(1);
    expect(!result.ok && result.error).toMatchObject({ code: "E_VALIDATION", retryable: false });
  });
});

describe("secrets", () => {
  it("never puts the key in an error, whatever the failure", async () => {
    const echo = (status: number, type: string): Reply => ({
      status,
      body: { type: "error", error: { type, message: `bad key ${FAKE_KEY}` }, request_id: FAKE_KEY }
    });
    const failures: Reply[][] = [
      [echo(401, "authentication_error")],
      [echo(400, "invalid_request_error")],
      [echo(500, "api_error")],
      [new Error(`socket hang up ${FAKE_KEY}`)],
      [{ status: 200, text: `{"oops": "${FAKE_KEY}"` }]
    ];
    for (const replies of failures) {
      const { port, ledgerPath } = await setup({ [create]: replies, [count]: replies });
      const results = [await port.complete(makeRequest()), await port.countTokens(makeRequest())];
      for (const result of results) {
        expect(result.ok).toBe(false);
        expect(JSON.stringify(result)).not.toContain(FAKE_KEY);
        expect(JSON.stringify(result)).not.toContain("FAKE-TEST-KEY");
      }
      const ledger = await readFile(ledgerPath, "utf8").catch(() => "");
      expect(ledger).not.toContain(FAKE_KEY);
    }
  });

  it("fails closed with E_ENVIRONMENT_NOT_APPROVED when the key file is missing", async () => {
    const dir = await tempDir();
    const { port, mock } = await setup({}, { keyFile: join(dir, "absent.txt") });
    const result = await port.complete(makeRequest());
    expect(!result.ok && result.error.code).toBe("E_ENVIRONMENT_NOT_APPROVED");
    expect(mock.calls).toHaveLength(0);
  });
});

describe("spend guard integration", () => {
  it("refuses before any HTTP call when the worst case would cross the ceiling", async () => {
    const { port, mock } = await setup({ [create]: [{ status: 200, body: messageBody() }] }, { ceilingUsd: 0.001 });
    const result = await port.complete(makeRequest());
    expect(!result.ok && result.error.code).toBe("E_BUDGET_EXCEEDED");
    expect(mock.calls).toHaveLength(0);
  });

  it("refuses a call that would overrun the per-run token budget", async () => {
    const { port, mock } = await setup({ [create]: [{ status: 200, body: messageBody() }] });
    const result = await port.complete(makeRequest({ tokenBudget: { limit: 2500, used: 0 } }));
    expect(!result.ok && result.error.code).toBe("E_BUDGET_EXCEEDED");
    expect(mock.calls).toHaveLength(0);
  });

  it("refuses a Haiku prompt over 100k tokens", async () => {
    const { port, mock } = await setup({});
    const result = await port.complete(makeRequest({ alias: "small", effort: "low", countedInputTokens: 100_001 }));
    expect(!result.ok && result.error.code).toBe("E_BUDGET_EXCEEDED");
    expect(mock.calls).toHaveLength(0);
  });

  it("appends the actual cost after the call", async () => {
    const { port, ledgerPath } = await setup({ [create]: [{ status: 200, body: messageBody() }] });
    await port.complete(makeRequest());
    const line = JSON.parse((await readFile(ledgerPath, "utf8")).trim()) as Record<string, unknown>;
    expect(line).toMatchObject({
      kind: "call",
      runId: makeRequest().runId,
      promptRef: "brain.section_builder@1.0.0",
      alias: "mid",
      modelId: MODEL.mid,
      requestId: "req_test_0001",
      costUsd: 0.004,
      cumulativeUsd: 0.004
    });
  });
});

describe("batch", () => {
  const batchId = "msgbatch_test_1";
  const batchObject = (status: string, extra: Record<string, unknown> = {}) => ({
    id: batchId,
    type: "message_batch",
    processing_status: status,
    request_counts: { processing: status === "ended" ? 0 : 1, succeeded: status === "ended" ? 1 : 0, errored: 0, canceled: 0, expired: 0 },
    ended_at: null,
    created_at: "2026-11-27T12:00:00Z",
    expires_at: "2026-11-28T12:00:00Z",
    archived_at: null,
    cancel_initiated_at: null,
    results_url: status === "ended" ? `https://api.anthropic.com/v1/messages/batches/${batchId}/results` : null,
    ...extra
  });

  it("submits with 1h cache, holds the estimate, records actuals at half price and releases the hold once", async () => {
    const resultLine = JSON.stringify({ custom_id: "item-1", result: { type: "succeeded", message: messageBody() } });
    const { port, mock, guard } = await setup({
      "POST /v1/messages/batches": [{ status: 200, body: batchObject("in_progress") }],
      [`GET /v1/messages/batches/${batchId}`]: [{ status: 200, body: batchObject("ended") }],
      [`GET /v1/messages/batches/${batchId}/results`]: [{ status: 200, text: `${resultLine}\n`, headers: { "content-type": "application/binary" } }],
      [`DELETE /v1/messages/batches/${batchId}`]: [{ status: 200, body: { id: batchId, type: "message_batch_deleted" } }]
    });
    const items = [{ customId: "item-1", request: makeRequest({ mode: "batch" }) }];
    const handle = await port.batch.submit(items);
    expect(handle.ok && handle.value).toEqual({ batchId, requestCount: 1 });
    const submitted = mock.calls[0]!.body as { requests: { custom_id: string; params: { system: unknown[] } }[] };
    expect(submitted.requests[0]!.custom_id).toBe("item-1");
    expect(submitted.requests[0]!.params.system[0]).toMatchObject({ cache_control: { type: "ephemeral", ttl: "1h" } });

    const held = await guard.cumulativeUsd();
    expect(held.ok && held.value).toBeGreaterThan(0);

    const status = await port.batch.poll(batchId);
    expect(status.ok && status.value.status).toBe("ended");

    const results = await port.batch.fetch(batchId);
    expect(results.ok).toBe(true);
    if (results.ok) {
      expect(results.value).toHaveLength(1);
      expect(results.value[0]!.result.ok && results.value[0]!.result.value.costUsdEstimate).toBeCloseTo(0.002, 10);
    }
    const after = await guard.cumulativeUsd();
    expect(after.ok && after.value).toBeCloseTo(0.002, 10);

    const again = await port.batch.fetch(batchId, items);
    expect(!again.ok && again.error.code).toBe("E_STATE_CONFLICT");

    const deleted = await port.batch.delete(batchId);
    expect(deleted.ok).toBe(true);
  });

  it("refuses to fetch a batch that has not ended", async () => {
    const { port } = await setup({
      [`GET /v1/messages/batches/${batchId}`]: [{ status: 200, body: batchObject("in_progress") }]
    });
    const result = await port.batch.fetch(batchId, [{ customId: "item-1", request: makeRequest({ mode: "batch" }) }]);
    expect(!result.ok && result.error).toMatchObject({ code: "E_STATE_CONFLICT", retryable: true });
  });

  it("rejects real-time requests in a batch and batch requests in complete()", async () => {
    const { port, mock } = await setup({});
    const inBatch = await port.batch.submit([{ customId: "x", request: makeRequest() }]);
    expect(!inBatch.ok && inBatch.error.code).toBe("E_VALIDATION");
    const inRealtime = await port.complete(makeRequest({ mode: "batch" }));
    expect(!inRealtime.ok && inRealtime.error.code).toBe("E_VALIDATION");
    expect(mock.calls).toHaveLength(0);
  });
});
