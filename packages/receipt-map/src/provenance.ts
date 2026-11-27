import { CONTRACT_VERSION, ReceiptSchema, type ContractResult, type Receipt } from "@fleqi/domain";
import { parseContract } from "./parse.js";
import { SAMPLE_QUERY_RECEIPT } from "./sample.js";

/**
 * Sample provenance resolver (TD-1-09, LN-07).
 *
 * Follows a displayed number back to its query receipt: query id, manifest
 * hash, metric version, source time, data age, inputs, numerator and
 * denominator, then recomputes the value. A mismatch is `E_STALE_DATA`; the
 * resolver never accepts a typed number that the query did not produce
 * (AGENTS.md ND-04, DOD-03).
 */

export interface ProvenanceResult {
  receipt_id: string;
  query_id: string;
  query_version: string;
  metric_contract_version: string;
  manifest_hash: string;
  source_as_of: string;
  data_age_seconds: number;
  inputs: Record<string, unknown>;
  numerator: number;
  denominator: number;
  displayed_value: number;
  recomputed_ratio: number;
  unit: string | null;
  simulated: boolean;
  evidence_refs: string[];
}

function failure(
  code: "E_VALIDATION" | "E_STALE_DATA",
  whatFailed: string,
  path: string,
  message: string
): ContractResult<ProvenanceResult> {
  return {
    ok: false,
    contract_version: CONTRACT_VERSION,
    error: {
      code,
      what_failed: whatFailed,
      retryable: false,
      what_was_protected: "a displayed number resolves to the query that produced it",
      action: code === "E_STALE_DATA" ? "refresh_data" : "none",
      reference_id: "receipt-provenance",
      issues: [{ path, message }]
    }
  };
}

/**
 * Resolve one receipt's displayed value from its numerator and denominator.
 * `unit: "percent"` compares against `ratio * 100`; every other unit compares
 * against the ratio itself.
 */
export function resolveProvenance(input: unknown): ContractResult<ProvenanceResult> {
  const parsed = parseContract(ReceiptSchema, input, "receipt-provenance");
  if (!parsed.ok) {
    return parsed;
  }

  const receipt: Receipt = parsed.value;
  if (receipt.kind !== "query" || receipt.query === undefined || receipt.value === undefined) {
    return failure(
      "E_VALIDATION",
      "a provenance entry requires a query receipt with a query block and a value",
      "kind",
      "supply a query receipt, not a fact, brain or policy receipt"
    );
  }

  const { numerator, denominator, value_number: displayedValue, unit } = receipt.value;
  if (numerator === undefined || denominator === undefined || displayedValue === undefined) {
    return failure(
      "E_VALIDATION",
      "a query receipt must carry a numerator, a denominator and the displayed value",
      "value",
      "numerator, denominator and value_number must all be present"
    );
  }

  const recomputedRatio = numerator / denominator;
  const expected = unit === "percent" ? recomputedRatio * 100 : recomputedRatio;
  if (Math.abs(displayedValue - expected) > 1e-9) {
    return failure(
      "E_STALE_DATA",
      `displayed value ${displayedValue} does not match ${numerator}/${denominator}`,
      "value.value_number",
      "recompute from the query and show the query-produced value"
    );
  }

  return {
    ok: true,
    contract_version: CONTRACT_VERSION,
    value: {
      receipt_id: receipt.receipt_id,
      query_id: receipt.query.query_id,
      query_version: receipt.query.query_version,
      metric_contract_version: receipt.query.metric_contract_version,
      manifest_hash: receipt.query.manifest_hash,
      source_as_of: receipt.query.source_as_of,
      data_age_seconds: receipt.query.data_age_seconds,
      inputs: receipt.query.inputs,
      numerator,
      denominator,
      displayed_value: displayedValue,
      recomputed_ratio: recomputedRatio,
      unit: unit ?? null,
      simulated: receipt.simulated,
      evidence_refs: [...receipt.evidence_refs]
    }
  };
}

/** The one sample provenance entry this phase resolves. */
export function sampleProvenanceEntry(): ContractResult<ProvenanceResult> {
  return resolveProvenance(SAMPLE_QUERY_RECEIPT);
}
