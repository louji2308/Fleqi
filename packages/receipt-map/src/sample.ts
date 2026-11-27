import { ReceiptSchema, type Receipt } from "@fleqi/domain";

/**
 * One sample query receipt (TD-1-09, LN-07).
 *
 * Structural placeholder only. It is a shape example for the offline lookup
 * and provenance resolver; it is not evidence that a run happened. The same
 * object is mirrored in `fixtures/receipt/sample-query-receipt.json`.
 */
export const SAMPLE_QUERY_RECEIPT: Receipt = ReceiptSchema.parse({
  contract_version: "0.1.1",
  receipt_id: "018f4c1e-0000-7000-8000-000000000301",
  kind: "query",
  workspace_id: "018f4c1e-0000-7000-8000-000000000001",
  subject: {
    mission_id: "018f4c1e-0000-7000-8000-000000000103",
    run_id: "018f4c1e-0000-7000-8000-000000000102"
  },
  value: {
    value_number: 0.25,
    numerator: 25,
    denominator: 100,
    unit: "ratio"
  },
  query: {
    query_id: "a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4",
    query_version: "v1",
    metric_contract_version: "metric-activation-v1",
    manifest_hash: "b2c3d4e5b2c3d4e5b2c3d4e5b2c3d4e5b2c3d4e5b2c3d4e5b2c3d4e5b2c3d4e5",
    source_as_of: "2026-11-26T00:00:00.000Z",
    data_age_seconds: 0,
    inputs: { window: "14d" }
  },
  simulated: true,
  issued_at: "2026-11-26T00:00:00.000Z",
  evidence_refs: ["018f4c1e-0000-7000-8000-000000000107"],
  redacted: true
});
