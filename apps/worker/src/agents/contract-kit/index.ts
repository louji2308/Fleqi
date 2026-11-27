import { describe, expect, it } from "vitest";
import {
  AGENT_OWN_STORE,
  CONTRACT_VERSION,
  RunResultSchema,
  TOOL_NAMES,
  TOOL_SPECS,
  agentsGrantedTool,
  type AgentName,
  type ContractResult,
  type GrantedToolName,
  type LlmCall,
  type RunId,
  type StoreName,
  type VerdictRecord
} from "@fleqi/domain";
import {
  PREFLIGHT_ERROR_CODES,
  type ContextSourcePort,
  type ContextSourceRequest,
  type OpenRunArgs,
  type PolicyGatePort,
  type PreflightRequest,
  type RunLedgerPort,
  type RunToken,
  type ToolGatewayPort,
  type UsageSink
} from "../ports/index.js";

/**
 * Adapter contract kit (agent-build-plan 8.6, DL-106). Each Track B adapter
 * calls the matching `describe...Contract` from its own vitest file with a
 * harness over its real implementation. Passing the kit is necessary, not
 * sufficient: the live and cloud gates need their own evidence.
 */

type Awaitable<T> = T | Promise<T>;

function expectError(result: ContractResult<unknown>, code: string): void {
  expect(result.ok, `expected ${code}`).toBe(false);
  if (!result.ok) {
    expect(result.error.code).toBe(code);
    expect(result.contract_version).toBe(CONTRACT_VERSION);
  }
}

/* ------------------------------------------------------------ Tool Gateway */

export interface GatewayContractHarness {
  gateway: ToolGatewayPort;
  /** A valid token of an open run for the agent: its grants and own store unless overridden. */
  token(agent: AgentName, overrides?: { tool_allowlist?: GrantedToolName[]; write_scopes?: StoreName[] }): Awaitable<RunToken>;
  /** A token the gateway must refuse (bad signature, expired or unknown). */
  invalidToken(): Awaitable<RunToken>;
  /** A token whose run is closed. */
  closedRunToken(agent: AgentName): Awaitable<RunToken>;
  /** Read calls over seeded data that includes holdout accounts. */
  reads: ReadonlyArray<{ agent: AgentName; tool: GrantedToolName; input: unknown }>;
  /** A valid write of the agent's own store. */
  write: { agent: AgentName; tool: GrantedToolName; input: unknown };
  /** IDs and labels of seeded holdout accounts; none may appear in any read output. */
  holdoutMarkers: readonly string[];
}

// The kit passes harness-supplied inputs through the typed port on purpose.
const anyCall = (gateway: ToolGatewayPort, token: RunToken, tool: GrantedToolName, input: unknown) =>
  (gateway.call as (t: RunToken, n: GrantedToolName, i: unknown) => Promise<ContractResult<unknown>>)(token, tool, input);

