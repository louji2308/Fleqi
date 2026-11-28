import {
  AGENT_OWN_STORE,
  CONTRACT_VERSION,
  LlmCallIdSchema,
  TOOL_SPECS,
  type AgentName,
  type ContractError,
  type ContractResult,
  type EvidenceMode,
  type GrantedToolName,
  type LlmMode,
  type PromptRef,
  type RunId,
  type RunResult,
  type RunStep,
  type RunStepStatus,
  type RunStopReason,
  type RunTrigger,
  type ToolInput,
  type ToolOutput,
  type ValidationIssue,
  type VerdictRecord
} from "@fleqi/domain";
import {
  LlmAliasSchema,
  type ContentBlock,
  type LlmAlias,
  type LlmMessage,
  type LlmRequest,
  type LlmResponse,
  type LlmTool,
  type LLMPort,
  type Registry
} from "@fleqi/llm";
import {
  PromptNotRunnableError,
  RenderError,
  aliasCandidates,
  assertRunnable,
  toStructuredOutputSchema,
  wrapUntrusted,
  zodToJsonSchema,
  type AgentDefinition,
  type ContextSection,
  type PromptDefinition,
  type RenderedRequest
} from "@fleqi/prompts";
import type { DraftReviewState } from "@fleqi/critic-prompts";
import { HANDLERS } from "../handlers/index.js";
import type {
  AnyAgentHandler,
  AssembleContext,
  ModelIdentity,
  ReadOptions,
  WriteContext,
  WriteOutcome
} from "../handlers/types.js";
import type {
  Clock,
  ContextSourcePort,
  ContextSourceResult,
  IdSource,
  PolicyGatePort,
  RunLedgerPort,
  RunStepDetail,
  RunToken,
  ToolGatewayPort,
  UsageSink
} from "../ports/index.js";
import { IdCollector, UNTRUSTED_READ_TOOLS, containsEnvelopeTag } from "./context.js";
import { err, fail, ok, stopReasonFor, toolInputHash } from "./errors.js";
import { renderForAgent } from "./render.js";

/**
 * Shared agent run (agent-build-plan 8.1, ARCH 6.2): gates, open run,
 * assemble, token budget and ladder, render, model call (real-time tool loop
 * or one Batch call), validate with one repair, write, close.
 *
 * The runtime is called by the Workflow Engine with a run token it minted.
 * It has no way to start a run or to call another agent (INV-13).
 */

export type PromptResolver = (ref: PromptRef) => PromptDefinition | undefined;

export interface RuntimeDeps {
  llm: LLMPort;
  registry: Registry;
  gateway: ToolGatewayPort;
  ledger: RunLedgerPort;
  policy: PolicyGatePort;
  usage: UsageSink;
  context: ContextSourcePort;
  clock: Clock;
  ids: IdSource;
  prompts: PromptResolver;
  buildId: string;
  /** Live mode refuses any prompt that is not `active` (draft placeholders never reach a model). */
  live: boolean;
  batchPoll?: { intervalMs: number; maxPolls: number };
}

export interface RunAgentArgs {
  definition: AgentDefinition;
  promptRef: PromptRef;
  trigger: RunTrigger;
  token: RunToken;
  /** IDs and code-set flags only (INV-34); each handler declares its schema. */
  inputs: unknown;
  mode: LlmMode;
  /** Sample-data run: outputs carry the Simulated label (INV-29). */
  simulated: boolean;
  gateCritical?: boolean;
}

export type RunOutcomeStatus = "completed" | "failed" | "handoff" | "split";

export interface RunOutcome {
  status: RunOutcomeStatus;
  stop_reason: RunStopReason;
  run_id: RunId;
  agent: AgentName;
  prompt_ref: PromptRef;
  /** Null when the run was refused before it was opened (input, prompt or gate failure). */
  run: RunResult | null;
  error?: ContractError;
  /** What a person or the Workflow Engine should do next (definition `elseAction`, split rule, reason). */
  handoff?: string;
  output?: unknown;
  ids?: Record<string, string | string[]>;
  /** Critic only: the draft's state after this run (SM-03); a failed review sends the draft to a person. */
  review_state?: DraftReviewState;
  model_calls: number;
  tool_loop_calls: number;
  evidence_mode?: EvidenceMode;
  simulated: boolean;
}

export const DEFAULT_BATCH_POLL = { intervalMs: 30_000, maxPolls: 2_880 } as const;

export async function runAgent(args: RunAgentArgs, deps: RuntimeDeps): Promise<RunOutcome> {
  return new RunSession(args, deps).run();
}

