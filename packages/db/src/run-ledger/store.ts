import type { AgentRun, RunId, RunResult, RunStep } from "@fleqi/domain";
import type { RunStepDetail } from "@fleqi/worker";

/**
 * DEVELOPMENT-ONLY store seam for `RunLedgerPort` (TD-1-18, DL-125).
 *
 * A future database-backed implementation supplies the same four operations;
 * no adapter or contract changes are needed. This memory store is deliberately
 * not durable and closes no EX-02, phase-exit or live-gate claim.
 */
export interface RunLedgerRecord {
  readonly run: AgentRun;
  readonly steps: readonly RunStep[];
  readonly details: readonly (RunStepDetail | undefined)[];
  readonly result?: RunResult;
}

export type AppendRunStepStatus = "ok" | "missing" | "closed" | "order";
export type CloseRunStatus = "ok" | "missing" | "closed";

export interface RunLedgerStore {
  /** Returns false when the run identity already exists. */
  open(run: AgentRun): boolean;
  append(runId: RunId, step: RunStep, detail?: RunStepDetail): AppendRunStepStatus;
  close(runId: RunId, result: RunResult): CloseRunStatus;
  get(runId: RunId): RunLedgerRecord | undefined;
}

interface MutableRecord {
  run: AgentRun;
  steps: RunStep[];
  details: (RunStepDetail | undefined)[];
  result?: RunResult;
}

/** Keeps caller-held objects from mutating the appended log through the seam. */
function copyRun(run: AgentRun): AgentRun {
  return { ...run, trigger: { ...run.trigger } };
}

function copyResult(result: RunResult | undefined): RunResult | undefined {
  return result === undefined ? undefined : { ...result, steps: [...result.steps] };
}

export function createMemoryRunLedgerStore(): RunLedgerStore {
  const runs = new Map<string, MutableRecord>();

  return {
    open(run) {
      if (runs.has(run.run_id)) return false;
      runs.set(run.run_id, { run: copyRun(run), steps: [], details: [] });
      return true;
    },

    append(runId, step, detail) {
      const record = runs.get(runId);
      if (record === undefined) return "missing";
      if (record.result !== undefined || record.run.status === "closed") return "closed";
      if (step.step_index !== record.steps.length) return "order";
      record.steps.push(step);
      record.details.push(detail);
      return "ok";
    },

    close(runId, result) {
      const record = runs.get(runId);
      if (record === undefined) return "missing";
      if (record.result !== undefined || record.run.status === "closed") return "closed";
      record.result = copyResult(result);
      record.run = copyRun({
        ...record.run,
        status: "closed",
        stop_reason: result.stop_reason,
        closed_at: result.closed_at
      });
      return "ok";
    },

    get(runId) {
      const record = runs.get(runId);
      if (record === undefined) return undefined;
      return {
        run: copyRun(record.run),
        steps: [...record.steps],
        details: [...record.details],
        result: copyResult(record.result)
      };
    }
  };
}
