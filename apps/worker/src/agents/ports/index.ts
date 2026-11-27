import type {
  AgentName,
  AgentRun,
  ContractResult,
  GrantedToolName,
  LlmCall,
  LlmMode,
  MissionId,
  PromptRef,
  RunId,
  RunResult,
  RunStep,
  RunStopReason,
  RunTokenClaims,
  RunTrigger,
  ToolInput,
  ToolOutput,
  VerdictRecord,
  WorkspaceId
} from "@fleqi/domain";
import type { LlmAlias } from "@fleqi/llm";
import type { AllowedIds, UntrustedSource } from "@fleqi/prompts";

/**
 * Ports handed to Track B (agent-build-plan 8.6). The agent runtime depends on
 * these interfaces only; Track B supplies the real adapters and each adapter
 * must pass the matching suite in `../contract-kit`.
 */

/**
 * A run token as the Workflow Engine minted it (ARCH 6.3). `value` is the
 * signed token the gateway verifies; `claims` is its decoded body, which the
 * runtime reads for run, workspace, agent and mission IDs. The runtime never
 * trusts the claims for access: every check happens at the gateway.
 */
export interface RunToken {
  readonly value: string;
  readonly claims: RunTokenClaims;
}

/**
 * Tool Gateway (CMP-02). Rejections: `E_TOKEN_INVALID`, `E_RUN_CLOSED`,
 * `E_TOOL_NOT_GRANTED`, `E_SCOPE_DENIED`, `E_VALIDATION`. Writes are
 * idempotent on `(run_id, tool, toolInputHash(input))`: a repeated call
 * returns the first result. Read outputs never carry a holdout account.
 */
export interface ToolGatewayPort {
  call<N extends GrantedToolName>(token: RunToken, tool: N, input: ToolInput<N>): Promise<ContractResult<ToolOutput<N>>>;
}

export interface OpenRunArgs {
  run_id: RunId;
  workspace_id: WorkspaceId;
  mission_id?: MissionId;
  agent: AgentName;
  trigger: RunTrigger;
  jti: string;
  build_id: string;
  started_at: string;
}

/** Extra facts kept with a run step; the step itself is the domain `RunStep`. */
export interface RunStepDetail {
  tool?: GrantedToolName;
  input_hash?: string;
  receipt_id?: string;
  llm_request_id?: string;
  note?: string;
}

/** `results.agent_run` and `results.run_step` (ARCH 6.2). Closing twice or appending after close is `E_RUN_CLOSED`. */
export interface RunLedgerPort {
  openRun(args: OpenRunArgs): Promise<ContractResult<AgentRun>>;
  appendStep(step: RunStep, detail?: RunStepDetail): Promise<ContractResult<RunStep>>;
  closeRun(args: { run_id: RunId; stop_reason: RunStopReason; closed_at: string }): Promise<ContractResult<RunResult>>;
}

export interface PreflightRequest {
  agent: AgentName;
  workspace_id: WorkspaceId;
  mission_id?: MissionId;
  prompt_ref: PromptRef;
  alias: LlmAlias;
  mode: LlmMode;
}

/** The only failure codes a gate may return (agent-build-plan 8.1 step 1). */
export const PREFLIGHT_ERROR_CODES = [
  "E_PLAN_ENTITLEMENT",
  "E_AI_BUDGET_EXHAUSTED",
  "E_BUDGET_EXCEEDED",
  "E_CRITIC_UNAVAILABLE"
] as const;

/** Policy Engine gates: entitlement, AI budget and spend ceiling, Critic availability. */
export interface PolicyGatePort {
  preflight(request: PreflightRequest): Promise<ContractResult<{ cleared: true }>>;
}

/** `results.llm_call` rows and stored verdict records with handler-set independence fields (INV-15). */
export interface UsageSink {
  recordLlmCall(call: LlmCall): Promise<ContractResult<LlmCall>>;
  recordVerdict(record: VerdictRecord, meta: { run_id: RunId }): Promise<ContractResult<VerdictRecord>>;
}

export interface Clock {
  now(): Date;
  /** Used only between Batch polls. */
  sleep(ms: number): Promise<void>;
}

export interface IdSource {
  /** A new RFC 4122 UUID. */
  uuid(): string;
}

export interface ContextSourceRequest {
  /** Code-side context name, for example `section_current_version` or `metric_contract`. */
  name: string;
  /** IDs only (INV-34). */
  refs: Readonly<Record<string, string>>;
}

export interface ContextSourceResult {
  /** Text placed in the prompt. Customer-authored text sets `untrusted`. */
  text: string;
  untrusted?: UntrustedSource;
  /** IDs the model may select because code put them in context (INV-10). */
  ids?: AllowedIds;
  /** Structured data for code checks (for example the Critic code stage); never rendered as is. */
  data?: unknown;
}

/**
 * Code-side context that is not a model tool (definition source `assembler`):
 * the current Brain section version, the confirmed metric contract, the
 * confirmed mission card, Critic code-stage facts. Read under the run token.
 */
export interface ContextSourcePort {
  read(token: RunToken, request: ContextSourceRequest): Promise<ContractResult<ContextSourceResult>>;
}
