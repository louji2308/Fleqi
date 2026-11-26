import {
  CONTRACT_VERSION,
  SeedImportRequestSchema,
  validateContract,
  type ContractResult,
  type IsoDateTime,
  type SeedExpectedCounts,
  type SeedImportRequest,
  type SeedInput,
  type SeedLineageLink,
  type SeedManifest,
  type SeedOutput,
  type WorkspaceId
} from "@fleqi/domain";

/**
 * Seed CLI boundary (TD-1-03, LN-02; WV-0 clock and seed jobs).
 *
 * The frozen typed packet in `packages/domain` already carries the seed
 * manifest: inputs with source/snapshot_uri/sha256/row_count/is_simulated,
 * outputs with zone/manifest_uri/sha256/row_count/is_simulated, expected
 * counts, lineage links, the fixed reference time and the RNG seed. The CLI
 * here only wires the frozen clock and the empty-workspace import gate; it does
 * NOT duplicate the packet schemas.
 */

/** The only legal import target for a seed manifest (workflow-and-ui-demo SD-02). */
export const SEED_IMPORT_TARGET = "empty_workspace";

export interface SeedImportRequestInput {
  workspace_id: WorkspaceId;
  /** Untrusted manifest payload; parsed here, never cast. */
  manifest: unknown;
  /** Frozen as-of clock; must equal the manifest reference_time. */
  frozen_clock: IsoDateTime;
}

export function buildSeedImportRequest(
  input: SeedImportRequestInput
): ContractResult<SeedImportRequest> {
  const request = {
    contract_version: CONTRACT_VERSION,
    workspace_id: input.workspace_id,
    manifest: input.manifest,
    frozen_clock: input.frozen_clock,
    target: SEED_IMPORT_TARGET
  };
  return validateContract(SeedImportRequestSchema, request as unknown, "seed-import") as ContractResult<SeedImportRequest>;
}

export interface SeedCliInputView {
  source: SeedInput["source"];
  snapshot_uri: string;
  sha256: string;
  row_count: number;
  simulated: true;
}

export interface SeedCliOutputView {
  zone: SeedOutput["zone"];
  manifest_uri: string;
  sha256: string;
  row_count: number;
  simulated: true;
}

export interface SeedCliExpectedCountsView extends SeedExpectedCounts {}

export interface SeedCliLineageView {
  entity: SeedLineageLink["entity"];
  source_id: string;
  resolved_id: string;
  rule: string;
}

/** CLI-facing input snapshot view derived from the frozen manifest. */
export function seedCliInputsView(manifest: SeedManifest): readonly SeedCliInputView[] {
  return manifest.inputs.map((input) => ({
    source: input.source,
    snapshot_uri: input.snapshot_uri,
    sha256: input.sha256,
    row_count: input.row_count,
    simulated: input.simulated
  }));
}

/** CLI-facing output snapshot view derived from the frozen manifest. */
export function seedCliOutputsView(manifest: SeedManifest): readonly SeedCliOutputView[] {
  return manifest.outputs.map((output) => ({
    zone: output.zone,
    manifest_uri: output.manifest_uri,
    sha256: output.sha256,
    row_count: output.row_count,
    simulated: output.simulated
  }));
}

/** Structural expected counts carried by the frozen manifest. */
export function seedCliExpectedCounts(manifest: SeedManifest): SeedCliExpectedCountsView {
  return manifest.expected_counts;
}

/** Deterministic identity-resolution provenance carried by the frozen manifest. */
export function seedCliLineage(manifest: SeedManifest): readonly SeedCliLineageView[] {
  return manifest.lineage.map((link) => ({
    entity: link.entity,
    source_id: link.source_id,
    resolved_id: link.resolved_id,
    rule: link.rule
  }));
}

/** UTC as-of clock pattern for the frozen demo clock (SD-02). */
export const SEED_UTC_AS_OF_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function isSeedUtcAsOf(value: string): boolean {
  return SEED_UTC_AS_OF_PATTERN.test(value);
}

/**
 * Fields the seed CLI cannot derive from the frozen packet alone. They stay
 * explicit so the independent reviewer sees the named gaps instead of silent
 * gaps: snapshot bytes behind a snapshot_uri, the manifest content hash, the
 * recomputed expected counts and generator-side assignment lineage.
 */
export const SEED_CLI_PENDING_FIELDS: readonly string[] = [
  "snapshot_bytes.sha256",
  "manifest_content_hash",
  "expected_counts.recomputed",
  "assignment.lineage.from_generator"
];