class LedgerFailure extends Error {
  constructor(readonly error: ContractError) {
    super(error.what_failed);
    this.name = "LedgerFailure";
  }
}

type ModelCall =
  | { kind: "ok"; response: LlmResponse }
  | { kind: "error"; error: ContractError }
  | { kind: "cut_off_twice" };

interface StopOptions {
  status?: RunOutcomeStatus;
  handoff?: string;
}

interface Prepared {
  prompt: PromptDefinition;
  handler: AnyAgentHandler;
  inputs: unknown;
  alias: LlmAlias;
}

const PROTECT_NOTHING_WRITTEN = "the run stopped before any write; nothing was stored";

class RunSession {
  private readonly runId: RunId;
  private readonly steps: RunStep[] = [];
  private readonly collector = new IdCollector();
  private opened = false;
  private usedTokens = 0;
  private modelCalls = 0;
  private loopCalls = 0;
  private evidenceMode: EvidenceMode | undefined;
  private prepared: Prepared | undefined;
  private modelIdentity: ModelIdentity | null = null;

  constructor(
    private readonly args: RunAgentArgs,
    private readonly deps: RuntimeDeps
  ) {
    this.runId = args.token.claims.sub;
  }

  private get agent(): AgentName {
    return this.args.definition.agent;
  }

  private now(): string {
    return this.deps.clock.now().toISOString();
  }

  async run(): Promise<RunOutcome> {
    const prepared = this.prepare();
    if (!prepared.ok) return this.refused(prepared.error);
    this.prepared = prepared.value;
    const { prompt, alias } = prepared.value;

    const claims = this.args.token.claims;
    const gate = await this.deps.policy.preflight({
      agent: this.agent,
      workspace_id: claims.workspace_id,
      ...(claims.mission_id === undefined ? {} : { mission_id: claims.mission_id }),
      prompt_ref: this.promptRef(prompt),
      alias,
      mode: this.args.mode
    });
    if (!gate.ok) return this.refused(gate.error);

    const opened = await this.deps.ledger.openRun({
      run_id: this.runId,
      workspace_id: claims.workspace_id,
      ...(claims.mission_id === undefined ? {} : { mission_id: claims.mission_id }),
      agent: this.agent,
      trigger: this.args.trigger,
      jti: claims.jti,
      build_id: this.deps.buildId,
      started_at: this.now()
    });
    if (!opened.ok) return this.refused(opened.error);
    this.opened = true;

    try {
      await this.step("gates", "ok", { note: `alias ${alias}` });
      return await this.body(prepared.value);
    } catch (thrown) {
      const error =
        thrown instanceof LedgerFailure
          ? thrown.error
          : err(
              "E_STATE_CONFLICT",
              `agent runtime raised ${thrown instanceof Error ? thrown.name : "an error"}`,
              "the run was closed; no further writes were made",
              this.runId
            );
      return this.close(stopReasonFor(error.code), { status: "failed", error }, true);
    }
  }

  private promptRef(prompt: PromptDefinition): PromptRef {
    return `${prompt.id}@${prompt.version}` as PromptRef;
  }

