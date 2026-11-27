import {
  AGENT_OWN_STORE,
  AGENT_TOOL_GRANTS,
  AgentRunSchema,
  CONTRACT_VERSION,
  LlmCallSchema,
  RunResultSchema,
  RunStepSchema,
  RunTokenClaimsSchema,
  TOOL_SPECS,
  VerdictRecordSchema,
  agentsGrantedTool,
  type AgentName,
  type AgentRun,
  type ContractError,
  type ContractResult,
  type GrantedToolName,
  type LlmCall,
  type RunId,
  type RunResult,
  type RunStep,
  type RunStopReason,
  type RunTokenClaims,
  type StoreName,
  type ToolInput,
  type ToolOutput,
  type VerdictRecord
} from "@fleqi/domain";
import { err, fail, ok, toolInputHash } from "../runtime/errors.js";
import type {
  Clock,
  ContextSourcePort,
  ContextSourceRequest,
  ContextSourceResult,
  IdSource,
  OpenRunArgs,
  PolicyGatePort,
  PreflightRequest,
  RunLedgerPort,
  RunStepDetail,
  RunToken,
  ToolGatewayPort,
  UsageSink
} from "../ports/index.js";

/**
 * TEST-ONLY in-memory doubles of the agent runtime ports (agent-build-plan
 * 8.6, DL-106). Exported from `@fleqi/worker/agents/testing` only and never
 * wired into a runtime profile. A double's result cannot close a cloud or live
 * gate. Every double carries `testOnly: true`.
 */
export const TEST_ONLY_LABEL = "test-only in-memory double" as const;

export class FixedClock implements Clock {
  readonly testOnly = true;
  private ms: number;
  readonly sleeps: number[] = [];
  constructor(start = "2026-11-27T12:00:00.000Z") {
    this.ms = Date.parse(start);
  }
  now(): Date {
    this.ms += 1;
    return new Date(this.ms);
  }
  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    this.ms += ms;
  }
}

export class SequentialIds implements IdSource {
  readonly testOnly = true;
  private n = 0;
  constructor(private readonly prefix = "00000000") {}
  uuid(): string {
    this.n += 1;
    return `${this.prefix}-0000-4000-8000-${this.n.toString(16).padStart(12, "0")}`;
  }
}

/* -------------------------------------------------------------------------- */
/* Tool Gateway                                                                */
/* -------------------------------------------------------------------------- */

export type ReadFixture<N extends GrantedToolName> = (
  input: ToolInput<N>,
  claims: RunTokenClaims
) => unknown | { error: ContractError };

export type ReadFixtures = { [N in GrantedToolName]?: ReadFixture<N> };

export interface WriteRecord {
  run_id: string;
  tool: GrantedToolName;
  store: StoreName;
  input: unknown;
  input_hash: string;
  output: unknown;
}

export interface InMemoryGatewayOptions {
  ids?: IdSource;
  clock?: Clock;
  reads?: ReadFixtures;
  /** Lead IDs in the holdout: filtered out of every read, and refused as write targets. */
  holdoutLeadIds?: readonly string[];
  /** Return an error to reject a write (for example a card that fails a code rule). */
  rejectWrite?: (tool: GrantedToolName, input: unknown, attempt: number) => ContractError | undefined;
}

const PROTECTED_GATEWAY = "the gateway refused the call; nothing was read or written";

export class InMemoryToolGateway implements ToolGatewayPort {
  readonly testOnly = true;
  readonly writes: WriteRecord[] = [];
  readonly calls: Array<{ tool: GrantedToolName; run_id: string; outcome: "ok" | "denied" | "error"; error_code?: string }> = [];
  private readonly tokens = new Map<string, RunTokenClaims>();
  private readonly closedRuns = new Set<string>();
  private readonly idempotent = new Map<string, unknown>();
  private readonly attempts = new Map<GrantedToolName, number>();
  private readonly ids: IdSource;
  private readonly clock: Clock;
  reads: ReadFixtures;
  private readonly holdout: Set<string>;
  private readonly rejectWrite: InMemoryGatewayOptions["rejectWrite"];

  constructor(options: InMemoryGatewayOptions = {}) {
    this.ids = options.ids ?? new SequentialIds("00000000");
    this.clock = options.clock ?? new FixedClock();
    this.reads = options.reads ?? {};
    this.holdout = new Set(options.holdoutLeadIds ?? []);
    this.rejectWrite = options.rejectWrite;
  }

