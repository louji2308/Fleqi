import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import {
  EnvironmentIdSchema,
  IsoDateTimeSchema,
  Sha256Schema
} from "./ids.js";

/**
 * Environment identity contract.
 *
 * Follows implementation-plan "Infrastructure and profile": one isolated,
 * nonproduction cloud environment for the live candidate; local/CI uses
 * ephemeral role-separated databases and provider doubles. Every evidence
 * record must name the environment, build revision, fixture digest and clock
 * it was captured under.
 *
 * `production` is the literal `false`: this packet has no production profile.
 * `cloud_account_ref` is masked and must never contain an account number,
 * credential or ARN.
 */
export const EnvironmentKindSchema = z.enum(["local", "ci", "sandbox", "stage_equivalent"]);
export type EnvironmentKind = z.infer<typeof EnvironmentKindSchema>;

/** HP labels: local double, actual sandbox, or live provider. */
export const ProviderModeSchema = z.enum(["local_double", "sandbox", "live"]);
export type ProviderMode = z.infer<typeof ProviderModeSchema>;

export const EnvironmentIdentitySchema = z
  .object({
    contract_version: ContractVersionSchema,
    environment_id: EnvironmentIdSchema,
    kind: EnvironmentKindSchema,
    cloud_account_ref: z
      .string()
      .regex(/^aws:\*{4}[0-9]{4}$/, "expected a masked account reference such as aws:****1234"),
    region: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/, "expected an AWS region code"),
    build_revision: z.string().regex(/^[0-9a-f]{7,40}$/, "expected a git revision"),
    fixture_digest: Sha256Schema,
    clock_as_of: IsoDateTimeSchema,
    provider_mode: ProviderModeSchema,
    production: z.literal(false),
    reset_approved: z.boolean(),
    reset_approval_ref: z.string().min(1).max(200).optional()
  })
  .strict()
  .superRefine((environment, ctx) => {
    if (environment.reset_approved && environment.reset_approval_ref === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reset_approval_ref"],
        message: "a reset-approved environment must name its approval reference"
      });
    }
    if (!environment.reset_approved && environment.reset_approval_ref !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reset_approval_ref"],
        message: "an approval reference requires reset_approved = true"
      });
    }
  });
export type EnvironmentIdentity = z.infer<typeof EnvironmentIdentitySchema>;
