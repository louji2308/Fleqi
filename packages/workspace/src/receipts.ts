import type { DatabaseSync } from "node:sqlite";
import { CONTRACT_VERSION, ReceiptSchema, type Receipt } from "@fleqi/domain";
import { canonicalJson, sha256Hex, uuidFromHex } from "./hash.js";

/**
 * Receipt issuance (ARCH §8.8, §13.9; rendering contract).
 *
 * Receipts are append-only and chained: `chain_hash = sha256(prev_chain + payload_hash)`.
 * The id is content-addressed, so re-rendering the same value reuses its
 * receipt and never grows the chain. A changed value produces a new receipt
 * with its own inputs — which is why a post-touch count can no longer inherit
 * the estimate's numerator.
 */

export type IssueReceiptInput = {
  kind: Receipt["kind"];
  /** Stable key for the value this receipt explains, e.g. `q:activation:v1`. */
  key: string;
  subject: {
    mission_id?: string;
    run_id?: string;
    fact_version_id?: string;
    decision_id?: string;
    intent_id?: string;
    batch_id?: string;
  };
  value?: Receipt["value"];
  query?: {
    queryVersion: string;
    metricVersion: string;
    sourceAsOf: string;
    inputs: Record<string, unknown>;
  };
  issuedAt: string;
  simulated: boolean;
};

export function issueReceipt(
  db: DatabaseSync,
  workspaceId: string,
  manifestHash: string,
  revision: number,
  input: IssueReceiptInput
): Receipt {
  const payloadHash = sha256Hex(
    canonicalJson({
      kind: input.kind,
      key: input.key,
      subject: input.subject,
      value: input.value ?? null,
      query: input.query ?? null
    })
  );

  const receiptId = uuidFromHex(sha256Hex(`${workspaceId}|${input.kind}|${input.key}|${payloadHash}`));

  const existing = db.prepare("SELECT receipt_json FROM receipt WHERE id = ?").get(receiptId) as
    | { receipt_json: string }
    | undefined;

  let receipt: Receipt;
  if (existing) {
    receipt = ReceiptSchema.parse(JSON.parse(existing.receipt_json));
  } else {
    const queryId = sha256Hex(`${input.query?.queryVersion ?? input.key}|${canonicalJson(input.query?.inputs ?? {})}`);
    const last = db
      .prepare("SELECT chain_hash FROM receipt WHERE workspace_id = ? ORDER BY rowid DESC LIMIT 1")
      .get(workspaceId) as { chain_hash: string } | undefined;
    const prevHash = last?.chain_hash ?? null;
    const chainHash = sha256Hex(`${prevHash ?? "genesis"}|${payloadHash}`);

    receipt = ReceiptSchema.parse({
      contract_version: CONTRACT_VERSION,
      receipt_id: receiptId,
      kind: input.kind,
      workspace_id: workspaceId,
      subject: input.subject,
      ...(input.value ? { value: input.value } : {}),
      ...(input.kind === "query"
        ? {
            query: {
              query_id: queryId,
              query_version: input.query?.queryVersion ?? input.key,
              metric_contract_version: input.query?.metricVersion ?? "metric-contract-v1",
              manifest_hash: manifestHash,
              source_as_of: input.query?.sourceAsOf ?? input.issuedAt,
              data_age_seconds: 0,
              inputs: input.query?.inputs ?? {}
            }
          }
        : {}),
      simulated: input.simulated,
      issued_at: input.issuedAt,
      evidence_refs: [],
      redacted: true
    });

    db.prepare(
      `INSERT INTO receipt (id, workspace_id, kind, query_key, subject_json, receipt_json,
        payload_hash, prev_hash, chain_hash, revision, issued_at, simulated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      receipt.receipt_id,
      workspaceId,
      receipt.kind,
      input.key,
      JSON.stringify(receipt.subject),
      JSON.stringify(receipt),
      payloadHash,
      prevHash,
      chainHash,
      revision,
      receipt.issued_at,
      input.simulated ? 1 : 0
    );
  }

  return receipt;
}

export function readReceipt(db: DatabaseSync, receiptId: string, workspaceId?: string): Receipt | null {
  const row = (
    workspaceId
      ? db.prepare("SELECT receipt_json FROM receipt WHERE id = ? AND workspace_id = ?").get(receiptId, workspaceId)
      : db.prepare("SELECT receipt_json FROM receipt WHERE id = ?").get(receiptId)
  ) as { receipt_json: string } | undefined;
  return row ? ReceiptSchema.parse(JSON.parse(row.receipt_json)) : null;
}

export function receiptChainLength(db: DatabaseSync, workspaceId: string): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM receipt WHERE workspace_id = ?").get(workspaceId) as
    | { n: number }
    | undefined;
  return Number(row?.n ?? 0);
}
