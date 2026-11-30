import type { z } from "zod";
import {
  CONTRACT_VERSION,
  type ContractError,
  type ContractResult,
  type ErrorAction,
  type ErrorCode,
  type ValidationIssue
} from "@fleqi/domain";

/** Typed success envelope using the frozen contract version. */
export function ok<T>(value: T): ContractResult<T> {
  return { ok: true, contract_version: CONTRACT_VERSION, value };
}

/**
 * One typed failure envelope for expected state-machine refusals. No rejection
 * throws: a caller branches on `ok` and reads stable ARCH §13.4 fields.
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

/**
 * Local equivalent of `validateContract` that keeps zod's branded output type.
 * The domain helper widens branded IDs to `string` through `z.ZodType<T>`'s
 * default input parameter; this adapter must not drop those brands.
 */
export function parseSchema<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
  referenceId: string
): ContractResult<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);

  const issues: ValidationIssue[] = parsed.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message
  }));
  const failedPaths = issues.map((issue) => issue.path || "<root>").join(", ");
  return fail("E_VALIDATION", `Contract validation failed at: ${failedPaths}`, "No consumer accepted an unvalidated payload.", referenceId, { issues });
}
