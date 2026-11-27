import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import { IsoDateTimeSchema, RunIdSchema } from "./ids.js";
import { RunStatusSchema, RunStepSchema, RunStopReasonSchema } from "./run.js";

/**
 * Result and typed error contract.
 *
 * Follows ARCH §13.4 (every error answers what failed, what was protected and
 * what to do), ARCH §7.7 (retry classes) and ARCH §6.3 (token/run/tool
 * rejection names). The envelope lets every producer return one shape and lets
 * a consumer branch on `ok` without exceptions.
 */
export const ErrorCodeSchema = z.enum([
  "E_VALIDATION",
  "E_STALE_DATA",
  "E_SCHEMA_VIOLATION",
  "E_POLICY_BLOCK",
  "E_BUDGET_EXCEEDED",
  "E_APPROVAL_EXPIRED",
  "E_TOKEN_INVALID",
  "E_RUN_CLOSED",
  "E_TOOL_NOT_GRANTED",
  "E_SCOPE_DENIED",
  "E_HOLDOUT_PROTECTED",
  "E_CRITIC_UNAVAILABLE",
  "E_REFUSAL",
  "E_ROLE_FORBIDDEN",
  "E_STATE_CONFLICT",
  "E_ENVIRONMENT_NOT_APPROVED",
  "E_DISPATCH_UNRESOLVED",
  "E_RESET_REFUSED",
  "E_AI_BUDGET_EXHAUSTED",
  "E_PLAN_ENTITLEMENT",
  "E_RATE_LIMITED",
  "E_MATCH_RATE_LOW"
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** Next action offered to the caller or the person, per ARCH §13.4. */
export const ErrorActionSchema = z.enum([
  "retry",
  "check_connection",
  "refresh_data",
  "review_approval",
  "contact_support",
  "none"
]);
export type ErrorAction = z.infer<typeof ErrorActionSchema>;

export const ValidationIssueSchema = z
  .object({
    path: z.string(),
    message: z.string().min(1)
  })
  .strict();
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

export const ContractErrorSchema = z
  .object({
    code: ErrorCodeSchema,
    what_failed: z.string().min(1).max(500),
    retryable: z.boolean(),
    what_was_protected: z.string().min(1).max(500),
    action: ErrorActionSchema,
    reference_id: z.string().min(1).max(200),
    issues: z.array(ValidationIssueSchema).optional()
  })
  .strict();
export type ContractError = z.infer<typeof ContractErrorSchema>;

const okEnvelopeSchema = z
  .object({
    ok: z.literal(true),
    contract_version: ContractVersionSchema,
    value: z.unknown()
  })
  .strict();

const errorEnvelopeSchema = z
  .object({
    ok: z.literal(false),
    contract_version: ContractVersionSchema,
    error: ContractErrorSchema
  })
  .strict();

/** One shape for every operation: success value or typed failure. */
export const OperationResultSchema = z.discriminatedUnion("ok", [okEnvelopeSchema, errorEnvelopeSchema]);
export type OperationResult = z.infer<typeof OperationResultSchema>;

/** Typed result used by `validateContract`; narrows `value` without a cast. */
export type ContractResult<T> =
  | { ok: true; contract_version: z.infer<typeof ContractVersionSchema>; value: T }
  | { ok: false; contract_version: z.infer<typeof ContractVersionSchema>; error: ContractError };

/** Terminal outcome of one run, referencing the step log written by the workflow. */
export const RunResultSchema = z
  .object({
    contract_version: ContractVersionSchema,
    run_id: RunIdSchema,
    status: RunStatusSchema,
    stop_reason: RunStopReasonSchema,
    steps: z.array(RunStepSchema),
    closed_at: IsoDateTimeSchema
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.status === "open") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["status"],
        message: "a run result must describe a closed run"
      });
    }
    if (result.stop_reason === "completed") {
      const failed = result.steps.find((step) => step.status === "failed");
      if (failed !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["steps"],
          message: "a completed run cannot contain a failed step"
        });
      }
    }
  });
export type RunResult = z.infer<typeof RunResultSchema>;
