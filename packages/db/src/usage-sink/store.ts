import type { LlmCall, RunId, VerdictRecord } from "@fleqi/domain";

/**
 * DEVELOPMENT-ONLY store seam for `UsageSink` (TD-1-19, DL-129).
 *
 * A future database-backed implementation supplies the same three operations;
 * no adapter or contract change is needed. This memory store is deliberately
 * not durable and closes no EX-02, phase-exit or live-gate claim.
 */
export interface StoredVerdict {
  readonly run_id: RunId;
  readonly verdict: VerdictRecord;
}

export interface UsageSinkSnapshot {
  readonly calls: readonly LlmCall[];
  readonly verdicts: readonly StoredVerdict[];
}

/** `duplicate` is an idempotent no-op; `conflict` reuses an identity for new data. */
export type RecordStatus = "ok" | "duplicate" | "conflict";

export interface UsageSinkStore {
  recordLlmCall(call: LlmCall): RecordStatus;
  recordVerdict(verdict: VerdictRecord, runId: RunId): RecordStatus;
  get(): UsageSinkSnapshot;
}

/** Keeps caller-held objects from mutating recorded rows through the seam. */
function copyCall(call: LlmCall): LlmCall {
  return { ...call, usage: { ...call.usage } };
}

function copyVerdict(record: VerdictRecord): VerdictRecord {
  return {
    ...record,
    offending_span: record.offending_span === null ? null : { ...record.offending_span }
  };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonical((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/** Structural comparison for idempotency; fixtures contain no credentials. */
function sameRecord(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function createMemoryUsageSinkStore(): UsageSinkStore {
  const calls: LlmCall[] = [];
  const verdicts: StoredVerdict[] = [];

  return {
    recordLlmCall(call) {
      const existing = calls.find((row) => row.llm_call_id === call.llm_call_id);
      if (existing !== undefined) {
        return sameRecord(existing, call) ? "duplicate" : "conflict";
      }
      if (calls.some((row) => row.request_id === call.request_id)) return "conflict";
      calls.push(copyCall(call));
      return "ok";
    },

    recordVerdict(verdict, runId) {
      const candidate: StoredVerdict = { run_id: runId, verdict };
      const existing = verdicts.find(
        (row) => row.verdict.verdict_id === verdict.verdict_id
      );
      if (existing !== undefined) {
        return sameRecord(existing, candidate) ? "duplicate" : "conflict";
      }
      verdicts.push({ run_id: runId, verdict: copyVerdict(verdict) });
      return "ok";
    },

    get() {
      return {
        calls: calls.map(copyCall),
        verdicts: verdicts.map((row) => ({
          run_id: row.run_id,
          verdict: copyVerdict(row.verdict)
        }))
      };
    }
  };
}
