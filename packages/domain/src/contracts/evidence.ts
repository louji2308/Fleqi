import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import { EnvironmentIdentitySchema } from "./environment.js";
import {
  ActorIdSchema,
  EvidenceIdSchema,
  IsoDateTimeSchema,
  LaneSchema,
  MissionIdSchema,
  RunIdSchema,
  Sha256Schema
} from "./ids.js";

/**
 * Evidence index entry.
 *
 * Follows implementation-plan "Objective exits and gates" (store machine-
 * readable pass/fail, expected and actual, revision, fixture hash, clock,
 * environment, run/mission/intent IDs, mode, redacted receipt, operator and
 * independent verifier), workflow-and-ui-demo SD-04 (mode labels and separate
 * live/recorded/static evidence) and AGENTS.md DOD-08 (a different actor and
 * lane must rerun the delivered revision).
 *
 * The independence rule is enforced here rather than left to prose: a verifier
 * with the same actor or lane as the operator is rejected.
 */
export const ExitIdSchema = z.enum([
  "EX-01",
  "EX-02",
  "EX-03",
  "EX-04",
  "EX-05",
  "EX-06",
  "EX-07",
  "EX-08",
  "EX-09",
  "EX-10",
  "EX-11",
  "EX-12",
  "EX-13"
]);
export type ExitId = z.infer<typeof ExitIdSchema>;

export const EvidenceModeSchema = z.enum([
  "simulated",
  "live",
  "recorded_fallback",
  "static_fallback"
]);
export type EvidenceMode = z.infer<typeof EvidenceModeSchema>;

export const EvidenceOutcomeSchema = z.enum(["pass", "fail", "blocked", "not_run"]);
export type EvidenceOutcome = z.infer<typeof EvidenceOutcomeSchema>;

export const EvidenceOperatorSchema = z
  .object({
    actor_id: ActorIdSchema,
    lane: LaneSchema
  })
  .strict();
export type EvidenceOperator = z.infer<typeof EvidenceOperatorSchema>;

export const EvidenceVerifierSchema = z
  .object({
    actor_id: ActorIdSchema,
    lane: LaneSchema,
    independent: z.boolean(),
    at: IsoDateTimeSchema
  })
  .strict();
export type EvidenceVerifier = z.infer<typeof EvidenceVerifierSchema>;

export const EvidenceFixtureSchema = z
  .object({
    fixture_id: z.string().min(1).max(120),
    sha256: Sha256Schema,
    mode: EvidenceModeSchema
  })
  .strict();
export type EvidenceFixture = z.infer<typeof EvidenceFixtureSchema>;

export const EvidenceRevisionSchema = z
  .object({
    build_revision: z.string().regex(/^[0-9a-f]{7,40}$/, "expected a git revision"),
    contract_version: ContractVersionSchema
  })
  .strict();
export type EvidenceRevision = z.infer<typeof EvidenceRevisionSchema>;

export const EvidenceEntrySchema = z
  .object({
    contract_version: ContractVersionSchema,
    evidence_id: EvidenceIdSchema,
    exit_id: ExitIdSchema,
    item_id: z.string().regex(/^TD-\d+-\d{2}$/, "expected a TODO item ID such as TD-1-02 or TD-10-02"),
    revision: EvidenceRevisionSchema,
    environment: EnvironmentIdentitySchema,
    fixture: EvidenceFixtureSchema,
    clock_as_of: IsoDateTimeSchema,
    run_id: RunIdSchema.optional(),
    mission_id: MissionIdSchema.optional(),
    intent_id: z.string().min(1).max(200).optional(),
    query_id: Sha256Schema.optional(),
    expected: z.string().min(1).max(2000),
    actual: z.string().min(1).max(2000),
    outcome: EvidenceOutcomeSchema,
    redacted_receipt_path: z.string().min(1).max(500),
    operator: EvidenceOperatorSchema,
    verifier: EvidenceVerifierSchema,
    created_at: IsoDateTimeSchema
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (!entry.verifier.independent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verifier", "independent"],
        message: "the verifier must be independent (DOD-08)"
      });
    }
    if (entry.verifier.actor_id === entry.operator.actor_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verifier", "actor_id"],
        message: "the verifier must be a different actor from the operator"
      });
    }
    if (entry.verifier.lane === entry.operator.lane) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verifier", "lane"],
        message: "the verifier must be in a different lane from the operator"
      });
    }
    if (entry.outcome === "pass" && entry.actual.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["actual"],
        message: "a pass must state the observed actual result"
      });
    }
  });
export type EvidenceEntry = z.infer<typeof EvidenceEntrySchema>;

/** The index file a consumer opens: versioned entries plus the packet revision. */
export const EvidenceIndexSchema = z
  .object({
    contract_version: ContractVersionSchema,
    revision: EvidenceRevisionSchema,
    entries: z.array(EvidenceEntrySchema)
  })
  .strict();
export type EvidenceIndex = z.infer<typeof EvidenceIndexSchema>;
