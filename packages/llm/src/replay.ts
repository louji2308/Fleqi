import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ContractResult } from "@fleqi/domain";
import { canonicalJson, sha256Hex } from "./canonical.js";
import { fail, ok } from "./errors.js";
import type {
  BatchHandle,
  BatchItem,
  BatchResultItem,
  BatchStatus,
  LlmRequest,
  LlmResponse,
  LLMPort,
  TokenCount
} from "./port.js";

/**
 * Replay adapter (agent-build-plan §8.5). `record` wraps a live port and stores
 * each result under sha256(canonical request); `replay` serves stored results,
 * labels them `recorded_fallback` and never makes a live call. A miss is an error.
 *
 * The key covers what shapes the model output: alias, prompt ref, effort,
 * system, messages, output schema, tools and max tokens. Run, workspace and
 * budget fields are excluded so a recording replays across runs.
 */
export type ReplayMode = "record" | "replay";

export interface ReplayOptions {
  mode: ReplayMode;
  dir: string;
  /** Required in record mode; ignored in replay mode. */
  inner?: LLMPort;
}

const FORMAT = "fleqi.llm.replay@1";

export function replayKey(req: LlmRequest): string {
  return sha256Hex(
    canonicalJson({
      alias: req.alias,
      promptRef: req.promptRef,
      effort: req.effort,
      system: req.system,
      messages: req.messages,
      outputJsonSchema: req.outputJsonSchema,
      tools: req.tools,
      maxTokens: req.maxTokens
    })
  );
}

interface StoredResult<T> {
  format: typeof FORMAT;
  key: string;
  promptRef: string;
  alias: string;
  result: ContractResult<T>;
}

function miss<T>(what: string, reference: string): ContractResult<T> {
  return fail({
    code: "E_ENVIRONMENT_NOT_APPROVED",
    what_failed: what,
    retryable: false,
    what_was_protected: "replay mode never makes a live call; nothing was written",
    action: "none",
    reference_id: reference
  });
}

function asReplayed(result: ContractResult<LlmResponse>): ContractResult<LlmResponse> {
  if (!result.ok) return result;
  return ok({ ...result.value, evidenceMode: "recorded_fallback", origin: "replay", costUsdEstimate: 0 });
}

export function createReplayAdapter(options: ReplayOptions): LLMPort {
  const { dir, mode } = options;
  const inner = options.inner;
  if (mode === "record" && inner === undefined) {
    throw new Error("replay: record mode needs an inner port");
  }
  const replayBatches = new Map<string, Map<string, string>>();

  const fileFor = (name: string) => join(dir, `${name}.json`);

  async function store<T>(name: string, req: LlmRequest, result: ContractResult<T>): Promise<void> {
    const body: StoredResult<T> = { format: FORMAT, key: name, promptRef: req.promptRef, alias: req.alias, result };
    await mkdir(dir, { recursive: true });
    await writeFile(fileFor(name), `${JSON.stringify(body, null, 2)}\n`, "utf8");
  }

  async function load<T>(name: string): Promise<ContractResult<T> | undefined> {
    try {
      const body = JSON.parse(await readFile(fileFor(name), "utf8")) as StoredResult<T>;
      return body.format === FORMAT ? body.result : undefined;
    } catch {
      return undefined;
    }
  }

  async function complete(req: LlmRequest): Promise<ContractResult<LlmResponse>> {
    const key = replayKey(req);
    if (mode === "record" && inner !== undefined) {
      const result = await inner.complete(req);
      await store(key, req, result);
      return result;
    }
    const stored = await load<LlmResponse>(key);
    if (stored === undefined) return miss(`no recording for ${req.promptRef} (key ${key.slice(0, 12)})`, key);
    return asReplayed(stored);
  }

  async function countTokens(req: LlmRequest): Promise<ContractResult<TokenCount>> {
    const name = `count-${replayKey(req)}`;
    if (mode === "record" && inner !== undefined) {
      const result = await inner.countTokens(req);
      await store(name, req, result);
      return result;
    }
    const stored = await load<TokenCount>(name);
    return stored ?? miss(`no recorded token count for ${req.promptRef}`, name);
  }

  async function submit(items: BatchItem[]): Promise<ContractResult<BatchHandle>> {
    const keys = new Map(items.map((item) => [item.customId, replayKey(item.request)]));
    if (mode === "record" && inner !== undefined) {
      const handle = await inner.batch.submit(items);
      if (handle.ok) {
        await mkdir(dir, { recursive: true });
        await writeFile(
          fileFor(`batch-${handle.value.batchId}`),
          `${JSON.stringify({ format: FORMAT, items: Object.fromEntries(keys) }, null, 2)}\n`,
          "utf8"
        );
      }
      return handle;
    }
    for (const [customId, key] of keys) {
      if ((await load<LlmResponse>(key)) === undefined) return miss(`no recording for batch item ${customId}`, key);
    }
    const batchId = `replay-${sha256Hex(canonicalJson(Object.fromEntries(keys))).slice(0, 24)}`;
    replayBatches.set(batchId, keys);
    return ok({ batchId, requestCount: keys.size });
  }

  async function poll(batchId: string): Promise<ContractResult<BatchStatus>> {
    if (mode === "record" && inner !== undefined) return inner.batch.poll(batchId);
    const keys = replayBatches.get(batchId);
    if (keys === undefined) return miss("unknown replay batch", batchId);
    return ok({
      batchId,
      status: "ended",
      counts: { processing: 0, succeeded: keys.size, errored: 0, canceled: 0, expired: 0 }
    });
  }

  async function fetchResults(batchId: string, items?: BatchItem[]): Promise<ContractResult<BatchResultItem[]>> {
    if (mode === "record" && inner !== undefined) {
      const results = await inner.batch.fetch(batchId, items);
      if (!results.ok) return results;
      let manifest: Record<string, string>;
      try {
        manifest = (JSON.parse(await readFile(fileFor(`batch-${batchId}`), "utf8")) as { items: Record<string, string> }).items;
      } catch {
        manifest = Object.fromEntries((items ?? []).map((item) => [item.customId, replayKey(item.request)]));
      }
      const requests = new Map((items ?? []).map((item) => [item.customId, item.request]));
      for (const row of results.value) {
        const key = manifest[row.customId];
        if (key === undefined) continue;
        const req = requests.get(row.customId);
        const body: StoredResult<LlmResponse> = {
          format: FORMAT,
          key,
          promptRef: req?.promptRef ?? "batch",
          alias: req?.alias ?? (row.result.ok ? row.result.value.alias : "unknown"),
          result: row.result
        };
        await writeFile(fileFor(key), `${JSON.stringify(body, null, 2)}\n`, "utf8");
      }
      return results;
    }
    const keys = replayBatches.get(batchId);
    if (keys === undefined) return miss("unknown replay batch", batchId);
    const out: BatchResultItem[] = [];
    for (const [customId, key] of keys) {
      const stored = await load<LlmResponse>(key);
      out.push({ customId, result: stored === undefined ? miss(`no recording for batch item ${customId}`, key) : asReplayed(stored) });
    }
    return ok(out);
  }

  async function remove(batchId: string): Promise<ContractResult<{ batchId: string; deleted: true }>> {
    if (mode === "record" && inner !== undefined) return inner.batch.delete(batchId);
    replayBatches.delete(batchId);
    return ok({ batchId, deleted: true });
  }

  return { complete, countTokens, batch: { submit, poll, fetch: fetchResults, delete: remove } };
}
