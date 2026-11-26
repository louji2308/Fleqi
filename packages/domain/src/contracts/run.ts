import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import {
  IsoDateTimeSchema,
  MissionIdSchema,
  RunIdSchema,
  Sha256Schema,
  ToolCallIdSchema,
  WorkspaceIdSchema
} from "./ids.js";

/**
 * Agent run, run token, tool call and grant contracts.
 *
 * Follows ARCH §6.1 (agent definition tuple and DB roles), §6.3 (EdDSA run
 * token claims and the checks that reject them), §6.4 (tool contract standard
 * and `results.tool_call` fields), §8.4 (grant matrix levels) and §16.6
 * (44 tools and 46 grants are frozen; a change needs an ADR).
 *
 * This packet deliberately does not enumerate the frozen tool or grant names.
 * The authoritative list lives in ARCH §4.3/§8.4 and in the
 * `packages/tool-gateway` snapshot test; inventing names here would fork it.
 */

/** Frozen tool count from ARCH §16.6 (44 tool names). */
export const FROZEN_TOOL_COUNT = 44;

/**
 * Frozen tool-grant count from ARCH §16.6 (46 grants over the 44 tools).
 * This is NOT the number of rows in the ARCH §8.4 store matrix.
 */
export const FROZEN_TOOL_GRANT_COUNT = 46;

/**
 * Logical runtime agent labels from ARCH §6.1. Postgres roles are not derived
 * mechanically from these labels; use AGENT_DB_ROLE for the exact §8.4/§20
 * role names.
 */
export const AgentNameSchema = z.enum([
  "buyer_brain",
  "conversion_analyst",
  "conversion_orchestrator",
  "lead_followup",
  "conversion_messenger",
  "critic"
]);
export type AgentName = z.infer<typeof AgentNameSchema>;

/** Logical agent label to exact Postgres role (ARCH §8.4, §20). */
export const AGENT_DB_ROLE = {
  buyer_brain: "agent_brain",
  conversion_analyst: "agent_analyst",
  conversion_orchestrator: "agent_orchestrator",
  lead_followup: "agent_followup",
  conversion_messenger: "agent_messenger",
  critic: "agent_critic"
} as const satisfies Record<AgentName, string>;
export type AgentDbRole = (typeof AGENT_DB_ROLE)[AgentName];

/** Stores from OF §3 / ARCH §8.2. */
export const StoreNameSchema = z.enum([
  "warehouse",
  "brain",
  "diagnostics",
  "missions_library",
  "ledger",
  "templates_drafts",
  "verdict",
  "results_audit",
  "platform_settings"
]);
export type StoreName = z.infer<typeof StoreNameSchema>;

/** Access levels from the ARCH §8.4 grant matrix legend. */
export const GrantLevelSchema = z.enum(["write", "read", "view", "totals", "none"]);
export type GrantLevel = z.infer<typeof GrantLevelSchema>;

/**
 * Tool name. The 44 concrete names are frozen in ARCH §4.3 and enforced by the
 * tool-gateway snapshot test, not duplicated in this draft packet.
 */
export const ToolNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,63}$/, "expected a lowercase snake_case tool name");
export type ToolName = z.infer<typeof ToolNameSchema>;

/** Run token claims, exactly the shape in ARCH §6.3. */
export const RunTokenClaimsSchema = z
  .object({
    iss: z.literal("fleqi-workflow-engine"),
    sub: RunIdSchema,
    aud: z.literal("tool-gateway"),
    workspace_id: WorkspaceIdSchema,
    agent: AgentNameSchema,
    tool_allowlist: z.array(ToolNameSchema).min(1),
    write_scopes: z.array(StoreNameSchema),
    mission_id: MissionIdSchema.optional(),
    exp: z.number().int().positive(),
    jti: z.string().min(1).max(200),
    kid: z.string().min(1).max(200)
  })
  .strict();
export type RunTokenClaims = z.infer<typeof RunTokenClaimsSchema>;

/** Why the workflow engine started the run. Concrete trigger names stay in `ref` (OF §4). */
export const RunTriggerSchema = z
  .object({
    kind: z.enum(["schedule", "event", "human_confirmation", "recovery"]),
    ref: z.string().min(1).max(200)
  })
  .strict();
export type RunTrigger = z.infer<typeof RunTriggerSchema>;

/** Stop reasons from ARCH §7.7 error classes plus normal completion. */
export const RunStopReasonSchema = z.enum([
  "completed",
  "transient_exhausted",
  "schema_violation",
  "policy_block",
  "budget_exceeded",
  "approval_expired",
  "stale_data",
  "refusal",
  "token_invalid",
  "critic_unavailable",
  "holdout_protected",
  "cancelled"
]);
export type RunStopReason = z.infer<typeof RunStopReasonSchema>;

