import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LlmRequest } from "../src/port.js";
import { DEFAULT_REGISTRY_CONFIG } from "../src/registry.js";

/** Obviously fake; never a real credential. Used to prove the key never leaks. */
export const FAKE_KEY = "sk-ant-api03-FAKE-TEST-KEY-do-not-use-0000000000";

export const RUN_ID = "11111111-1111-4111-8111-111111111111";
export const WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";

export const MODEL = {
  strong: DEFAULT_REGISTRY_CONFIG.aliases.strong.modelId,
  mid: DEFAULT_REGISTRY_CONFIG.aliases.mid.modelId,
  small: DEFAULT_REGISTRY_CONFIG.aliases.small.modelId
};

export function makeRequest(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    alias: "mid",
    promptRef: "brain.section_builder@1.0.0",
    effort: "medium",
    system: [
      { text: "global rulebook", cache: true },
      { text: "workspace brand guide", cache: true },
      { text: "single item instructions", cache: false }
    ],
    messages: [{ role: "user", content: "Build the facts section." }],
    maxTokens: 1000,
    mode: "realtime",
    runId: RUN_ID as LlmRequest["runId"],
    workspaceId: WORKSPACE_ID as LlmRequest["workspaceId"],
    agent: "buyer_brain",
    simulated: true,
    countedInputTokens: 2000,
    ...overrides
  };
}

export async function tempDir(prefix = "fleqi-llm-"): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function writeKeyFile(dir: string, key = FAKE_KEY): Promise<string> {
  const path = join(dir, "llm-key.txt");
  await writeFile(path, `${key}\r\n`, "utf8");
  return path;
}

export interface SeenCall {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

export type Reply = { status: number; body?: unknown; headers?: Record<string, string>; text?: string } | Error;

/**
 * A fetch double routed by "METHOD /path". Each route has a queue of replies;
 * the last reply repeats. Unrouted requests fail the test loudly.
 */
export function mockFetch(routes: Record<string, Reply[]>) {
  const calls: SeenCall[] = [];
  const queues = new Map(Object.entries(routes).map(([k, v]) => [k, [...v]]));
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = {};
    new Headers(init?.headers as ConstructorParameters<typeof Headers>[0]).forEach((value, name) => {
      headers[name] = value;
    });
    const raw = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ method, path: url.pathname, headers, body: raw !== undefined ? JSON.parse(raw) : undefined });
    const route = `${method} ${url.pathname}`;
    const queue = queues.get(route);
    if (queue === undefined || queue.length === 0) {
      throw new Error(`unrouted test request ${route}`);
    }
    const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
    if (reply instanceof Error) throw reply;
    return new Response(reply.text ?? JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { "content-type": "application/json", "request-id": "req_test_0001", ...reply.headers }
    });
  };
  return { fetch: fetchImpl as typeof globalThis.fetch, calls };
}

export function messageBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "msg_test_1",
    type: "message",
    role: "assistant",
    model: MODEL.mid,
    content: [{ type: "text", text: '{"facts":["a"]}' }],
    stop_reason: "end_turn",
    stop_details: null,
    stop_sequence: null,
    container: null,
    diagnostics: null,
    usage: {
      input_tokens: 1000,
      output_tokens: 200,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      inference_geo: null,
      output_tokens_details: { thinking_tokens: 50 },
      server_tool_use: null,
      service_tier: "standard",
      speed: null
    },
    ...overrides
  };
}

export function apiError(status: number, type: string, headers: Record<string, string> = {}): Reply {
  return { status, headers, body: { type: "error", error: { type, message: "test error" }, request_id: "req_err_1" } };
}
