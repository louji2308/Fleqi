import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import {
  BrainVersionIdSchema,
  EvidenceIdSchema,
  FactVersionIdSchema,
  IsoDateTimeSchema,
  MissionIdSchema,
  ReceiptIdSchema,
  RunIdSchema,
  Sha256Schema,
  WorkspaceIdSchema
} from "./ids.js";

/**
 * Receipt contract.
 *
 * Follows ARCH §13.9 (any displayed number, claim or fact resolves to its
 * query run, fact version or brain version with run time, data age and value;
 * model reasoning and confidence never appear), ARCH §8.8 (`query_id`, manifest
 * hash, metric version, simulated flag) and the receipt rules in
 * workflow-and-ui-demo (query ID, mission/run, source/as-of time, metric
 * version, inputs, numerator/denominator; replay shows the original run
 * separately).
 *
 * A fact receipt carries `fact_version_id` plus the quoted `claim_text`; a
 * brain receipt carries `brain_version_id`. Text never overloads
 * `value_number`.
 *
 * A receipt is always redacted: addresses, tokens, provider payloads and
 * holdout identities are not part of this shape.
 */
export const ReceiptKindSchema = z.enum([
  "query",
  "fact",
  "brain",
  "approval",
  "send",
  "tool_call",
  "policy",
  "run",
  "assignment",
  "freshness"
]);
export type ReceiptKind = z.infer<typeof ReceiptKindSchema>;

export const ReceiptSubjectSchema = z
  .object({
    mission_id: MissionIdSchema.optional(),
    run_id: RunIdSchema.optional(),
    fact_version_id: FactVersionIdSchema.optional(),
    brain_version_id: BrainVersionIdSchema.optional(),
    decision_id: z.string().min(1).max(200).optional(),
    intent_id: z.string().min(1).max(200).optional(),
    batch_id: z.string().min(1).max(200).optional()
  })
  .strict();
export type ReceiptSubject = z.infer<typeof ReceiptSubjectSchema>;

export const ReceiptValueSchema = z
  .object({
    value_number: z.number().optional(),
    numerator: z.number().int().nonnegative().optional(),
    denominator: z.number().int().nonnegative().optional(),
    /** A claim or fact quoted by the receipt. Never a substitute for a number. */
    claim_text: z.string().min(1).max(2000).optional(),
    unit: z.string().min(1).max(40).optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasNumerator = value.numerator !== undefined;
    const hasDenominator = value.denominator !== undefined;
    if (hasNumerator !== hasDenominator) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasNumerator ? "denominator" : "numerator"],
        message: "numerator and denominator must appear together"
      });
    }
    if (value.denominator !== undefined && value.denominator === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["denominator"],
        message: "denominator must be greater than zero"
      });
    }
  });
export type ReceiptValue = z.infer<typeof ReceiptValueSchema>;

export const ReceiptQuerySchema = z
  .object({
    query_id: Sha256Schema,
    query_version: z.string().min(1).max(120),
    metric_contract_version: z.string().min(1).max(120),
    manifest_hash: Sha256Schema,
    source_as_of: IsoDateTimeSchema,
    data_age_seconds: z.number().int().nonnegative(),
    inputs: z.record(z.unknown())
  })
  .strict();
export type ReceiptQuery = z.infer<typeof ReceiptQuerySchema>;

/** The original run shown beside a replay (workflow-and-ui-demo receipt rule). */
export const ReceiptOriginalRunSchema = z
  .object({
    run_id: RunIdSchema,
    at: IsoDateTimeSchema,
    fixture_id: z.string().min(1).max(120)
  })
  .strict();
export type ReceiptOriginalRun = z.infer<typeof ReceiptOriginalRunSchema>;

export const ReceiptSchema = z
  .object({
    contract_version: ContractVersionSchema,
    receipt_id: ReceiptIdSchema,
    kind: ReceiptKindSchema,
    workspace_id: WorkspaceIdSchema,
    subject: ReceiptSubjectSchema,
    value: ReceiptValueSchema.optional(),
    query: ReceiptQuerySchema.optional(),
    simulated: z.boolean(),
    issued_at: IsoDateTimeSchema,
    evidence_refs: z.array(EvidenceIdSchema),
    redacted: z.literal(true),
    original_run: ReceiptOriginalRunSchema.optional()
  })
  .strict()
  .superRefine((receipt, ctx) => {
    const subjectKeys = Object.values(receipt.subject).filter((value) => value !== undefined);
    if (subjectKeys.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["subject"],
        message: "a receipt must name at least one mission, run, fact, brain, decision, intent or batch"
      });
    }
    if (receipt.kind === "query") {
      if (receipt.query === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["query"],
          message: "a query receipt must carry its query block"
        });
      }
      if (receipt.value === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["value"],
          message: "a query receipt must carry the displayed value"
        });
      }
    }
    if (receipt.kind !== "query" && receipt.query !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["query"],
        message: "only a query receipt carries a query block"
      });
    }
    if (receipt.kind === "fact") {
      if (receipt.subject.fact_version_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["subject", "fact_version_id"],
          message: "a fact receipt must name its fact version"
        });
      }
      if (receipt.value?.claim_text === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["value", "claim_text"],
          message: "a fact receipt must quote the claim text it resolves"
        });
      }
    }
    if (receipt.kind === "brain" && receipt.subject.brain_version_id === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["subject", "brain_version_id"],
        message: "a brain receipt must name its brain version"
      });
    }
  });
export type Receipt = z.infer<typeof ReceiptSchema>;
