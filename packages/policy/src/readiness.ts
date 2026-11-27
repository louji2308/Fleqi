import { z } from "zod";
import {
  CONTRACT_VERSION,
  ContractVersionSchema,
  EnvironmentIdSchema,
  IsoDateTimeSchema,
  ProviderModeSchema,
  ReceiptIdSchema,
  type ContractError,
  type ContractResult
} from "@fleqi/domain";

/**
 * Masked readiness receipt (TD-1-07, LN-06).
 *
 * Source: implementation-plan HP-20–25/HP-30 probes and AGENTS.md ND-11 (no
 * secret in a proof bundle). A readiness receipt may name an environment and a
 * provider mode, but every reference is masked and no credential, account
 * number, ARN, email address or bearer token may appear.
 */

/** Patterns that indicate a secret or an unmasked identifier leaked into a receipt. */
export const SECRET_PATTERNS: readonly { name: string; pattern: RegExp }[] = [
  { name: "aws_access_key", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "aws_arn", pattern: /arn:aws:/ },
  { name: "email_address", pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  { name: "bearer_token", pattern: /Bearer\s+[A-Za-z0-9\-._~+/]{10,}=*/ },
  { name: "api_key", pattern: /(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/ },
  { name: "private_key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ }
];

export const ReadinessStatusSchema = z.enum(["ready", "blocked", "not_run"]);
export type ReadinessStatus = z.infer<typeof ReadinessStatusSchema>;

export const ReadinessCheckSchema = z
  .object({
    name: z.string().min(1).max(120),
    status: ReadinessStatusSchema,
    /** A masked reference such as `aws:****1234` or `secret:****`. */
    masked_ref: z.string().min(1).max(200)
  })
  .strict();

export type ReadinessCheck = z.infer<typeof ReadinessCheckSchema>;

export const MaskedReadinessReceiptSchema = z
  .object({
    contract_version: ContractVersionSchema,
    receipt_id: ReceiptIdSchema,
    environment_id: EnvironmentIdSchema,
    kind: z.literal("policy"),
    provider_mode: ProviderModeSchema,
    checks: z.array(ReadinessCheckSchema).min(1),
    masked: z.literal(true),
    issued_at: IsoDateTimeSchema
  })
  .strict()
  .superRefine((receipt, ctx) => {
    const leaked = findSecretLeaks(receipt);
    for (const leak of leaked) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [leak.path],
        message: `receipt leaks a ${leak.name}; mask it before storing evidence`
      });
    }
  });

export type MaskedReadinessReceipt = z.infer<typeof MaskedReadinessReceiptSchema>;

export interface SecretLeak {
  path: string;
  name: string;
}

/** Recursively scan string values for secret-shaped content. */
export function findSecretLeaks(value: unknown, path = ""): SecretLeak[] {
  const leaks: SecretLeak[] = [];
  if (typeof value === "string") {
    for (const { name, pattern } of SECRET_PATTERNS) {
      if (pattern.test(value)) {
        leaks.push({ path: path || "<root>", name });
      }
    }
    return leaks;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      leaks.push(...findSecretLeaks(item, `${path}[${index}]`));
    });
    return leaks;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      leaks.push(...findSecretLeaks(child, path ? `${path}.${key}` : key));
    }
  }
  return leaks;
}

function leakError(leaks: readonly SecretLeak[]): ContractError {
  return {
    code: "E_POLICY_BLOCK",
    what_failed: `masked readiness receipt contains unmasked content: ${leaks.map((leak) => leak.name).join(", ")}`,
    retryable: false,
    what_was_protected: "no credential, account number, ARN, address or token enters a proof bundle",
    action: "none",
    reference_id: "readiness-receipt",
    issues: leaks.map((leak) => ({
      path: leak.path,
      message: `mask this ${leak.name} before storing the receipt`
    }))
  };
}

/** Validate a candidate readiness receipt and refuse any unmasked content. */
export function validateReadinessReceipt(input: unknown): ContractResult<MaskedReadinessReceipt> {
  const leaks = findSecretLeaks(input);
  if (leaks.length > 0) {
    return { ok: false, contract_version: CONTRACT_VERSION, error: leakError(leaks) };
  }
  const parsed = MaskedReadinessReceiptSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      contract_version: CONTRACT_VERSION,
      error: {
        code: "E_VALIDATION",
        what_failed: "readiness receipt does not match the masked receipt contract",
        retryable: false,
        what_was_protected: "a readiness receipt names only an environment, mode and masked checks",
        action: "none",
        reference_id: "readiness-receipt",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join(".") || "<root>",
          message: issue.message
        }))
      }
    };
  }
  return { ok: true, contract_version: CONTRACT_VERSION, value: parsed.data };
}
