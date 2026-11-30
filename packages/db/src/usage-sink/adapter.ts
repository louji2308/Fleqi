import { z } from "zod";
import {
  LlmCallSchema,
  RunIdSchema,
  VerdictRecordSchema,
  type ContractResult,
  type LlmCall,
  type RunId,
  type VerdictRecord
} from "@fleqi/domain";
import type { UsageSink } from "@fleqi/worker";
import { fail, ok, parseSchema } from "./errors.js";
import {
  createMemoryUsageSinkStore,
  type RecordStatus,
  type UsageSinkStore
} from "./store.js";

/** Locally composed from a frozen schema; no new business fact. */
const VerdictMetaSchema = z
  .object({ run_id: RunIdSchema })
  .strict();

function recordFailure(
  status: RecordStatus,
  referenceId: string,
  whatFailed: string,
  whatWasProtected: string
): ContractResult<never> | undefined {
  if (status === "conflict") {
    return fail("E_STATE_CONFLICT", whatFailed, whatWasProtected, referenceId);
  }
  return undefined;
}

/**
 * DEVELOPMENT-ONLY `UsageSink` adapter (TD-1-19, DL-129). Every payload is
 * validated against the frozen domain schemas before the store is touched;
 * invalid usage and a reviewer identical to the writer are refused with typed
 * `E_VALIDATION`. Identity reuse is a typed state conflict. Passing the
 * contract kit is not EX-02, phase-exit or live-gate evidence.
 */
export function createUsageSink(
  store: UsageSinkStore = createMemoryUsageSinkStore()
): UsageSink {
  return {
    async recordLlmCall(call: LlmCall): Promise<ContractResult<LlmCall>> {
      const parsed = parseSchema(LlmCallSchema, call, "usage-sink.llm-call");
      if (!parsed.ok) return parsed;

      const status = store.recordLlmCall(parsed.value);
      const refusal = recordFailure(
        status,
        parsed.value.llm_call_id,
        `Call identity ${parsed.value.llm_call_id} or request id ${parsed.value.request_id} is already recorded with different data`,
        "One call identity maps to one immutable results.llm_call row."
      );
      if (refusal !== undefined) return refusal;
      return ok(parsed.value);
    },

    async recordVerdict(
      record: VerdictRecord,
      meta: { run_id: RunId }
    ): Promise<ContractResult<VerdictRecord>> {
      const parsedMeta = parseSchema(VerdictMetaSchema, meta, "usage-sink.verdict.meta");
      if (!parsedMeta.ok) return parsedMeta;

      const parsed = parseSchema(VerdictRecordSchema, record, "usage-sink.verdict");
      if (!parsed.ok) return parsed;

      const status = store.recordVerdict(parsed.value, parsedMeta.value.run_id);
      const refusal = recordFailure(
        status,
        parsed.value.verdict_id,
        `Verdict identity ${parsed.value.verdict_id} is already recorded with different data`,
        "A verdict row is append-only and cannot be replaced."
      );
      if (refusal !== undefined) return refusal;
      return ok(parsed.value);
    }
  };
}
