import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CONTRACT_VERSION,
  SeedImportRequestSchema,
  SeedManifestSchema,
  validateContract,
  type ContractResult,
  type SeedManifest,
  type WorkspaceId
} from "@fleqi/domain";
import {
  ASSIGNMENT_APPEND_ONLY,
  ASSIGNMENT_WRITER_ROLE,
  assertDraftHasAssignment,
  buildSeedImportRequest,
  checkSingleWriter,
  findDuplicateAssignmentKeys,
  isSeedUtcAsOf,
  MIGRATION_CATALOGUE_SNAPSHOT,
  seedCliExpectedCounts,
  seedCliInputsView,
  seedCliLineage,
  seedCliOutputsView,
  SEED_IMPORT_TARGET
} from "../src/index.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const domainFixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "domain", "fixtures");

const WORKSPACE_ID = "018f4c1e-0000-7000-8000-000000000001" as WorkspaceId;

function readJson(root: string, relativePath: string): unknown {
  return JSON.parse(readFileSync(join(root, relativePath), "utf8")) as unknown;
}

function readDomainJson(relativePath: string): unknown {
  return readJson(domainFixtureRoot, relativePath);
}

function errorPaths(error: { issues?: { path: string }[] }): string[] {
  return error.issues?.map((issue) => issue.path) ?? [];
}