  private prepare(): ContractResult<Prepared> {
    const { definition, token } = this.args;
    const ref = this.runId;
    const prompt = this.deps.prompts(this.args.promptRef);
    if (prompt === undefined) {
      return fail(err("E_VALIDATION", "prompt reference is not registered", PROTECT_NOTHING_WRITTEN, ref));
    }
    if (prompt.owner !== definition.agent || !definition.promptIds.includes(prompt.id)) {
      return fail(err("E_VALIDATION", "prompt does not belong to the agent definition", PROTECT_NOTHING_WRITTEN, ref));
    }
    const handler = HANDLERS[prompt.id];
    if (handler === undefined || handler.agent !== definition.agent) {
      return fail(err("E_VALIDATION", `prompt ${prompt.id} has no runtime path (declared deferred)`, PROTECT_NOTHING_WRITTEN, ref));
    }
    if (token.claims.agent !== definition.agent) {
      return fail(err("E_TOKEN_INVALID", "run token was minted for another agent", PROTECT_NOTHING_WRITTEN, ref));
    }
    if (definition.mode !== "both" && definition.mode !== this.args.mode) {
      return fail(err("E_VALIDATION", `agent does not run in ${this.args.mode} mode`, PROTECT_NOTHING_WRITTEN, ref));
    }
    try {
      assertRunnable(prompt, { live: this.deps.live });
    } catch (thrown) {
      if (thrown instanceof PromptNotRunnableError) {
        return fail(err("E_POLICY_BLOCK", `prompt ${prompt.id} is ${prompt.status} and cannot run live`, PROTECT_NOTHING_WRITTEN, ref));
      }
      throw thrown;
    }
    const inputs = handler.inputs.safeParse(this.args.inputs);
    if (!inputs.success) {
      return fail(
        err(
          "E_VALIDATION",
          "run inputs do not match the handler input contract",
          PROTECT_NOTHING_WRITTEN,
          ref,
          inputs.error.issues.map((issue) => ({ path: issue.path.join(".") || "<root>", message: issue.message }))
        )
      );
    }
    let alias: LlmAlias;
    if (handler.alias !== undefined) {
      const routed = handler.alias(inputs.data, this.deps.registry);
      if (!routed.ok) return routed;
      alias = routed.value;
    } else {
      const parsed = LlmAliasSchema.safeParse(prompt.alias);
      if (!parsed.success) {
        return fail(err("E_VALIDATION", "prompt alias is not served by an LLM", PROTECT_NOTHING_WRITTEN, ref));
      }
      alias = parsed.data;
    }
    if (!aliasCandidates(definition.alias).includes(alias)) {
      return fail(err("E_VALIDATION", `alias ${alias} is not allowed by the agent's alias rule`, PROTECT_NOTHING_WRITTEN, ref));
    }
    return ok({ prompt, handler, inputs: inputs.data, alias });
  }

  /* ------------------------------------------------------------------ body */