export function describeToolGatewayContract(name: string, harness: () => Awaitable<GatewayContractHarness>): void {
  describe(`ToolGatewayPort contract: ${name}`, () => {
    it("refuses an invalid token with E_TOKEN_INVALID", async () => {
      const h = await harness();
      expectError(await anyCall(h.gateway, await h.invalidToken(), h.write.tool, h.write.input), "E_TOKEN_INVALID");
      const read = h.reads[0];
      if (read !== undefined) expectError(await anyCall(h.gateway, await h.invalidToken(), read.tool, read.input), "E_TOKEN_INVALID");
    });

    it("refuses a closed run with E_RUN_CLOSED", async () => {
      const h = await harness();
      expectError(await anyCall(h.gateway, await h.closedRunToken(h.write.agent), h.write.tool, h.write.input), "E_RUN_CLOSED");
    });

    it("refuses a tool outside the allow-list or the static grants with E_TOOL_NOT_GRANTED", async () => {
      const h = await harness();
      const foreign = TOOL_NAMES.find((tool) => !agentsGrantedTool(tool).includes(h.write.agent));
      expect(foreign).toBeDefined();
      const token = await h.token(h.write.agent);
      expectError(await anyCall(h.gateway, token, foreign as GrantedToolName, {}), "E_TOOL_NOT_GRANTED");
      const widened = await h.token(h.write.agent, { tool_allowlist: [h.write.tool, foreign as GrantedToolName] });
      expectError(await anyCall(h.gateway, widened, foreign as GrantedToolName, {}), "E_TOOL_NOT_GRANTED");
      const narrowed = await h.token(h.write.agent, { tool_allowlist: TOOL_NAMES.filter((t) => t !== h.write.tool && agentsGrantedTool(t).includes(h.write.agent)) });
      expectError(await anyCall(h.gateway, narrowed, h.write.tool, h.write.input), "E_TOOL_NOT_GRANTED");
    });

    it("refuses a write outside AGENT_OWN_STORE with E_SCOPE_DENIED", async () => {
      const h = await harness();
      const own = AGENT_OWN_STORE[h.write.agent];
      expect(TOOL_SPECS[h.write.tool].store).toBe(own);
      expectError(await anyCall(h.gateway, await h.token(h.write.agent, { write_scopes: [] }), h.write.tool, h.write.input), "E_SCOPE_DENIED");
      const other = (Object.values(AGENT_OWN_STORE) as StoreName[]).find((store) => store !== own) as StoreName;
      expectError(await anyCall(h.gateway, await h.token(h.write.agent, { write_scopes: [other] }), h.write.tool, h.write.input), "E_SCOPE_DENIED");
    });

    it("refuses input that breaks the tool contract with E_VALIDATION", async () => {
      const h = await harness();
      expectError(await anyCall(h.gateway, await h.token(h.write.agent), h.write.tool, { unexpected: true }), "E_VALIDATION");
    });

    it("returns the first result for a repeated write on (run_id, tool, input_hash)", async () => {
      const h = await harness();
      const token = await h.token(h.write.agent);
      const first = await anyCall(h.gateway, token, h.write.tool, h.write.input);
      const second = await anyCall(h.gateway, token, h.write.tool, structuredClone(h.write.input));
      expect(first.ok).toBe(true);
      expect(second).toEqual(first);
      expect(TOOL_SPECS[h.write.tool].output.safeParse(first.ok ? first.value : undefined).success).toBe(true);
    });

    it("returns contract-valid read outputs that never carry a holdout account", async () => {
      const h = await harness();
      expect(h.reads.length).toBeGreaterThan(0);
      expect(h.holdoutMarkers.length).toBeGreaterThan(0);
      for (const read of h.reads) {
        const result = await anyCall(h.gateway, await h.token(read.agent), read.tool, read.input);
        expect(result.ok, `${read.tool} should succeed`).toBe(true);
        if (!result.ok) continue;
        expect(TOOL_SPECS[read.tool].output.safeParse(result.value).success).toBe(true);
        const text = JSON.stringify(result.value);
        for (const marker of h.holdoutMarkers) expect(text, `${read.tool} leaked a holdout marker`).not.toContain(marker);
      }
    });
  });
}

/* --------------------------------------------------------------- Run ledger */

export interface RunLedgerContractHarness {
  ledger: RunLedgerPort;
  newRun(): Awaitable<OpenRunArgs>;
}

const at = (n: number) => new Date(Date.parse("2026-11-27T12:00:00.000Z") + n).toISOString();

export function describeRunLedgerContract(name: string, harness: () => Awaitable<RunLedgerContractHarness>): void {
  describe(`RunLedgerPort contract: ${name}`, () => {
    it("opens, appends ordered steps and closes with a typed stop reason", async () => {
      const h = await harness();
      const run = await h.newRun();
      const opened = await h.ledger.openRun(run);
      expect(opened.ok).toBe(true);
      if (opened.ok) expect(opened.value.status).toBe("open");
      const appended = await h.ledger.appendStep({ run_id: run.run_id, step_index: 0, name: "gates", status: "ok", started_at: at(1), ended_at: at(2) });
      expect(appended.ok).toBe(true);
      const closed = await h.ledger.closeRun({ run_id: run.run_id, stop_reason: "completed", closed_at: at(3) });
      expect(closed.ok).toBe(true);
      if (closed.ok) {
        expect(RunResultSchema.safeParse(closed.value).success).toBe(true);
        expect(closed.value.steps.map((s) => s.name)).toEqual(["gates"]);
      }
    });

    it("refuses to append or close after close with E_RUN_CLOSED", async () => {
      const h = await harness();
      const run = await h.newRun();
      await h.ledger.openRun(run);
      await h.ledger.closeRun({ run_id: run.run_id, stop_reason: "refusal", closed_at: at(1) });
      expectError(await h.ledger.closeRun({ run_id: run.run_id, stop_reason: "completed", closed_at: at(2) }), "E_RUN_CLOSED");
      expectError(
        await h.ledger.appendStep({ run_id: run.run_id, step_index: 0, name: "late", status: "ok", started_at: at(3) }),
        "E_RUN_CLOSED"
      );
    });

    it("refuses to close as completed a run that holds a failed step", async () => {
      const h = await harness();
      const run = await h.newRun();
      await h.ledger.openRun(run);
      await h.ledger.appendStep({ run_id: run.run_id, step_index: 0, name: "llm.call", status: "failed", error_code: "E_REFUSAL", started_at: at(1) });
      const closed = await h.ledger.closeRun({ run_id: run.run_id, stop_reason: "completed", closed_at: at(2) });
      expect(closed.ok).toBe(false);
    });

    it("refuses a second open of the same run", async () => {
      const h = await harness();
      const run = await h.newRun();
      expect((await h.ledger.openRun(run)).ok).toBe(true);
      expect((await h.ledger.openRun(run)).ok).toBe(false);
    });
  });
}

