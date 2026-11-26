import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import { EnvironmentIdentitySchema } from "./environment.js";
import {
  ActorIdSchema,
  IsoDateTimeSchema,
  LaneSchema,
  ResetIdSchema,
  Sha256Schema,
  WorkspaceIdSchema
} from "./ids.js";
import { ErrorCodeSchema } from "./result.js";

/**
 * Restricted reset contract.
 *
 * Follows TODO TD-1-08 and implementation-plan EX-01: a reset must refuse an
 * unapproved environment or an unresolved dispatch. Scope is a closed enum, so
 * a caller cannot ask to wipe "everything"; audit, evidence and approval
 * records are always preserved (ARCH §8.11, INV-26).
 */
export const ResetScopeSchema = z.enum([
  "workspace_data",
  "fixture_import",
  "queues",
  "storage_prefix"
]);
export type ResetScope = z.infer<typeof ResetScopeSchema>;

export const DispatchCheckSchema = z
  .object({
    state: z.enum(["resolved", "unresolved"]),
    unresolved_sends: z.number().int().nonnegative(),
    unresolved_workflows: z.number().int().nonnegative()
  })
  .strict();
export type DispatchCheck = z.infer<typeof DispatchCheckSchema>;

export const ResetRequesterSchema = z
  .object({
    actor_id: ActorIdSchema,
    lane: LaneSchema
  })
  .strict();
export type ResetRequester = z.infer<typeof ResetRequesterSchema>;

export const ResetApprovalSchema = z
  .object({
    approval_ref: z.string().min(1).max(200),
    approved_by: ActorIdSchema,
    approved_at: IsoDateTimeSchema
  })
  .strict();
export type ResetApproval = z.infer<typeof ResetApprovalSchema>;

export const ResetRequestSchema = z
  .object({
    contract_version: ContractVersionSchema,
    reset_id: ResetIdSchema,
    environment: EnvironmentIdentitySchema,
    workspace_id: WorkspaceIdSchema,
    scope: ResetScopeSchema,
    fixture: z
      .object({
        fixture_id: z.string().min(1).max(120),
        manifest_hash: Sha256Schema
      })
      .strict(),
    dispatch_check: DispatchCheckSchema,
    reason: z.string().min(1).max(500),
    requested_by: ResetRequesterSchema,
    approval: ResetApprovalSchema,
    mode: z.literal("test_only")
  })
  .strict()
  .superRefine((request, ctx) => {
    if (!request.environment.reset_approved) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["environment", "reset_approved"],
        message: "reset refused: the environment is not approved for reset"
      });
    }
    if (request.dispatch_check.state !== "resolved") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dispatch_check", "state"],
        message: "reset refused: an unresolved dispatch exists"
      });
    }
    if (request.dispatch_check.unresolved_sends > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dispatch_check", "unresolved_sends"],
        message: "reset refused: a send intent is unresolved"
      });
    }
    if (request.dispatch_check.unresolved_workflows > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dispatch_check", "unresolved_workflows"],
        message: "reset refused: a workflow is unresolved"
      });
    }
    if (request.requested_by.actor_id === request.approval.approved_by) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["approval", "approved_by"],
        message: "reset approval must come from a different actor"
      });
    }
  });
export type ResetRequest = z.infer<typeof ResetRequestSchema>;

/** What a reset always leaves intact. */
export const PreservedRecordSchema = z.enum(["audit_log", "evidence_index", "approval_records"]);
export type PreservedRecord = z.infer<typeof PreservedRecordSchema>;

export const ResetOutcomeSchema = z
  .object({
    contract_version: ContractVersionSchema,
    reset_id: ResetIdSchema,
    environment_id: z.string().min(1).max(120),
    status: z.enum(["completed", "refused"]),
    refusal_code: ErrorCodeSchema.optional(),
    cleared: z
      .object({
        rows_deleted: z.number().int().nonnegative(),
        objects_deleted: z.number().int().nonnegative()
      })
      .strict(),
    preserved: z.array(PreservedRecordSchema).min(1),
    completed_at: IsoDateTimeSchema
  })
  .strict()
  .superRefine((outcome, ctx) => {
    if (outcome.status === "refused" && outcome.refusal_code === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["refusal_code"],
        message: "a refused reset must name its refusal code"
      });
    }
    if (outcome.status === "completed" && outcome.refusal_code !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["refusal_code"],
        message: "a completed reset cannot carry a refusal code"
      });
    }
  });
export type ResetOutcome = z.infer<typeof ResetOutcomeSchema>;