  /** Mint a token the way the Workflow Engine would: allow-list from the grants, own store only. */
  mint(args: {
    agent: AgentName;
    run_id?: string;
    workspace_id?: string;
    mission_id?: string;
    tool_allowlist?: GrantedToolName[];
    write_scopes?: StoreName[];
    exp?: number;
  }): RunToken {
    const grants = AGENT_TOOL_GRANTS[args.agent];
    const claims = RunTokenClaimsSchema.parse({
      iss: "fleqi-workflow-engine",
      sub: args.run_id ?? this.ids.uuid(),
      aud: "tool-gateway",
      workspace_id: args.workspace_id ?? "11111111-1111-4111-8111-111111111111",
      agent: args.agent,
      tool_allowlist: args.tool_allowlist ?? [...grants.reads, ...grants.writes],
      write_scopes: args.write_scopes ?? [AGENT_OWN_STORE[args.agent]],
      ...(args.mission_id === undefined ? {} : { mission_id: args.mission_id }),
      exp: args.exp ?? Math.floor(Date.parse("2030-01-01T00:00:00Z") / 1000),
      jti: `jti-${this.ids.uuid()}`,
      kid: "test-kid"
    });
    const value = `test-token-${this.ids.uuid()}`;
    this.tokens.set(value, claims);
    return { value, claims };
  }

  closeRun(runId: string): void {
    this.closedRuns.add(runId);
  }

  writesFor(tool: GrantedToolName): WriteRecord[] {
    return this.writes.filter((w) => w.tool === tool);
  }

  private deny<T>(tool: GrantedToolName, runId: string, error: ContractError): ContractResult<T> {
    this.calls.push({ tool, run_id: runId, outcome: "denied", error_code: error.code });
    return fail(error);
  }

  async call<N extends GrantedToolName>(token: RunToken, tool: N, input: ToolInput<N>): Promise<ContractResult<ToolOutput<N>>> {
    const claims = this.tokens.get(token.value);
    const runId = claims?.sub ?? "unknown";
    if (claims === undefined || claims.exp * 1000 < this.clock.now().getTime()) {
      return this.deny(tool, runId, err("E_TOKEN_INVALID", "run token is not valid", PROTECTED_GATEWAY, "gateway"));
    }
    if (this.closedRuns.has(claims.sub)) {
      return this.deny(tool, runId, err("E_RUN_CLOSED", "run is closed", PROTECTED_GATEWAY, claims.sub));
    }
    const spec = TOOL_SPECS[tool];
    if (spec === undefined || !claims.tool_allowlist.includes(tool) || !agentsGrantedTool(tool).includes(claims.agent)) {
      return this.deny(tool, runId, err("E_TOOL_NOT_GRANTED", "tool is not granted to this run", PROTECTED_GATEWAY, claims.sub));
    }
    if (spec.kind === "write" && (!claims.write_scopes.includes(spec.store) || spec.store !== AGENT_OWN_STORE[claims.agent])) {
      return this.deny(tool, runId, err("E_SCOPE_DENIED", "write target is outside the run's write scope", PROTECTED_GATEWAY, claims.sub));
    }
    const parsed = spec.input.safeParse(input);
    if (!parsed.success) {
      return this.deny(
        tool,
        runId,
        err(
          "E_VALIDATION",
          "tool input does not match its contract",
          PROTECTED_GATEWAY,
          claims.sub,
          parsed.error.issues.map((i) => ({ path: i.path.join(".") || "<root>", message: i.message }))
        )
      );
    }
    return spec.kind === "read" ? this.read(tool, input, claims) : this.write(tool, input, claims);
  }

  private read<N extends GrantedToolName>(tool: N, input: ToolInput<N>, claims: RunTokenClaims): ContractResult<ToolOutput<N>> {
    const fixture = this.reads[tool] as ReadFixture<N> | undefined;
    if (fixture === undefined) {
      return this.deny(tool, claims.sub, err("E_STATE_CONFLICT", `no ${tool} record for this input`, PROTECTED_GATEWAY, claims.sub));
    }
    const raw = fixture(input, claims);
    if (typeof raw === "object" && raw !== null && "error" in raw) {
      const error = (raw as { error: ContractError }).error;
      this.calls.push({ tool, run_id: claims.sub, outcome: "error", error_code: error.code });
      return fail(error);
    }
    const filtered = this.withoutHoldout(raw);
    const out = TOOL_SPECS[tool].output.safeParse(filtered);
    if (!out.success) {
      return this.deny(tool, claims.sub, err("E_VALIDATION", `fixture for ${tool} does not match the output contract`, PROTECTED_GATEWAY, claims.sub));
    }
    this.calls.push({ tool, run_id: claims.sub, outcome: "ok" });
    return ok(out.data as ToolOutput<N>);
  }

