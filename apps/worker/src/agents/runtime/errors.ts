import {
  CONTRACT_VERSION,
  type ContractError,
  type ContractResult,
  type ErrorCode,
  type RunStopReason,
  type ValidationIssue
} from "@fleqi/domain";
import { canonicalJson, sha256Hex } from "@fleqi/llm";

export function ok<T>(value: T): ContractResult<T> {
  return { ok: true, contract_version: CONTRACT_VERSION, value };
}

export function err(
  code: ErrorCode,
  whatFailed: string,
  whatWasProtected: string,
  referenceId: string,
  issues?: readonly ValidationIssue[]
): ContractError {
  return {
    code,
    what_failed: whatFailed.slice(0, 500),
    retryable: false,
    what_was_protected: whatWasProtected.slice(0, 500),
    action: "none",
    reference_id: referenceId.slice(0, 200),
    ...(issues === undefined || issues.length === 0 ? {} : { issues: [...issues] })
  };
}

export function fail<T = never>(error: ContractError): ContractResult<T> {
  return { ok: false, contract_version: CONTRACT_VERSION, error };
}

/** Idempotency key part of a tool call (ARCH 6.4): sha256 of the canonical JSON of the input. */
export function toolInputHash(input: unknown): string {
  return sha256Hex(canonicalJson(input));
}

/** Typed stop reason for an error code (ARCH 7.7, agent-build-plan 8.4). */
export function stopReasonFor(code: ErrorCode): RunStopReason {
  switch (code) {
    case "E_SCHEMA_VIOLATION":
    case "E_VALIDATION":
      return "schema_violation";
    case "E_POLICY_BLOCK":
    case "E_TOOL_NOT_GRANTED":
    case "E_SCOPE_DENIED":
    case "E_ROLE_FORBIDDEN":
    case "E_PLAN_ENTITLEMENT":
    case "E_ENVIRONMENT_NOT_APPROVED":
      return "policy_block";
    case "E_BUDGET_EXCEEDED":
    case "E_AI_BUDGET_EXHAUSTED":
      return "budget_exceeded";
    case "E_TOKEN_INVALID":
    case "E_RUN_CLOSED":
      return "token_invalid";
    case "E_CRITIC_UNAVAILABLE":
      return "critic_unavailable";
    case "E_REFUSAL":
      return "refusal";
    case "E_HOLDOUT_PROTECTED":
      return "holdout_protected";
    case "E_STALE_DATA":
    case "E_MATCH_RATE_LOW":
      return "stale_data";
    case "E_APPROVAL_EXPIRED":
      return "approval_expired";
    default:
      return "transient_exhausted";
  }
}