describe("migration catalogue snapshot (TD-1-03)", () => {
  it("exposes a versioned snapshot sourced from ARCH A8.2/A8.4", () => {
    expect(MIGRATION_CATALOGUE_SNAPSHOT.snapshot_version).toBe("0.1.0");
    expect(MIGRATION_CATALOGUE_SNAPSHOT.source.document).toBe("ARCH");
    expect(MIGRATION_CATALOGUE_SNAPSHOT.source.section).toBe("A8.2/A8.4");
    expect(MIGRATION_CATALOGUE_SNAPSHOT.source.decision).toBe("AD-27");
  });

  it("keeps one writer per table in the frozen snapshot", () => {
    const result = checkSingleWriter(MIGRATION_CATALOGUE_SNAPSHOT.entries);
    expect(result.ok).toBe(true);
  });

  it("refuses a second writer for a table mapped twice", () => {
    const result = checkSingleWriter([
      { store: "results", table: "assignment", writer_role: "code_measure" },
      { store: "results", table: "assignment", writer_role: "code_pipeline" }
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_ROLE_FORBIDDEN");
      expect(result.error.retryable).toBe(false);
      expect(errorPaths(result.error)).toContain("results.assignment");
    }
  });

  it("assigns the single writer for results.assignment", () => {
    const assignment = MIGRATION_CATALOGUE_SNAPSHOT.entries.find(
      (entry) => entry.store === "results" && entry.table === "assignment"
    );
    expect(assignment).toBeDefined();
    expect(assignment?.writer_role).toBe(ASSIGNMENT_WRITER_ROLE);
    expect(ASSIGNMENT_APPEND_ONLY).toBe(true);
  });
});

describe("seed CLI boundary (TD-1-03)", () => {
  const validSeed = readDomainJson("seed/valid.seed-manifest.json") as SeedManifest;
  const invalidSeed = readDomainJson("seed/invalid.seed-manifest.json") as SeedManifest;

  it("accepts the frozen valid seed manifest at the fixed clock", () => {
    const result = buildSeedImportRequest({
      workspace_id: WORKSPACE_ID,
      manifest: validSeed,
      frozen_clock: validSeed.reference_time
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.manifest).toEqual(validSeed);
      expect(result.value.frozen_clock).toBe(validSeed.reference_time);
      expect(result.value.target).toBe(SEED_IMPORT_TARGET);
    }
  });

  it("refuses a frozen clock that differs from the manifest reference_time", () => {
    const result = buildSeedImportRequest({
      workspace_id: WORKSPACE_ID,
      manifest: validSeed,
      frozen_clock: "2026-11-27T00:00:00.000Z"
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_VALIDATION");
      expect(errorPaths(result.error)).toContain("frozen_clock");
    }
  });

  it("refuses the invalid seed manifest at the named failing path", () => {
    const result = buildSeedImportRequest({
      workspace_id: WORKSPACE_ID,
      manifest: invalidSeed,
      frozen_clock: invalidSeed.reference_time
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_VALIDATION");
      expect(errorPaths(result.error)).toContain("manifest.is_simulated");
    }
  });

  it("parses the seed import request contract used by the CLI", () => {
    const parsed = validateContract(SeedImportRequestSchema, {
      contract_version: CONTRACT_VERSION,
      workspace_id: WORKSPACE_ID,
      manifest: validSeed,
      frozen_clock: validSeed.reference_time,
      target: SEED_IMPORT_TARGET
    });
    expect(parsed.ok).toBe(true);
    expect(SeedManifestSchema).toBeDefined();
  });

  it("derives seed CLI inputs, outputs, counts and lineage from the valid manifest", () => {
    const inputs = seedCliInputsView(validSeed);
    expect(inputs).toHaveLength(3);
    expect(inputs[0]?.source).toBe("crm");
    expect(inputs[0]?.simulated).toBe(true);
    expect(inputs[0]?.row_count).toBe(1);

    const outputs = seedCliOutputsView(validSeed);
    expect(outputs).toHaveLength(1);
    expect(outputs[0]?.zone).toBe("raw");
    expect(outputs[0]?.simulated).toBe(true);

    expect(seedCliExpectedCounts(validSeed)).toEqual({
      accounts: 1,
      contacts: 1,
      product_events: 1,
      billing_records: 1
    });

    const lineage = seedCliLineage(validSeed);
    expect(lineage).toHaveLength(1);
    expect(lineage[0]).toEqual({
      entity: "account",
      source_id: "crm:acct_synthetic_0001",
      resolved_id: "acct_synthetic_0001",
      rule: "domain-match"
    });
  });

  it("keeps the frozen demo clock an explicit UTC as-of value", () => {
    expect(isSeedUtcAsOf(validSeed.reference_time)).toBe(true);
  });
});

describe("assignment uniqueness examples (TD-1-03)", () => {
  const validSplit = readJson(fixtureRoot, "assignment/valid.assignment-split.json") as {
    mission_id: string;
    assignments: { mission_id: string; account_id: string }[];
    drafts: { draft_id: string; mission_id: string; account_id: string }[];
  };
  const duplicateKeyFixture = readJson(fixtureRoot, "assignment/invalid.assignment-duplicate-key.json") as { assignments: { mission_id: string; account_id: string }[] };
  const draftBeforeAssignmentFixture = readJson(fixtureRoot, "assignment/invalid.assignment-draft-before-assignment.json") as {
    assignments: { mission_id: string; account_id: string }[];
    drafts: { draft_id: string; mission_id: string; account_id: string }[];
  };

  it("accepts the valid split and finds no duplicate assignment keys", () => {
    const assignments = validSplit.assignments.map((row) => ({
      mission_id: row.mission_id,
      account_id: row.account_id
    }));
    expect(findDuplicateAssignmentKeys(assignments)).toEqual([]);
  });

  it("accepts a draft whose assignment is persisted first", () => {
    const result = assertDraftHasAssignment(
      validSplit.drafts[0] as { draft_id: string; mission_id: string; account_id: string },
      validSplit.assignments
    );
    expect(result.ok).toBe(true);
  });

  it("refuses a duplicate assignment key", () => {
    const duplicates = findDuplicateAssignmentKeys(duplicateKeyFixture.assignments);
    expect(duplicates).toHaveLength(1);
  });

  it("refuses a draft that precedes its assignment", () => {
    const result = assertDraftHasAssignment(
      draftBeforeAssignmentFixture.drafts[0] as { draft_id: string; mission_id: string; account_id: string },
      draftBeforeAssignmentFixture.assignments
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_STATE_CONFLICT");
    }
  });
});
