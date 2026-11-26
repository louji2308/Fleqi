import type { z } from "zod";
import type { ContractError } from "./contracts/result.js";
import { CONTRACT_VERSION } from "./version.js";
import type { ContractResult } from "./contracts/result.js";

/**
 * Validate untrusted input against a contract and return a typed result.
 *
 * Parse, never cast (TT §3). A rejection carries the ARCH §13.4 error fields
 * plus the failing paths, so a consumer can show "what failed" without
 * inspecting a Zod error.
 */
export function validateContract<T>(
  schema: z.ZodType<T>,
  input: unknown,
  referenceId = "contract-validation"
): ContractResult<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, contract_version: CONTRACT_VERSION, value: parsed.data };
  }

  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message
  }));
  const failedPaths = issues.map((issue) => issue.path || "<root>").join(", ");

  const error: ContractError = {
    code: "E_VALIDATION",
    what_failed: `Contract validation failed at: ${failedPaths}`,
    retryable: false,
    what_was_protected: "No consumer accepted an unvalidated payload.",
    action: "none",
    reference_id: referenceId,
    issues
  };

  return { ok: false, contract_version: CONTRACT_VERSION, error };
}
