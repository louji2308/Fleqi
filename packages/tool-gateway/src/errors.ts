import { createHash } from "node:crypto";
import { CONTRACT_VERSION } from "@fleqi/domain";
import type { ContractError, ContractResult, ErrorAction, ErrorCode, ValidationIssue } from "@fleqi/domain";

/**
 * One typed failure envelope for every gateway rejection (ARCH 6.3, 13.4).
 * No rejection throws: a caller branches on `ok` and reads stable fields.
 */
export function fail(
  code: ErrorCode,
  whatFailed: string,
  whatWasProtected: string,
  referenceId: string,
  options: { retryable?: boolean; action?: ErrorAction; issues?: ValidationIssue[] } = {}
): ContractResult<never> {
  const error: ContractError = {
    code,
    what_failed: whatFailed,
    retryable: options.retryable ?? false,
    what_was_protected: whatWasProtected,
    action: options.action ?? "none",
    reference_id: referenceId
  };
  if (options.issues !== undefined) error.issues = options.issues;
  return { ok: false, contract_version: CONTRACT_VERSION, error };
}

/** Stable serialisation for input hashes and claim comparisons; key order never changes a digest. */
export function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(",")}}`;
}

/** SHA-256 of the stable form: the only value stored in receipts or idempotency keys. */
export function inputHash(value: unknown): string {
  return createHash("sha256").update(stable(value), "utf8").digest("hex");
}