  private async body(p: Prepared): Promise<RunOutcome> {
    const { handler, prompt, inputs, alias } = p;
    const definition = this.args.definition;

    const assembled = await handler.assemble(this.assembleContext(inputs));
    if (!assembled.ok) return this.stop("assemble", assembled.error);
    const { state, item, topRankedFindingId } = assembled.value;
    await this.step("assemble", "ok", { note: `${assembled.value.sections.length} sections` });

    if (handler.beforeModel !== undefined) {
      const decided = handler.beforeModel(inputs, state);
      if (!decided.ok) return this.stop("code_decision", decided.error);
      if (decided.value !== null) {
        await this.step("code_decision", "ok", { note: decided.value.reason });
        return this.finish(await decided.value.write(this.writeContext(inputs, state, null, alias)), decided.value.output);
      }
    }

    // Token budget and ladder (ARCH 6.5): trim cut-first sections in order, then split, else stop.
    const loop = this.args.mode === "realtime" ? prompt.toolLoop : null;
    const tools = loop === null ? undefined : loop.allowedReads.map(toolDefinition);
    const spec = definition.contextSpec;
    const budget = definition.runTokenBudget.tokens;
    let sections: ContextSection[] = [...assembled.value.sections];
    let rendered: RenderedRequest;
    for (;;) {
      try {
        rendered = renderForAgent(definition, prompt, sections, item, {
          live: this.deps.live,
          ...(handler.outputJsonSchema === undefined ? {} : { outputJsonSchema: handler.outputJsonSchema })
        });
      } catch (thrown) {
        if (thrown instanceof RenderError || thrown instanceof PromptNotRunnableError) {
          return this.stop(
            "render",
            err("E_POLICY_BLOCK", `context refused at render: ${thrown.message}`, "no model call was made", this.runId)
          );
        }
        throw thrown;
      }
      const count = await this.deps.llm.countTokens(this.request(rendered, rendered.messages, alias, tools));
      if (!count.ok) return this.stop("budget", count.error);
      const need = count.value.inputTokens + rendered.maxTokens;
      if (need <= budget - this.usedTokens) {
        await this.step("budget", "ok", { note: `input ${count.value.inputTokens} + output cap ${rendered.maxTokens} within ${budget}` });
        break;
      }
      const cut = spec.cutFirst.find((name) => sections.some((s) => s.name === name));
      if (cut !== undefined) {
        sections = sections.filter((s) => s.name !== cut);
        await this.step(`ladder.trim:${cut}`, "ok", { note: `needed ${need} of ${budget}` });
        continue;
      }
      const overBudget = err(
        "E_BUDGET_EXCEEDED",
        `context needs ${need} tokens after every permitted trim; the run budget is ${budget}`,
        "no model call was made; the input is not retried unchanged",
        this.runId
      );
      if (spec.splitBy !== null) {
        return this.stop("ladder.split", overBudget, { status: "split", handoff: `split by ${spec.splitBy}` });
      }
      return this.stop("ladder.stop", overBudget, { status: "handoff", handoff: spec.elseAction });
    }

    // Model loop.
    let messages: LlmMessage[] = rendered.messages;
    let toolsOpen = loop !== null;
    let capReached = false;
    let repaired = false;
    let retries = 0;
    for (;;) {
      const call = await this.callModel(this.request(rendered, messages, alias, toolsOpen ? tools : undefined), alias);
      if (call.kind === "error") return this.stop("llm.call", call.error);
      if (call.kind === "cut_off_twice") {
        return this.stop(
          "llm.cut_off",
          err("E_BUDGET_EXCEEDED", "model output was cut at its limit twice", "both cut outputs were discarded, never committed", this.runId),
          { status: "handoff", handoff: "output cut off twice; a person takes the item" }
        );
      }
      const response = call.response;

      if (response.kind === "tool_use") {
        if (loop === null || (!toolsOpen && !capReached)) {
          return this.stop(
            "tool_loop",
            err("E_TOOL_NOT_GRANTED", "model asked for a tool where no tool loop is open", "no tool was called", this.runId)
          );
        }
        if (!toolsOpen) {
          return this.stop(
            "tool_loop.cap",
            err("E_BUDGET_EXCEEDED", `tool loop cap of ${loop.maxCalls} calls reached`, "no further tool was called", this.runId),
            { status: "handoff", handoff: "tool loop cap reached; a person reviews the run" }
          );
        }
        const results: ContentBlock[] = [];
        for (const use of response.content) {
          if (use.type !== "tool_use") continue;
          const allowed = (loop.allowedReads as readonly string[]).includes(use.name);
          if (!allowed) {
            return this.stop(
              "tool_loop.rejected",
              err("E_TOOL_NOT_GRANTED", "model chose a tool outside the run's read allow-list", "the tool was not called", this.runId)
            );
          }
          if (this.loopCalls >= loop.maxCalls) {
            return this.stop(
              "tool_loop.cap",
              err("E_BUDGET_EXCEEDED", `tool loop cap of ${loop.maxCalls} calls reached`, "no further tool was called", this.runId),
              { status: "handoff", handoff: "tool loop cap reached; a person reviews the run" }
            );
          }
          this.loopCalls += 1;
          const tool = use.name as GrantedToolName;
          const parsed = TOOL_SPECS[tool].input.safeParse(use.input);
          if (!parsed.success) {
            await this.step(`tool_loop.input_rejected:${tool}`, "skipped", { error_code: "E_VALIDATION", detail: { tool } });
            results.push({
              type: "tool_result",
              toolUseId: use.id,
              content: `input rejected at: ${parsed.error.issues.map((i) => i.path.join(".") || "<root>").join(", ")}`,
              isError: true
            });
            continue;
          }
          const read = await this.gatewayRead(tool, use.input as ToolInput<typeof tool>, "tool_loop.call");
          if (!read.result.ok) {
            const code = read.result.error.code;
            if (code !== "E_VALIDATION" && code !== "E_STATE_CONFLICT") return this.stop("tool_loop.call", read.result.error);
            results.push({ type: "tool_result", toolUseId: use.id, content: `tool error ${code}`, isError: true });
            continue;
          }
          const payload = JSON.stringify({ receipt_id: read.receipt, output: read.result.value });
          const untrusted = UNTRUSTED_READ_TOOLS.has(tool);
          if (!definition.contextSpec.untrustedAllowed && (untrusted || containsEnvelopeTag(payload))) {
            return this.stop(
              "tool_loop.untrusted",
              err("E_POLICY_BLOCK", "untrusted text would reach an agent that never receives it", "the tool result was not shown to the model", this.runId)
            );
          }
          this.collector.collect(read.result.value);
          results.push({
            type: "tool_result",
            toolUseId: use.id,
            content: untrusted ? wrapUntrusted(payload, { source: tool, id: read.receipt }) : payload
          });
        }
        if (this.loopCalls >= loop.maxCalls) {
          toolsOpen = false;
          capReached = true;
        }
        messages = [...messages, assistantMessage(response), { role: "user", content: results }];
        continue;
      }

      // Complete response: validate, repair once, then write.
      toolsOpen = false;
      capReached = false;
      const validated =
        response.jsonParseError !== undefined || response.parsedJson === undefined
          ? fail(err("E_SCHEMA_VIOLATION", "model output is not JSON", "no unparsed output reached a tool", this.runId, [{ path: "<root>", message: "expected a JSON value" }]))
          : handler.validate(response.parsedJson, {
              inputs,
              state,
              allowedIds: this.collector.toAllowedIds(),
              ...(topRankedFindingId === undefined ? {} : { topRankedFindingId })
            });
      if (!validated.ok) {
        if (validated.error.code === "E_POLICY_BLOCK") return this.stop("validate", validated.error);
        if (repaired) return this.stop("validate", { ...validated.error, code: "E_SCHEMA_VIOLATION", retryable: false });
        repaired = true;
        await this.step("validate.repair", "skipped", {
          error_code: validated.error.code,
          note: issuePaths(validated.error.issues)
        });
        messages = [...messages, assistantMessage(response), { role: "user", content: repairMessage(validated.error) }];
        continue;
      }
      await this.step("validate", "ok");

      const outcome = await handler.write(validated.value, this.writeContext(inputs, state, this.modelIdentity, alias));
      if (outcome.kind === "retry_model") {
        const max = handler.maxModelRetries ?? 0;
        if (retries < max) {
          retries += 1;
          repaired = false;
          await this.step(`redecide:${retries}`, "skipped", { error_code: "E_VALIDATION", note: issuePaths(outcome.issues) });
          messages = [...messages, assistantMessage(response), { role: "user", content: redecideMessage(outcome.issues) }];
          continue;
        }
        if (handler.onModelRetriesExhausted !== undefined) {
          const after = await handler.onModelRetriesExhausted(this.writeContext(inputs, state, this.modelIdentity, alias), outcome.issues);
          return this.finish(after, validated.value);
        }
        return this.stop(
          "write",
          err("E_SCHEMA_VIOLATION", "code rejected the output after the permitted re-decisions", "the rejected output was not stored", this.runId, outcome.issues)
        );
      }
      return this.finish(outcome, validated.value);
    }
  }