export const RunStatusSchema = z.enum(["open", "closed"]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

/** `results.agent_run` row (ARCH §6.2, §8.2). */
export const AgentRunSchema = z
  .object({
    contract_version: ContractVersionSchema,
    run_id: RunIdSchema,
    workspace_id: WorkspaceIdSchema,
    mission_id: MissionIdSchema.optional(),
    agent: AgentNameSchema,
    trigger: RunTriggerSchema,
    status: RunStatusSchema,
    stop_reason: RunStopReasonSchema.optional(),
    jti: z.string().min(1).max(200),
    build_id: z.string().min(1).max(200),
    started_at: IsoDateTimeSchema,
    closed_at: IsoDateTimeSchema.optional()
  })
  .strict()
  .superRefine((run, ctx) => {
    if (run.status === "closed" && run.stop_reason === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stop_reason"],
        message: "a closed run must name its stop reason"
      });
    }
    if (run.status === "closed" && run.closed_at === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closed_at"],
        message: "a closed run must carry closed_at"
      });
    }
    if (run.status === "open" && run.stop_reason !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stop_reason"],
        message: "an open run cannot have a stop reason"
      });
    }
  });
export type AgentRun = z.infer<typeof AgentRunSchema>;

export const RunStepStatusSchema = z.enum(["ok", "failed", "skipped"]);
export type RunStepStatus = z.infer<typeof RunStepStatusSchema>;

/** `results.run_step` row referenced by ARCH §6.2 and §13.5. */
export const RunStepSchema = z
  .object({
    run_id: RunIdSchema,
    step_index: z.number().int().nonnegative(),
    name: z.string().min(1).max(200),
    status: RunStepStatusSchema,
    error_code: z.string().min(1).max(80).optional(),
    started_at: IsoDateTimeSchema,
    ended_at: IsoDateTimeSchema.optional()
  })
  .strict()
  .superRefine((step, ctx) => {
    if (step.status === "failed" && step.error_code === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["error_code"],
        message: "a failed step must name its error code"
      });
    }
  });
export type RunStep = z.infer<typeof RunStepSchema>;

/** `results.tool_call` row (ARCH §6.4). Idempotent on (run_id, tool, input_hash). */
export const ToolCallOutcomeSchema = z.enum(["ok", "denied", "error"]);
export type ToolCallOutcome = z.infer<typeof ToolCallOutcomeSchema>;

export const ToolCallSchema = z
  .object({
    contract_version: ContractVersionSchema,
    tool_call_id: ToolCallIdSchema,
    workspace_id: WorkspaceIdSchema,
    run_id: RunIdSchema,
    tool: ToolNameSchema,
    input_hash: Sha256Schema,
    row_count: z.number().int().nonnegative(),
    outcome: ToolCallOutcomeSchema,
    latency_ms: z.number().int().nonnegative(),
    error_code: z.string().min(1).max(80).optional(),
    called_at: IsoDateTimeSchema
  })
  .strict()
  .superRefine((call, ctx) => {
    if (call.outcome !== "ok" && call.error_code === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["error_code"],
        message: "a denied or errored tool call must name its error code"
      });
    }
  });
export type ToolCall = z.infer<typeof ToolCallSchema>;

/** One row of the ARCH §8.4 grant matrix. */
export const AgentGrantSchema = z
  .object({
    agent: AgentNameSchema,
    store: StoreNameSchema,
    level: GrantLevelSchema
  })
  .strict();
export type AgentGrant = z.infer<typeof AgentGrantSchema>;

/**
 * A grant snapshot. The packet validates shape and duplicate pairs only.
 * The authoritative ARCH §8.4 matrix content is checked by the
 * `packages/tool-gateway` snapshot test. There is no row cap here: the frozen
 * 46 in ARCH §16.6 counts tool grants in §4.3, not store-matrix rows.
 */
export const GrantMatrixSchema = z
  .object({
    contract_version: ContractVersionSchema,
    grants: z.array(AgentGrantSchema).min(1)
  })
  .strict()
  .superRefine((matrix, ctx) => {
    const seen = new Set<string>();
    matrix.grants.forEach((grant, index) => {
      const key = `${grant.agent}:${grant.store}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["grants", index],
          message: `duplicate grant for ${key}`
        });
      }
      seen.add(key);
    });
  });
export type GrantMatrix = z.infer<typeof GrantMatrixSchema>;
