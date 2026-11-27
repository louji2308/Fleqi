import type { z } from "zod";
import { CONTRACT_VERSION, type ContractError, type ContractResult } from "@fleqi/domain";

/**
 * Parse a contract and keep the schema's *output* type.
 *
 * `@fleqi/domain`'s `validateContract` infers `T` from the schema's input side,
 * which loses branded IDs (for example `EnvironmentId`). This local helper
 * preserves the output type while returning the same typed failure envelope.
 * It does not change any shared shape.
 */
export function parseContract<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
  referenceId: string
): ContractResult<z.infer<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, contract_version: CONTRACT_VERSION, value: parsed.data };
  }

  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.join(".") || "<root>",
    message: issue.message
  }));
  const error: ContractError = {
    code: "E_VALIDATION",
    what_failed: `contract validation failed for ${referenceId} at ${issues
      .map((issue) => issue.path)
      .join(", ")}`,
    retryable: false,
    what_was_protected: "a typed contract boundary",
    action: "none",
    reference_id: referenceId,
    issues
  };
  return { ok: false, contract_version: CONTRACT_VERSION, error };
}
