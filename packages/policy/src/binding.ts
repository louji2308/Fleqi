import { createHash } from "node:crypto";
import { CONTRACT_VERSION, type ContractError, type ContractResult } from "@fleqi/domain";

/**
 * Reviewer binding hash (TD-1-07, LN-06).
 *
 * Source: ARCH §13.9 and workflow-and-ui-demo SC-08 ("Display full binding hash
 * on demand", "Confirm this exact email"). The hash binds exactly the fields a
 * reviewer approved. If any approved field changes after approval, the stored
 * hash no longer matches and the send path must stop (fail closed).
 *
 * Only approved fields enter the digest. Writer reasoning, draft history and
 * model confidence are deliberately absent from `APPROVED_REVIEW_FIELDS`; they
 * are not merely unhashed, they are not part of the reviewer payload at all.
 */

/** Closed list of fields a reviewer may approve and the hash covers. */
export const APPROVED_REVIEW_FIELDS = [
  "draft_id",
  "mission_id",
  "recipient_alias",
  "subject",
  "body",
  "footer",
  "claim_refs",
  "evidence_refs",
  "policy_ref"
] as const;

export type ApprovedReviewField = (typeof APPROVED_REVIEW_FIELDS)[number];

export interface ApprovedReviewPayload {
  draft_id: string;
  mission_id: string;
  recipient_alias: string;
  subject: string;
  body: string;
  footer: string;
  claim_refs: string[];
  evidence_refs: string[];
  policy_ref: string;
}

/** Deterministic JSON: object keys sorted at every depth, arrays kept in order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = canonicalize(source[key]);
    }
    return sorted;
  }
  return value;
}

/** Project a payload onto the closed approved-field list, in a stable order. */
export function projectApprovedFields(payload: ApprovedReviewPayload): Record<ApprovedReviewField, unknown> {
  const projected = {} as Record<ApprovedReviewField, unknown>;
  for (const field of APPROVED_REVIEW_FIELDS) {
    projected[field] = payload[field];
  }
  return projected;
}

/** SHA-256 over the approved fields only. Lowercase hex, matching `Sha256Schema`. */
export function computeBindingHash(payload: ApprovedReviewPayload): string {
  return createHash("sha256").update(canonicalJson(projectApprovedFields(payload)), "utf8").digest("hex");
}

export function bindingMismatchError(payload: ApprovedReviewPayload): ContractError {
  return {
    code: "E_STALE_DATA",
    what_failed: `binding hash mismatch for draft ${payload.draft_id}: an approved field changed after review`,
    retryable: false,
    what_was_protected: "the exact content and recipient the reviewer approved",
    action: "refresh_data",
    reference_id: payload.draft_id,
    issues: [
      {
        path: "binding_hash",
        message: "recompute the binding hash and require a fresh review before any send"
      }
    ]
  };
}

/**
 * Compare the hash a reviewer approved with the hash of the current payload.
 * A mismatch is `E_STALE_DATA`, never a silent pass.
 */
export function verifyBindingHash(
  payload: ApprovedReviewPayload,
  expectedHash: string
): ContractResult<{ binding_hash: string }> {
  const computed = computeBindingHash(payload);
  if (computed !== expectedHash) {
    return { ok: false, contract_version: CONTRACT_VERSION, error: bindingMismatchError(payload) };
  }
  return { ok: true, contract_version: CONTRACT_VERSION, value: { binding_hash: computed } };
}