  private withoutHoldout(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value
        .filter((v) => !(typeof v === "object" && v !== null && this.holdout.has(String((v as { lead_id?: unknown }).lead_id))))
        .map((v) => this.withoutHoldout(v));
    }
    if (typeof value === "object" && value !== null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = this.withoutHoldout(v);
      if (Array.isArray((value as { items?: unknown }).items) && typeof (value as { total?: unknown }).total === "number") {
        out.total = (out.items as unknown[]).length;
      }
      return out;
    }
    return value;
  }

  private write<N extends GrantedToolName>(tool: N, input: ToolInput<N>, claims: RunTokenClaims): ContractResult<ToolOutput<N>> {
    const inputHash = toolInputHash(input);
    const key = `${claims.sub}|${tool}|${inputHash}`;
    const first = this.idempotent.get(key);
    if (first !== undefined) {
      this.calls.push({ tool, run_id: claims.sub, outcome: "ok" });
      return ok(first as ToolOutput<N>);
    }
    const leadId = (input as { lead_id?: unknown }).lead_id;
    if (typeof leadId === "string" && this.holdout.has(leadId)) {
      return this.deny(tool, claims.sub, err("E_HOLDOUT_PROTECTED", "write targets a holdout account", PROTECTED_GATEWAY, claims.sub));
    }
    const attempt = (this.attempts.get(tool) ?? 0) + 1;
    this.attempts.set(tool, attempt);
    const rejected = this.rejectWrite?.(tool, input, attempt);
    if (rejected !== undefined) {
      this.calls.push({ tool, run_id: claims.sub, outcome: "error", error_code: rejected.code });
      return fail(rejected);
    }
    const output = TOOL_SPECS[tool].output.parse(this.writeOutput(tool, input));
    this.idempotent.set(key, output);
    this.writes.push({ run_id: claims.sub, tool, store: TOOL_SPECS[tool].store, input, input_hash: inputHash, output });
    this.calls.push({ tool, run_id: claims.sub, outcome: "ok" });
    return ok(output as ToolOutput<N>);
  }

  private writeOutput(tool: GrantedToolName, input: unknown): unknown {
    const id = () => this.ids.uuid();
    const i = input as Record<string, unknown>;
    switch (tool) {
      case "propose_fact":
        return { fact_id: id(), fact_version_id: id(), state: "inferred" };
      case "request_confirmation":
        return { confirmation_request_id: id() };
      case "add_proof_item":
        return { proof_item_id: id() };
      case "tag_text":
        return { tag_count: (i.tags as unknown[]).length };
      case "commit_version":
        return { brain_version_id: id() };
      case "propose_query":
        return { query_proposal_id: id(), state: "proposed" };
      case "write_finding":
        return { finding_id: id() };
      case "write_evidence_card":
        return { evidence_card_id: id() };
      case "write_value_numbers":
        return { count: (i.values as unknown[]).length };
      case "raise_data_issue":
        return { data_issue_id: id() };
      case "create_mission_card":
        return { mission_card_id: id(), mission_id: id(), status: "proposed" };
      case "write_library_entry":
        return { library_entry_id: id() };
      case "flag_mission":
        return { flag_id: id() };
      case "update_ledger":
        return { lead_step_id: id() };
      case "schedule_step":
        return { lead_step_id: id(), state: "scheduled" };
      case "create_owner_task":
        return { owner_task_id: id() };
      case "set_outcome":
        return { ok: true };
      case "tag_for_brain":
        return { tag_count: (i.objection_keys as unknown[]).length };
      case "write_template":
        return { template_version_id: id() };
      case "write_free_line":
        return { draft_free_line_id: id() };
      case "write_claim_ledger":
        return { claim_ledger_entry_ids: (i.entries as unknown[]).map(() => id()) };
      case "create_brief":
        return { brief_id: id() };
      case "create_pack":
        return { pack_id: id() };
      case "draft_answer":
        return { suggested_answer_id: id() };
      case "submit_verdict":
        return { verdict_id: id() };
      default:
        throw new Error(`no write output for ${tool}`);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Run ledger                                                                  */
/* -------------------------------------------------------------------------- */

export class InMemoryRunLedger implements RunLedgerPort {
  readonly testOnly = true;
  readonly runs = new Map<string, AgentRun>();
  readonly steps = new Map<string, Array<{ step: RunStep; detail?: RunStepDetail }>>();

  async openRun(args: OpenRunArgs): Promise<ContractResult<AgentRun>> {
    if (this.runs.has(args.run_id)) {
      return fail(err("E_STATE_CONFLICT", "run already exists", "the existing run is unchanged", args.run_id));
    }
    const run = AgentRunSchema.safeParse({ contract_version: CONTRACT_VERSION, ...args, status: "open" });
    if (!run.success) return fail(err("E_VALIDATION", "agent run does not match its contract", "no run was opened", args.run_id));
    this.runs.set(args.run_id, run.data);
    this.steps.set(args.run_id, []);
    return ok(run.data);
  }

  async appendStep(step: RunStep, detail?: RunStepDetail): Promise<ContractResult<RunStep>> {
    const run = this.runs.get(step.run_id);
    if (run === undefined || run.status !== "open") {
      return fail(err("E_RUN_CLOSED", "run is not open", "no step was appended", step.run_id));
    }
    const list = this.steps.get(step.run_id) ?? [];
    const parsed = RunStepSchema.safeParse(step);
    if (!parsed.success || step.step_index !== list.length) {
      return fail(err("E_VALIDATION", "run step does not match its contract or order", "no step was appended", step.run_id));
    }
    list.push({ step: parsed.data, ...(detail === undefined ? {} : { detail }) });
    return ok(parsed.data);
  }

  async closeRun(args: { run_id: RunId; stop_reason: RunStopReason; closed_at: string }): Promise<ContractResult<RunResult>> {
    const run = this.runs.get(args.run_id);
    if (run === undefined || run.status !== "open") {
      return fail(err("E_RUN_CLOSED", "run is not open", "the run record is unchanged", args.run_id));
    }
    const result = RunResultSchema.safeParse({
      contract_version: CONTRACT_VERSION,
      run_id: args.run_id,
      status: "closed",
      stop_reason: args.stop_reason,
      steps: (this.steps.get(args.run_id) ?? []).map((s) => s.step),
      closed_at: args.closed_at
    });
    if (!result.success) {
      return fail(
        err(
          "E_VALIDATION",
          "run result does not match its contract",
          "the run stays open for inspection",
          args.run_id,
          result.error.issues.map((i) => ({ path: i.path.join(".") || "<root>", message: i.message }))
        )
      );
    }
    this.runs.set(args.run_id, { ...run, status: "closed", stop_reason: args.stop_reason, closed_at: args.closed_at });
    return ok(result.data);
  }

  stepNames(runId: string): string[] {
    return (this.steps.get(runId) ?? []).map((s) => s.step.name);
  }
}

/* -------------------------------------------------------------------------- */
/* Policy gate, usage sink, context source                                     */
/* -------------------------------------------------------------------------- */

export class InMemoryPolicyGate implements PolicyGatePort {
  readonly testOnly = true;
  readonly requests: PreflightRequest[] = [];
  constructor(public deny?: (request: PreflightRequest) => ContractError | undefined) {}
  async preflight(request: PreflightRequest): Promise<ContractResult<{ cleared: true }>> {
    this.requests.push(request);
    const denied = this.deny?.(request);
    return denied === undefined ? ok({ cleared: true as const }) : fail(denied);
  }
}

export class InMemoryUsageSink implements UsageSink {
  readonly testOnly = true;
  readonly llmCalls: LlmCall[] = [];
  readonly verdicts: Array<{ record: VerdictRecord; run_id: string }> = [];
  async recordLlmCall(call: LlmCall): Promise<ContractResult<LlmCall>> {
    const parsed = LlmCallSchema.safeParse(call);
    if (!parsed.success) return fail(err("E_VALIDATION", "llm call record does not match its contract", "nothing was recorded", call.run_id ?? "usage"));
    this.llmCalls.push(parsed.data);
    return ok(parsed.data);
  }
  async recordVerdict(record: VerdictRecord, meta: { run_id: RunId }): Promise<ContractResult<VerdictRecord>> {
    const parsed = VerdictRecordSchema.safeParse(record);
    if (!parsed.success) return fail(err("E_VALIDATION", "verdict record does not match its contract", "nothing was recorded", meta.run_id));
    this.verdicts.push({ record: parsed.data, run_id: meta.run_id });
    return ok(parsed.data);
  }
}

export type ContextFixture = (request: ContextSourceRequest) => ContextSourceResult | { error: ContractError };

export class InMemoryContextSource implements ContextSourcePort {
  readonly testOnly = true;
  readonly requests: ContextSourceRequest[] = [];
  constructor(
    public fixtures: Record<string, ContextFixture> = {},
    private readonly validTokens?: (token: RunToken) => boolean
  ) {}
  async read(token: RunToken, request: ContextSourceRequest): Promise<ContractResult<ContextSourceResult>> {
    this.requests.push(request);
    if (this.validTokens !== undefined && !this.validTokens(token)) {
      return fail(err("E_TOKEN_INVALID", "run token is not valid", "no context was read", "context"));
    }
    const fixture = this.fixtures[request.name];
    if (fixture === undefined) return fail(err("E_STATE_CONFLICT", `no context ${request.name}`, "no context was read", "context"));
    const value = fixture(request);
    return "error" in value ? fail(value.error) : ok(value);
  }
}
