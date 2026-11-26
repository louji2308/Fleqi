import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import { IsoDateTimeSchema, SeedIdSchema, Sha256Schema, WorkspaceIdSchema } from "./ids.js";

/**
 * Seed manifest contract.
 *
 * Follows implementation-plan WV-0 "Clock and seed jobs" (generator inputs:
 * seed, synthetic site, account/event schema, reference time, metric version;
 * outputs: versioned snapshots, hash, expected counts; empty-workspace import)
 * and workflow-and-ui-demo SD-02 (RNG seed, fixture hash, sample site, UTC
 * as-of clock, input snapshots, metric definition, `is_simulated = true`).
 *
 * The seed is always simulated. ARCH §8.8 and INV-29 require the flag to travel
 * with every derived record, so `is_simulated` is the literal `true` here.
 */
export const SeedSourceSchema = z.enum(["crm", "product_events", "billing", "sample_site"]);
export type SeedSource = z.infer<typeof SeedSourceSchema>;

export const SeedZoneSchema = z.enum(["raw", "normalised", "resolved", "verified"]);
export type SeedZone = z.infer<typeof SeedZoneSchema>;

export const SeedInputSchema = z
  .object({
    source: SeedSourceSchema,
    snapshot_uri: z.string().min(1).max(500),
    sha256: Sha256Schema,
    row_count: z.number().int().nonnegative(),
    simulated: z.literal(true)
  })
  .strict();
export type SeedInput = z.infer<typeof SeedInputSchema>;

export const SeedOutputSchema = z
  .object({
    zone: SeedZoneSchema,
    manifest_uri: z.string().min(1).max(500),
    sha256: Sha256Schema,
    row_count: z.number().int().nonnegative(),
    simulated: z.literal(true)
  })
  .strict();
export type SeedOutput = z.infer<typeof SeedOutputSchema>;

/** Structural counts the importer must match. Values are fixture data, not product claims. */
export const SeedExpectedCountsSchema = z
  .object({
    accounts: z.number().int().nonnegative(),
    contacts: z.number().int().nonnegative(),
    product_events: z.number().int().nonnegative(),
    billing_records: z.number().int().nonnegative()
  })
  .strict();
export type SeedExpectedCounts = z.infer<typeof SeedExpectedCountsSchema>;

/** Deterministic identity-resolution provenance (ARCH §8.9). */
export const SeedLineageLinkSchema = z
  .object({
    entity: z.enum(["account", "contact"]),
    source_id: z.string().min(1).max(200),
    resolved_id: z.string().min(1).max(200),
    rule: z.string().min(1).max(200)
  })
  .strict();
export type SeedLineageLink = z.infer<typeof SeedLineageLinkSchema>;

export const SeedManifestSchema = z
  .object({
    contract_version: ContractVersionSchema,
    seed_id: SeedIdSchema,
    rng_seed: z.string().min(1).max(200),
    reference_time: IsoDateTimeSchema,
    sample_site: z.string().url().max(500),
    metric_contract_version: z.string().min(1).max(120),
    inputs: z.array(SeedInputSchema).min(1),
    outputs: z.array(SeedOutputSchema).min(1),
    expected_counts: SeedExpectedCountsSchema,
    lineage: z.array(SeedLineageLinkSchema),
    is_simulated: z.literal(true)
  })
  .strict();
export type SeedManifest = z.infer<typeof SeedManifestSchema>;

/** Import is only legal into an empty workspace at the frozen clock (SD-02). */
export const SeedImportRequestSchema = z
  .object({
    contract_version: ContractVersionSchema,
    workspace_id: WorkspaceIdSchema,
    manifest: SeedManifestSchema,
    frozen_clock: IsoDateTimeSchema,
    target: z.literal("empty_workspace")
  })
  .strict()
  .superRefine((request, ctx) => {
    if (request.manifest.reference_time !== request.frozen_clock) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["frozen_clock"],
        message: "frozen clock must equal the manifest reference_time"
      });
    }
  });
export type SeedImportRequest = z.infer<typeof SeedImportRequestSchema>;