/* --------------------------------------------------------------- Usage sink */

export interface UsageSinkContractHarness {
  sink: UsageSink;
  validCall(): LlmCall;
  validVerdict(): VerdictRecord;
}

export function describeUsageSinkContract(name: string, harness: () => Awaitable<UsageSinkContractHarness>): void {
  describe(`UsageSink contract: ${name}`, () => {
    it("records a valid llm_call and refuses negative usage", async () => {
      const h = await harness();
      const call = h.validCall();
      expect((await h.sink.recordLlmCall(call)).ok).toBe(true);
      const bad = { ...call, usage: { ...call.usage, input_tokens: -1 } };
      expectError(await h.sink.recordLlmCall(bad), "E_VALIDATION");
    });

    it("records a verdict with independence fields and refuses a reviewer equal to the writer (INV-15)", async () => {
      const h = await harness();
      const verdict = h.validVerdict();
      expect((await h.sink.recordVerdict(verdict, { run_id: h.validCall().run_id })).ok).toBe(true);
      const same = { ...verdict, reviewer_model_id: verdict.writer_model_id };
      expectError(await h.sink.recordVerdict(same, { run_id: h.validCall().run_id as RunId }), "E_VALIDATION");
    });
  });
}

/* -------------------------------------------------------------- Policy gate */

export interface PolicyGateContractHarness {
  gate: PolicyGatePort;
  /** Requests the adapter's seeded state clears. */
  cleared: readonly PreflightRequest[];
  /** Requests the adapter's seeded state refuses (entitlement, budget, Critic). */
  refused: readonly PreflightRequest[];
}

export function describePolicyGateContract(name: string, harness: () => Awaitable<PolicyGateContractHarness>): void {
  describe(`PolicyGatePort contract: ${name}`, () => {
    it("clears permitted runs and refuses others with a typed gate error only", async () => {
      const h = await harness();
      expect(h.cleared.length).toBeGreaterThan(0);
      expect(h.refused.length).toBeGreaterThan(0);
      for (const request of h.cleared) expect((await h.gate.preflight(request)).ok).toBe(true);
      for (const request of h.refused) {
        const result = await h.gate.preflight(request);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(PREFLIGHT_ERROR_CODES as readonly string[]).toContain(result.error.code);
      }
    });
  });
}

/* ----------------------------------------------------------- Context source */

export interface ContextSourceContractHarness {
  source: ContextSourcePort;
  token(agent: AgentName): Awaitable<RunToken>;
  invalidToken(): Awaitable<RunToken>;
  requests: ReadonlyArray<{ agent: AgentName; request: ContextSourceRequest }>;
  holdoutMarkers: readonly string[];
}

export function describeContextSourceContract(name: string, harness: () => Awaitable<ContextSourceContractHarness>): void {
  describe(`ContextSourcePort contract: ${name}`, () => {
    it("refuses an invalid token with E_TOKEN_INVALID", async () => {
      const h = await harness();
      const first = h.requests[0];
      expect(first).toBeDefined();
      if (first !== undefined) expectError(await h.source.read(await h.invalidToken(), first.request), "E_TOKEN_INVALID");
    });

    it("returns non-empty text that never carries a holdout account", async () => {
      const h = await harness();
      for (const { agent, request } of h.requests) {
        const result = await h.source.read(await h.token(agent), request);
        expect(result.ok, request.name).toBe(true);
        if (!result.ok) continue;
        expect(result.value.text.length).toBeGreaterThan(0);
        const text = JSON.stringify(result.value);
        for (const marker of h.holdoutMarkers) expect(text).not.toContain(marker);
      }
    });
  });
}
