import { z } from "zod";
import {
  CONTRACT_VERSION,
  ContractVersionSchema,
  ErrorActionSchema,
  ErrorCodeSchema,
  IsoDateTimeSchema,
  Sha256Schema,
  type ContractError
} from "@fleqi/domain";

/**
 * Refusal receipt (TD-1-07, LN-06).
 *
 * Source: ARCH §13.4 (what failed, what was protected, what to do) and
 * workflow-and-ui-demo SC-07 ("Distinguish Revise, Blocked and Passed"). A
 * refusal is a first-class, redacted receipt so a blocked action leaves the
 * same audit trail as a completed one.
 */

export const RefusalReceiptSchema = z
  .object({
    contract_version: ContractVersionSchema,
    kind: z.literal("policy"),
    refusal_code: ErrorCodeSchema,
    what_failed: z.string().min(1).max(500),
    what_was_protected: z.string().min(1).max(500),
    retryable: z.boolean(),
    action: ErrorActionSchema,
    reference_id: z.string().min(1).max(200),
    binding_hash: Sha256Schema.optional(),
    redacted: z.literal(true),
    refused_at: IsoDateTimeSchema
  })
  .strict();

export type RefusalReceipt = z.infer<typeof RefusalReceiptSchema>;

/** Build a refusal receipt from a typed contract error. */
export function buildRefusalReceipt(
  error: ContractError,
  refusedAt: string,
  bindingHash?: string
): RefusalReceipt {
  const receipt: RefusalReceipt = {
    contract_version: CONTRACT_VERSION,
    kind: "policy",
    refusal_code: error.code,
    what_failed: error.what_failed,
    what_was_protected: error.what_was_protected,
    retryable: error.retryable,
    action: error.action,
    reference_id: error.reference_id,
    redacted: true,
    refused_at: refusedAt
  };
  if (bindingHash !== undefined) {
    receipt.binding_hash = bindingHash;
  }
  return receipt;
}
