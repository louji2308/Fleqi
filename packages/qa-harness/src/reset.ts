import {
  CONTRACT_VERSION,
  ResetOutcomeSchema,
  ResetRequestSchema,
  type ContractError,
  type ContractResult,
  type PreservedRecord,
  type ResetId,
  type ResetOutcome,
  type ResetRequest
} from "@fleqi/domain";
import { parseContract } from "./parse.js";

/**
 * Restricted reset harness (TD-1-08, LN-05).
 *
 * Source: `ResetRequestSchema` in `@fleqi/domain` (ARCH §8.11, INV-26,
 * implementation-plan EX-01). A reset must refuse an unapproved environment or
 * an unresolved dispatch. Audit, evidence and approval records are always
 * preserved, so the harness never reports a scope that could wipe them.
 */

/** Records a reset never clears. */
export const ALWAYS_PRESERVED: readonly PreservedRecord[] = [
  "audit_log",
  "evidence_index",
  "approval_records"
];

export interface ClearResult {
  rows_deleted: number;
  objects_deleted: number;
}

/** The storage side effect, injected so tests can run without a database. */
export interface ResetPort {
  clear(scope: ResetRequest["scope"], workspaceId: string): ClearResult;
}

function refusal(
  code: ContractError["code"],
  whatFailed: string,
  whatWasProtected: string,
  referenceId: string,
  path: string,
  message: string
): ContractError {
  return {
    code,
    what_failed: whatFailed,
    retryable: false,
    what_was_protected: whatWasProtected,
    action: "none",
    reference_id: referenceId,
    issues: [{ path, message }]
  };
}

/**
 * Map a schema rejection to the reset-specific refusal code a caller can act
 * on. Approval and dispatch failures are named; everything else stays a reset
 * refusal, never a generic validation pass.
 */
export function classifyResetFailure(error: ContractError): ContractError {
  const paths = (error.issues ?? []).map((issue) => issue.path);
  if (paths.some((path) => path === "environment.reset_approved")) {
    return refusal(
      "E_ENVIRONMENT_NOT_APPROVED",
      "reset refused: the environment is not approved for reset",
      "the environment approval that authorises a destructive reset",
      error.reference_id,
      "environment.reset_approved",
      "obtain an approved environment before requesting a reset"
    );
  }
  if (paths.some((path) => path === "dispatch_check" || path.startsWith("dispatch_check."))) {
    return refusal(
      "E_DISPATCH_UNRESOLVED",
      "reset refused: an unresolved dispatch exists",
      "no send or workflow may be silently discarded by a reset",
      error.reference_id,
      "dispatch_check",
      "resolve every send and workflow before requesting a reset"
    );
  }
  return refusal(
    "E_RESET_REFUSED",
    `reset refused: ${error.what_failed}`,
    "a reset runs only from a valid, approved request",
    error.reference_id,
    "<root>",
    "correct the reset request and retry"
  );
}

/** Build the auditable refused outcome a caller stores beside a rejection. */
export function refusedOutcome(
  resetId: ResetId,
  environmentId: string,
  error: ContractError,
  completedAt: string
): ContractResult<ResetOutcome> {
  const outcome = {
    contract_version: CONTRACT_VERSION,
    reset_id: resetId,
    environment_id: environmentId,
    status: "refused" as const,
    refusal_code: error.code,
    cleared: { rows_deleted: 0, objects_deleted: 0 },
    preserved: [...ALWAYS_PRESERVED],
    completed_at: completedAt
  };
  return parseContract(ResetOutcomeSchema, outcome, "reset-outcome");
}

/**
 * Validate, then execute a restricted reset through the injected port.
 * A refused request returns `ok: false` with a named code; nothing is cleared.
 */
export function executeReset(
  request: unknown,
  port: ResetPort,
  completedAt: string
): ContractResult<ResetOutcome> {
  const parsed = parseContract(ResetRequestSchema, request, "reset");
  if (!parsed.ok) {
    return { ok: false, contract_version: CONTRACT_VERSION, error: classifyResetFailure(parsed.error) };
  }

  const cleared = port.clear(parsed.value.scope, parsed.value.workspace_id);
  const outcome = {
    contract_version: CONTRACT_VERSION,
    reset_id: parsed.value.reset_id,
    environment_id: parsed.value.environment.environment_id,
    status: "completed" as const,
    cleared,
    preserved: [...ALWAYS_PRESERVED],
    completed_at: completedAt
  };
  return parseContract(ResetOutcomeSchema, outcome, "reset-outcome");
}
