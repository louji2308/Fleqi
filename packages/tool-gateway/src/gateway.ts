import { randomUUID } from "node:crypto";
import {
  AGENT_OWN_STORE,
  CONTRACT_VERSION,
  TOOL_SPECS,
  agentsGrantedTool,
  validateContract,
  type ContractResult,
  type GrantedToolName,
  type RunId,
  type RunTokenClaims,
  type ToolCall,
  type ToolCallId,
  type ToolInput,
  type ToolOutput,
  type ValidationIssue
} from "@fleqi/domain";
import { fail, inputHash, stable } from "./errors.js";
import { verifyRunToken, type TokenKeys } from "./token.js";

/**
 * The gateway side of the run-token contract (ARCH 6.3). Declared here rather
 * than imported from the worker deployable: the gateway is a library, and a
 * deployable must not be in its type graph (the shapes are identical, and the
 * contract kit proves interop).
 */
export interface RunToken {
  readonly value: string;
  readonly claims: RunTokenClaims;
}

export interface ToolGatewayPort {
  call<N extends GrantedToolName>(token: RunToken, tool: N, input: ToolInput<N>): Promise<ContractResult<ToolOutput<N>>>;
}

/** Tool execution is injected: the gateway is the authorisation boundary, the store is replaceable. */
export interface ToolExecutionContext {
  readonly claims: RunTokenClaims;
  readonly tool: GrantedToolName;
  /** Already validated against `TOOL_SPECS[tool].input`. */
  readonly input: unknown;
}

export interface ToolExecutor {
  execute(context: ToolExecutionContext): Promise<ContractResult<unknown>>;
}

/** Receipts carry IDs and hashes only, never input or output values. */
export interface ReceiptSink {
  record(call: ToolCall): void | Promise<void>;
}

export interface ToolGatewayDeps {
  readonly keys: TokenKeys;
  readonly now: () => Date;
  readonly isRunClosed: (runId: RunId) => boolean;
  readonly executor: ToolExecutor;
  readonly receiptSink?: ReceiptSink;
  /** Any string containing one of these labels is refused in an output. */
  readonly holdoutMarkers?: readonly string[];
}

const containsMarker = (value: unknown, markers: readonly string[]): boolean =>
  markers.length > 0 && markers.some((marker) => JSON.stringify(value).includes(marker));

export function createToolGateway(deps: ToolGatewayDeps): ToolGatewayPort {
  const writes = new Map<string, ContractResult<unknown>>();
  const markers = deps.holdoutMarkers ?? [];

  async function call<N extends GrantedToolName>(
    token: RunToken,
    tool: N,
    input: ToolInput<N>
  ): Promise<ContractResult<ToolOutput<N>>> {
    const start = deps.now().getTime();
    const verified = verifyRunToken(token, deps.keys, deps.now());
    if (!verified.ok) return fail("E_TOKEN_INVALID", verified.reason, "No tool ran on an unverified token", "tool.token");

    const claims = verified.claims;
    const spec = TOOL_SPECS[tool];
    const deny = (code: "E_RUN_CLOSED" | "E_TOOL_NOT_GRANTED" | "E_SCOPE_DENIED" | "E_VALIDATION" | "E_HOLDOUT_PROTECTED", what: string, protectedText: string, referenceId: string, issues?: ValidationIssue[]) =>
      fail(code, what, protectedText, referenceId, { issues });

    if (deps.isRunClosed(claims.sub)) return deny("E_RUN_CLOSED", "The run is closed", "No tool ran after run close", "tool.run");
    if (!agentsGrantedTool(tool).includes(claims.agent)) {
      return deny("E_TOOL_NOT_GRANTED", `Agent ${claims.agent} has no static grant for ${tool}`, "The frozen grant matrix was enforced", "tool.grant");
    }
    if (!claims.tool_allowlist.includes(tool)) {
      return deny("E_TOOL_NOT_GRANTED", `${tool} is outside this run's token allow-list`, "The per-run allow-list was enforced", "tool.allowlist");
    }

    const parsedInput = validateContract(spec.input, input, `tool.input.${tool}`);
    if (!parsedInput.ok) return fail("E_VALIDATION", parsedInput.error.what_failed, parsedInput.error.what_was_protected, parsedInput.error.reference_id, { issues: parsedInput.error.issues });

    if (spec.kind === "write") {
      const own = AGENT_OWN_STORE[claims.agent];
      if (spec.store !== own || !claims.write_scopes.includes(spec.store)) {
        return deny("E_SCOPE_DENIED", `${claims.agent} may not write ${spec.store}`, "The agent own-store write scope was enforced", "tool.scope");
      }
    }

    const digest = inputHash(parsedInput.value);
    if (spec.kind === "write") {
      const cached = writes.get(`${claims.sub}|${tool}|${digest}`);
      if (cached !== undefined) return cached as ContractResult<ToolOutput<N>>;
    }

    const executed = await deps.executor.execute({ claims, tool, input: parsedInput.value });
    if (!executed.ok) return executed as ContractResult<ToolOutput<N>>;

    const parsedOutput = validateContract(spec.output, executed.value, `tool.output.${tool}`);
    if (!parsedOutput.ok) return fail("E_VALIDATION", parsedOutput.error.what_failed, parsedOutput.error.what_was_protected, parsedOutput.error.reference_id, { issues: parsedOutput.error.issues });
    if (containsMarker(parsedOutput.value, markers)) {
      return deny("E_HOLDOUT_PROTECTED", `${tool} output carried a holdout marker`, "No holdout account left the gateway", "tool.holdout");
    }

    const result: ContractResult<ToolOutput<N>> = {
      ok: true,
      contract_version: CONTRACT_VERSION,
      value: parsedOutput.value as ToolOutput<N>
    };
    if (spec.kind === "write") writes.set(`${claims.sub}|${tool}|${digest}`, result as ContractResult<unknown>);

    if (deps.receiptSink !== undefined) {
      const rows = (parsedOutput.value as { items?: unknown[] }).items?.length ?? 0;
      const callReceipt: ToolCall = {
        contract_version: CONTRACT_VERSION,
        tool_call_id: randomUUID() as ToolCallId,
        workspace_id: claims.workspace_id,
        run_id: claims.sub,
        tool,
        input_hash: digest,
        row_count: rows,
        outcome: "ok",
        latency_ms: Math.max(0, deps.now().getTime() - start),
        called_at: deps.now().toISOString()
      };
      await deps.receiptSink.record(callReceipt);
    }
    return result;
  }

  return { call };
}
