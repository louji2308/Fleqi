import type { z } from "zod";
import type {
  AgentName,
  ContractError,
  ContractResult,
  GrantedToolName,
  LlmMode,
  PromptRef,
  RunId,
  RunStopReason,
  ToolInput,
  ToolOutput,
  ValidationIssue,
  VerdictRecord
} from "@fleqi/domain";
import type { LlmAlias, Registry } from "@fleqi/llm";
import type { AllowedIds, ContextSection, IdKind, JsonSchema, PromptId, RenderPart } from "@fleqi/prompts";
import type { DraftReviewState } from "@fleqi/critic-prompts";
import type { ContextSourceResult, RunToken } from "../ports/index.js";

/**
 * Per-prompt handler contract: what the runtime asks of each agent. A handler
 * assembles context through the run's read helpers, validates model output
 * and maps it to gateway writes. It never calls a model and never starts a run.
 */

export interface ReadOptions {
  /** A not-found style failure renders as "none" instead of stopping the run. */
  allowMissing?: boolean;
  /** Add the output's IDs to the run allow-list (default true). */
  collect?: boolean;
}

export interface AssembleContext<I> {
  readonly inputs: I;
  readonly token: RunToken;
  readonly simulated: boolean;
  readonly mode: LlmMode;
  read<N extends GrantedToolName>(tool: N, input: ToolInput<N>, options?: ReadOptions): Promise<ContractResult<ToolOutput<N> | null>>;
  /** Like `read`, with the gateway receipt of the read, so a context block can show it to the model. */
  readReceipted<N extends GrantedToolName>(
    tool: N,
    input: ToolInput<N>,
    options?: ReadOptions
  ): Promise<ContractResult<{ value: ToolOutput<N>; receipt_id: string } | null>>;
  source(name: string, refs?: Readonly<Record<string, string>>): Promise<ContractResult<ContextSourceResult>>;
  allow(kind: IdKind, ids: readonly string[]): void;
  /** Replace a kind's allow-list (narrow to the run's single item). */
  restrict(kind: IdKind, ids: readonly string[]): void;
}

export interface Assembled<S> {
  sections: ContextSection[];
  item: RenderPart[];
  topRankedFindingId?: string;
  state: S;
}

export interface ValidateContext<I, S> {
  inputs: I;
  state: S;
  allowedIds: AllowedIds;
  topRankedFindingId?: string;
}

export interface ModelIdentity {
  alias: LlmAlias;
  modelId: string;
}

export interface WriteContext<I, S> {
  readonly inputs: I;
  readonly state: S;
  readonly token: RunToken;
  readonly runId: RunId;
  readonly simulated: boolean;
  readonly promptRef: PromptRef;
  /** The model that produced the output, or null for a code-stage short circuit. */
  readonly model: ModelIdentity | null;
  /** The alias the run resolved, even when no model was called. */
  readonly alias: LlmAlias;
  readonly registry: Registry;
  now(): string;
  uuid(): string;
  write<N extends GrantedToolName>(tool: N, input: ToolInput<N>): Promise<ContractResult<ToolOutput<N>>>;
  recordVerdict(record: VerdictRecord): Promise<ContractResult<VerdictRecord>>;
}

export type WriteOutcome =
  | {
      kind: "done";
      /** Defaults: completed / completed. */
      status?: "completed" | "handoff";
      stop_reason?: RunStopReason;
      note?: string;
      review_state?: DraftReviewState;
      /** IDs created by the writes, returned to the Workflow Engine (IDs only, INV-34). */
      ids?: Record<string, string | string[]>;
    }
  | { kind: "retry_model"; issues: ValidationIssue[] }
  | { kind: "failed"; error: ContractError };

export interface ShortCircuit<I, S> {
  /** Why no model call is needed (code stage decided, data issue raised, ...). */
  reason: string;
  /** The decision the run returns as its output (the Critic's code-stage verdict). */
  output?: unknown;
  write(ctx: WriteContext<I, S>): Promise<WriteOutcome>;
}

export interface AgentHandler<I, S, O> {
  promptId: PromptId;
  agent: AgentName;
  /** IDs and code-set flags only (INV-34). */
  inputs: z.ZodType<I, z.ZodTypeDef, unknown>;
  /** Routing rule (CF-10, CF-16, Critic route). Defaults to the prompt's alias. */
  alias?(inputs: I, registry: Registry): ContractResult<LlmAlias>;
  assemble(ctx: AssembleContext<I>): Promise<ContractResult<Assembled<S>>>;
  /** Code decision before the model (Critic code stage, Analyst data issue). */
  beforeModel?(inputs: I, state: S): ContractResult<ShortCircuit<I, S> | null>;
  /** Output schema sent to the model when the prompt is not a writer prompt of `@fleqi/prompts`. */
  outputJsonSchema?: JsonSchema;
  validate(raw: unknown, ctx: ValidateContext<I, S>): ContractResult<O>;
  write(output: O, ctx: WriteContext<I, S>): Promise<WriteOutcome>;
  /** Model re-decisions after a write is rejected by code (Orchestrator card rules: 2). */
  maxModelRetries?: number;
  onModelRetriesExhausted?(ctx: WriteContext<I, S>, issues: ValidationIssue[]): Promise<WriteOutcome>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAgentHandler = AgentHandler<any, any, any>;