  /* --------------------------------------------------------------- helpers */

  private request(rendered: RenderedRequest, messages: LlmMessage[], alias: LlmAlias, tools: LlmTool[] | undefined): LlmRequest {
    const claims = this.args.token.claims;
    return {
      alias,
      promptRef: rendered.promptRef,
      effort: rendered.effort,
      system: rendered.system,
      messages,
      outputJsonSchema: rendered.outputJsonSchema as Record<string, unknown>,
      ...(tools === undefined ? {} : { tools }),
      maxTokens: rendered.maxTokens,
      mode: this.args.mode,
      runId: this.runId,
      workspaceId: claims.workspace_id,
      agent: this.agent,
      simulated: this.args.simulated,
      ...(this.args.gateCritical === true ? { gateCritical: true } : {})
    };
  }

  private async callModel(base: LlmRequest, alias: LlmAlias): Promise<ModelCall> {
    const budget = this.args.definition.runTokenBudget.tokens;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const count = await this.deps.llm.countTokens(base);
      if (!count.ok) return { kind: "error", error: count.error };
      const need = count.value.inputTokens + base.maxTokens;
      if (need > budget - this.usedTokens) {
        return {
          kind: "error",
          error: err(
            "E_BUDGET_EXCEEDED",
            `run token budget ${budget} would be exceeded (${this.usedTokens} used, ${need} needed)`,
            "no model call was made",
            this.runId
          )
        };
      }
      const req: LlmRequest = {
        ...base,
        countedInputTokens: count.value.inputTokens,
        tokenBudget: { limit: budget, used: this.usedTokens }
      };
      const startedAt = this.now();
      const result = this.args.mode === "batch" ? await this.batchCall(req) : await this.deps.llm.complete(req);
      this.modelCalls += 1;
      if (!result.ok) return { kind: "error", error: result.error };
      const response = result.value;
      const usage = response.usage;
      this.usedTokens += usage.input_tokens + usage.output_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
      this.evidenceMode = response.evidenceMode;
      const recorded = await this.deps.usage.recordLlmCall({
        contract_version: CONTRACT_VERSION,
        llm_call_id: LlmCallIdSchema.parse(this.deps.ids.uuid()),
        run_id: this.runId,
        workspace_id: this.args.token.claims.workspace_id,
        agent: this.agent,
        prompt_ref: req.promptRef,
        alias: response.alias,
        model_id: response.modelId,
        effort: response.effort,
        mode: this.args.mode,
        stop_reason: response.stopReason.slice(0, 60) || "unknown",
        usage,
        request_id: response.requestId,
        evidence_mode: response.evidenceMode,
        started_at: startedAt,
        ended_at: this.now(),
        cost_usd_estimate: response.costUsdEstimate
      });
      if (!recorded.ok) return { kind: "error", error: recorded.error };
      await this.step("llm.call", "ok", { llm_request_id: response.requestId, note: `${response.kind} via ${alias}` });
      if (this.agent === "critic") {
        const expected = this.deps.registry.resolve(alias).modelId;
        if (response.modelId !== expected) {
          return {
            kind: "error",
            error: err(
              "E_CRITIC_UNAVAILABLE",
              `served reviewer model differs from the registry model for alias ${alias}`,
              "the review output was discarded; the draft waits and nothing passes",
              this.runId
            )
          };
        }
      }
      if (response.kind === "cut_off") {
        await this.step("llm.cut_off_discarded", "skipped", { llm_request_id: response.requestId });
        continue;
      }
      this.modelIdentity = { alias, modelId: response.modelId };
      return { kind: "ok", response };
    }
    return { kind: "cut_off_twice" };
  }

  private async batchCall(req: LlmRequest): Promise<ContractResult<LlmResponse>> {
    const poll = this.deps.batchPoll ?? DEFAULT_BATCH_POLL;
    const customId = `r${this.modelCalls + 1}-${this.runId}`;
    const items = [{ customId, request: req }];
    const submitted = await this.deps.llm.batch.submit(items);
    if (!submitted.ok) return submitted;
    const batchId = submitted.value.batchId;
    let ended = false;
    for (let i = 0; i < poll.maxPolls; i += 1) {
      const status = await this.deps.llm.batch.poll(batchId);
      if (!status.ok) return status;
      if (status.value.status === "ended") {
        ended = true;
        break;
      }
      await this.deps.clock.sleep(poll.intervalMs);
    }
    if (!ended) {
      return fail({
        ...err("E_STATE_CONFLICT", "batch did not end within the poll limit", "no batch result was used", batchId),
        retryable: true
      });
    }
    const fetched = await this.deps.llm.batch.fetch(batchId, items);
    if (!fetched.ok) return fetched;
    const deleted = await this.deps.llm.batch.delete(batchId);
    await this.step("llm.batch_delete", deleted.ok ? "ok" : "skipped", {
      ...(deleted.ok ? {} : { error_code: deleted.error.code }),
      note: batchId
    });
    const mine = fetched.value.find((entry) => entry.customId === customId);
    if (mine === undefined) {
      return fail(err("E_STATE_CONFLICT", "batch result is missing this run's request", "no batch result was used", batchId));
    }
    return mine.result;
  }

  private async gatewayRead<N extends GrantedToolName>(
    tool: N,
    input: ToolInput<N>,
    prefix: string
  ): Promise<{ result: ContractResult<ToolOutput<N>>; receipt: string }> {
    const receipt = this.deps.ids.uuid();
    const inputHash = toolInputHash(input);
    const result = await this.deps.gateway.call(this.args.token, tool, input);
    await this.step(`${prefix}:${tool}`, result.ok ? "ok" : "skipped", {
      ...(result.ok ? {} : { error_code: result.error.code }),
      detail: { tool, input_hash: inputHash, receipt_id: receipt }
    });
    if (result.ok) this.collector.add("receipt_ids", [receipt]);
    return { result, receipt };
  }

  private assembleContext(inputs: unknown): AssembleContext<unknown> {
    const definition = this.args.definition;
    return {
      inputs,
      token: this.args.token,
      simulated: this.args.simulated,
      mode: this.args.mode,
      read: async <N extends GrantedToolName>(tool: N, input: ToolInput<N>, options: ReadOptions = {}) => {
        if (!(definition.grants.reads as readonly string[]).includes(tool) || TOOL_SPECS[tool].kind !== "read") {
          return fail<ToolOutput<N> | null>(
            err("E_TOOL_NOT_GRANTED", `context read ${tool} is not a read granted to ${definition.agent}`, PROTECT_NOTHING_WRITTEN, this.runId)
          );
        }
        const { result } = await this.gatewayRead(tool, input, "read");
        if (!result.ok) {
          if (options.allowMissing === true && result.error.code === "E_STATE_CONFLICT") return ok<ToolOutput<N> | null>(null);
          return result;
        }
        if (options.collect !== false) this.collector.collect(result.value);
        return ok<ToolOutput<N> | null>(result.value);
      },
      readReceipted: async <N extends GrantedToolName>(tool: N, input: ToolInput<N>, options: ReadOptions = {}) => {
        if (!(definition.grants.reads as readonly string[]).includes(tool) || TOOL_SPECS[tool].kind !== "read") {
          return fail<{ value: ToolOutput<N>; receipt_id: string } | null>(
            err("E_TOOL_NOT_GRANTED", `context read ${tool} is not a read granted to ${definition.agent}`, PROTECT_NOTHING_WRITTEN, this.runId)
          );
        }
        const { result, receipt } = await this.gatewayRead(tool, input, "read");
        if (!result.ok) {
          if (options.allowMissing === true && result.error.code === "E_STATE_CONFLICT") {
            return ok<{ value: ToolOutput<N>; receipt_id: string } | null>(null);
          }
          return fail<{ value: ToolOutput<N>; receipt_id: string } | null>(result.error);
        }
        if (options.collect !== false) this.collector.collect(result.value);
        return ok<{ value: ToolOutput<N>; receipt_id: string } | null>({ value: result.value, receipt_id: receipt });
      },
      source: async (name: string, refs: Readonly<Record<string, string>> = {}) => {
        const result = await this.deps.context.read(this.args.token, { name, refs });
        await this.step(`source:${name}`, result.ok ? "ok" : "skipped", result.ok ? {} : { error_code: result.error.code });
        if (result.ok && result.value.ids !== undefined) this.collector.addAll(result.value.ids);
        return result as ContractResult<ContextSourceResult>;
      },
      allow: (kind, ids) => this.collector.add(kind, ids),
      restrict: (kind, ids) => this.collector.restrict(kind, ids)
    };
  }

  private writeContext(inputs: unknown, state: unknown, model: ModelIdentity | null, alias: LlmAlias): WriteContext<unknown, unknown> {
    const definition = this.args.definition;
    const prompt = this.prepared?.prompt;
    return {
      inputs,
      state,
      token: this.args.token,
      runId: this.runId,
      simulated: this.args.simulated,
      promptRef: prompt === undefined ? this.args.promptRef : this.promptRef(prompt),
      model,
      alias,
      registry: this.deps.registry,
      now: () => this.now(),
      uuid: () => this.deps.ids.uuid(),
      write: async <N extends GrantedToolName>(tool: N, input: ToolInput<N>) => {
        const spec = TOOL_SPECS[tool];
        if (
          !(definition.grants.writes as readonly string[]).includes(tool) ||
          spec.kind !== "write" ||
          spec.store !== AGENT_OWN_STORE[definition.agent]
        ) {
          return fail<ToolOutput<N>>(
            err("E_SCOPE_DENIED", `${tool} is not a write to ${definition.agent}'s own store`, "nothing was written", this.runId)
          );
        }
        const parsed = spec.input.safeParse(input);
        if (!parsed.success) {
          return fail<ToolOutput<N>>(
            err(
              "E_VALIDATION",
              `write input for ${tool} does not match its contract`,
              "nothing was written",
              this.runId,
              parsed.error.issues.map((issue) => ({ path: issue.path.join(".") || "<root>", message: issue.message }))
            )
          );
        }
        const inputHash = toolInputHash(input);
        const result = await this.deps.gateway.call(this.args.token, tool, input);
        await this.step(`write:${tool}`, result.ok ? "ok" : "skipped", {
          ...(result.ok ? {} : { error_code: result.error.code }),
          detail: { tool, input_hash: inputHash }
        });
        return result;
      },
      recordVerdict: async (record: VerdictRecord) => {
        const result = await this.deps.usage.recordVerdict(record, { run_id: this.runId });
        await this.step("record_verdict", result.ok ? "ok" : "skipped", result.ok ? {} : { error_code: result.error.code });
        return result;
      }
    };
  }

  private async step(
    name: string,
    status: RunStepStatus,
    extra: { error_code?: string; detail?: RunStepDetail; note?: string; llm_request_id?: string } = {}
  ): Promise<void> {
    const at = this.now();
    const step: RunStep = {
      run_id: this.runId,
      step_index: this.steps.length,
      name: name.slice(0, 200),
      status,
      ...(extra.error_code === undefined ? {} : { error_code: extra.error_code }),
      started_at: at,
      ended_at: at
    };
    const detail: RunStepDetail = {
      ...extra.detail,
      ...(extra.note === undefined ? {} : { note: extra.note }),
      ...(extra.llm_request_id === undefined ? {} : { llm_request_id: extra.llm_request_id })
    };
    const appended = await this.deps.ledger.appendStep(step, Object.keys(detail).length === 0 ? undefined : detail);
    if (!appended.ok) throw new LedgerFailure(appended.error);
    this.steps.push(step);
  }

  private async finish(outcome: WriteOutcome, output: unknown): Promise<RunOutcome> {
    if (outcome.kind === "failed") return this.stop("write", outcome.error);
    if (outcome.kind === "retry_model") {
      return this.stop(
        "write",
        err("E_SCHEMA_VIOLATION", "code rejected the output and no re-decision is allowed here", "the rejected output was not stored", this.runId, outcome.issues)
      );
    }
    await this.step("writes", "ok", outcome.note === undefined ? {} : { note: outcome.note });
    return this.close(outcome.stop_reason ?? "completed", {
      status: outcome.status ?? "completed",
      ...(outcome.note === undefined || outcome.status !== "handoff" ? {} : { handoff: outcome.note }),
      ...(output === undefined ? {} : { output }),
      ...(outcome.ids === undefined ? {} : { ids: outcome.ids }),
      ...(outcome.review_state === undefined ? {} : { review_state: outcome.review_state })
    });
  }

  private async stop(stepName: string, error: ContractError, options: StopOptions = {}): Promise<RunOutcome> {
    await this.step(stepName, "failed", { error_code: error.code });
    return this.close(stopReasonFor(error.code), {
      status: options.status ?? "failed",
      error,
      ...(options.handoff === undefined ? {} : { handoff: options.handoff })
    });
  }

  private async close(
    stopReason: RunStopReason,
    fields: Partial<RunOutcome> & { status: RunOutcomeStatus },
    swallowLedgerErrors = false
  ): Promise<RunOutcome> {
    let run: RunResult | null = null;
    let error = fields.error;
    if (this.opened) {
      const closed = await this.deps.ledger.closeRun({ run_id: this.runId, stop_reason: stopReason, closed_at: this.now() });
      if (closed.ok) run = closed.value;
      else if (!swallowLedgerErrors || error === undefined) error = closed.error;
    }
    const failedClose = this.opened && run === null;
    return this.outcome({
      ...fields,
      ...(error === undefined ? {} : { error }),
      status: failedClose ? "failed" : fields.status,
      stop_reason: stopReason,
      run
    });
  }

  private refused(error: ContractError): RunOutcome {
    return this.outcome({ status: "failed", stop_reason: stopReasonFor(error.code), error, run: null });
  }

  private outcome(fields: Partial<RunOutcome> & { status: RunOutcomeStatus; stop_reason: RunStopReason; run: RunResult | null }): RunOutcome {
    const prompt = this.prepared?.prompt;
    const review =
      this.agent === "critic" && fields.review_state === undefined && fields.status !== "completed"
        ? { review_state: "to_person" as const }
        : {};
    return {
      ...fields,
      ...review,
      run_id: this.runId,
      agent: this.agent,
      prompt_ref: prompt === undefined ? this.args.promptRef : this.promptRef(prompt),
      model_calls: this.modelCalls,
      tool_loop_calls: this.loopCalls,
      ...(this.evidenceMode === undefined ? {} : { evidence_mode: this.evidenceMode }),
      simulated: this.args.simulated
    };
  }
}

