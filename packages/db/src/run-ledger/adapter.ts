import { z } from "zod";
import {
  AgentNameSchema,
  AgentRunSchema,
  CONTRACT_VERSION,
  GrantedToolNameSchema,
  IsoDateTimeSchema,
  MissionIdSchema,
  ReceiptIdSchema,
  RunIdSchema,
  RunResultSchema,
  RunStepSchema,
  RunStopReasonSchema,
  RunTriggerSchema,
  Sha256Schema,
  WorkspaceIdSchema,
  type AgentRun,
  type ContractResult,
  type RunId,
  type RunResult,
  type RunStep,
  type RunStopReason
} from "@fleqi/domain";
import type { OpenRunArgs, RunLedgerPort, RunStepDetail } from "@fleqi/worker";
import { fail, ok, parseSchema } from "./errors.js";
import {
  createMemoryRunLedgerStore,
  type RunLedgerStore
} from "./store.js";

/**
 * Local port schemas. These compose frozen domain schemas rather than inventing
 * new business facts; no contract version changes with this adapter.
 */
const OpenRunArgsSchema = z
  .object({
    run_id: RunIdSchema,
    workspace_id: WorkspaceIdSchema,
    mission_id: MissionIdSchema.optional(),
    agent: AgentNameSchema,
    trigger: RunTriggerSchema,
    jti: z.string().min(1).max(200),
    build_id: z.string().min(1).max(200),
    started_at: IsoDateTimeSchema
  })
  .strict();

interface CloseRunArgs {
  run_id: RunId;
  stop_reason: RunStopReason;
  closed_at: string;
}

const CloseRunArgsSchema = z
  .object({
    run_id: RunIdSchema,
    stop_reason: RunStopReasonSchema,
    closed_at: IsoDateTimeSchema
  })
  .strict();

const RunStepDetailSchema = z
  .object({
    tool: GrantedToolNameSchema.optional(),
    input_hash: Sha256Schema.optional(),
    receipt_id: ReceiptIdSchema.optional(),
    llm_request_id: z.string().min(1).max(200).optional(),
    note: z.string().min(1).max(500).optional()
  })
  .strict();

/**
 * DEVELOPMENT-ONLY `RunLedgerPort` adapter (TD-1-18, DL-125). It validates
 * every input before touching the store, enforces open → ordered append → close,
 * and never closes `completed` over a failed step. Passing the contract kit is
 * not EX-02, phase-exit or live-gate evidence.
 */
export function createRunLedger(
  store: RunLedgerStore = createMemoryRunLedgerStore()
): RunLedgerPort {
  return {
    async openRun(args: OpenRunArgs): Promise<ContractResult<AgentRun>> {
      const parsedArgs = parseSchema(OpenRunArgsSchema, args, "run-ledger.open");
      if (!parsedArgs.ok) return parsedArgs;

      const candidate: AgentRun = {
        contract_version: CONTRACT_VERSION,
        run_id: parsedArgs.value.run_id,
        workspace_id: parsedArgs.value.workspace_id,
        mission_id: parsedArgs.value.mission_id,
        agent: parsedArgs.value.agent,
        trigger: parsedArgs.value.trigger,
        status: "open",
        jti: parsedArgs.value.jti,
        build_id: parsedArgs.value.build_id,
        started_at: parsedArgs.value.started_at
      };
      const parsedRun = parseSchema(AgentRunSchema, candidate, "run-ledger.open.run");
      if (!parsedRun.ok) return parsedRun;

      if (!store.open(parsedRun.value)) {
        return fail(
          "E_STATE_CONFLICT",
          `Run ${parsedRun.value.run_id} is already open or closed`,
          "One run identity maps to one append-only run log.",
          parsedRun.value.run_id
        );
      }
      return ok(parsedRun.value);
    },

    async appendStep(
      step: RunStep,
      detail?: RunStepDetail
    ): Promise<ContractResult<RunStep>> {
      const parsedStep = parseSchema(RunStepSchema, step, "run-ledger.append");
      if (!parsedStep.ok) return parsedStep;

      let parsedDetail: RunStepDetail | undefined;
      if (detail !== undefined) {
        const detailResult = parseSchema(
          RunStepDetailSchema,
          detail,
          "run-ledger.append.detail"
        );
        if (!detailResult.ok) return detailResult;
        parsedDetail = detailResult.value;
      }

      const runId: RunId = parsedStep.value.run_id;
      const record = store.get(runId);
      if (record === undefined) {
        return fail(
          "E_STATE_CONFLICT",
          `Run ${runId} is not open`,
          "Steps may only be appended to a run that was opened in this ledger.",
          runId
        );
      }
      if (record.result !== undefined || record.run.status === "closed") {
        return fail(
          "E_RUN_CLOSED",
          `Run ${runId} is closed`,
          "A closed run log cannot accept further steps.",
          runId
        );
      }

      const appended = store.append(runId, parsedStep.value, parsedDetail);
      if (appended === "closed") {
        return fail(
          "E_RUN_CLOSED",
          `Run ${runId} is closed`,
          "A closed run log cannot accept further steps.",
          runId
        );
      }
      if (appended === "order") {
        return fail(
          "E_STATE_CONFLICT",
          `Step index ${parsedStep.value.step_index} is not the next index for run ${runId}`,
          "Run steps stay contiguous and in execution order.",
          runId,
          {
            issues: [
              {
                path: "step_index",
                message: `expected ${record.steps.length}, received ${parsedStep.value.step_index}`
              }
            ]
          }
        );
      }
      return ok(parsedStep.value);
    },

    async closeRun(
      args: CloseRunArgs
    ): Promise<ContractResult<RunResult>> {
      const parsedArgs = parseSchema(CloseRunArgsSchema, args, "run-ledger.close");
      if (!parsedArgs.ok) return parsedArgs;

      const runId = parsedArgs.value.run_id;
      const record = store.get(runId);
      if (record === undefined) {
        return fail(
          "E_STATE_CONFLICT",
          `Run ${runId} is not open`,
          "Only an opened run can be closed.",
          runId
        );
      }
      if (record.result !== undefined || record.run.status === "closed") {
        return fail(
          "E_RUN_CLOSED",
          `Run ${runId} is already closed`,
          "A run result cannot be replaced.",
          runId
        );
      }

      const failedStep =
        parsedArgs.value.stop_reason === "completed"
          ? record.steps.find((step) => step.status === "failed")
          : undefined;
      if (failedStep !== undefined) {
        return fail(
          "E_STATE_CONFLICT",
          `Run ${runId} cannot close as completed with failed step ${failedStep.step_index}`,
          "A completed result must not contradict a failed run step.",
          runId,
          {
            issues: [
              {
                path: "steps",
                message: "a completed run cannot contain a failed step"
              }
            ]
          }
        );
      }

      const candidate: RunResult = {
        contract_version: CONTRACT_VERSION,
        run_id: runId,
        status: "closed",
        stop_reason: parsedArgs.value.stop_reason,
        steps: [...record.steps],
        closed_at: parsedArgs.value.closed_at
      };
      const parsedResult = parseSchema(RunResultSchema, candidate, "run-ledger.close.result");
      if (!parsedResult.ok) return parsedResult;

      const closed = store.close(runId, parsedResult.value);
      if (closed === "closed") {
        return fail(
          "E_RUN_CLOSED",
          `Run ${runId} is already closed`,
          "A run result cannot be replaced.",
          runId
        );
      }
      return ok(parsedResult.value);
    }
  };
}