function toolDefinition(name: GrantedToolName): LlmTool {
  return {
    name,
    description: `Read-only tool ${name}. Results are paged and limited to this run's workspace.`,
    // Strict tools take the structured-output subset (no min/max bounds); the loop still parses every input with the full contract.
    inputSchema: toStructuredOutputSchema(zodToJsonSchema(TOOL_SPECS[name].input)) as Record<string, unknown>
  };
}

function assistantMessage(response: LlmResponse): LlmMessage {
  return response.content.length > 0
    ? { role: "assistant", content: response.content }
    : { role: "assistant", content: "(empty response)" };
}

function issuePaths(issues: readonly ValidationIssue[] | undefined): string {
  return (issues ?? []).map((issue) => issue.path || "<root>").join(", ").slice(0, 500) || "<root>";
}

function repairMessage(error: ContractError): string {
  const lines = (error.issues ?? []).map((issue) => `- ${issue.path || "<root>"}: ${issue.message}`);
  return [
    "Your previous output failed validation. Return the corrected JSON only, following the output schema.",
    `Error: ${error.code}`,
    ...lines
  ].join("\n");
}

function redecideMessage(issues: readonly ValidationIssue[]): string {
  const lines = issues.map((issue) => `- ${issue.path || "<root>"}: ${issue.message}`);
  return ["Code rejected your output. Decide again and return JSON only, following the output schema.", ...lines].join("\n");
}
