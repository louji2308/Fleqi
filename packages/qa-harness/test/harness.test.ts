import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ContractError, EvidenceEntry, EvidenceRevision } from "@fleqi/domain";
import { ResetIdSchema } from "@fleqi/domain";
import {
  ALWAYS_PRESERVED,
  assertEqual,
  buildEvidenceEntry,
  buildEvidenceIndex,
  executeReset,
  refusedOutcome,
  runPinned,
  summarize,
  type ResetPort
} from "../src/index.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(join(fixtureRoot, relative), "utf8")) as unknown;
}

function issuePaths(error: ContractError): string[] {
  return (error.issues ?? []).map((issue) => issue.path);
}

const COMPLETED_AT = "2026-11-26T00:15:00.000Z";

function makePort(): { port: ResetPort; calls: { scope: string; workspaceId: string }[] } {
  const calls: { scope: string; workspaceId: string }[] = [];
  const port: ResetPort = {
    clear(scope, workspaceId) {
      calls.push({ scope, workspaceId });
      return { rows_deleted: 42, objects_deleted: 3 };
    }
  };
  return { port, calls };
}

describe("restricted reset harness (TD-1-08)", () => {
  it("completes a clean reset and always preserves audit, evidence and approvals", () => {
    const { port, calls } = makePort();
    const result = executeReset(readJson("reset/valid.reset-request.json"), port, COMPLETED_AT);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe("completed");
      expect(result.value.cleared).toEqual({ rows_deleted: 42, objects_deleted: 3 });
      expect(result.value.preserved).toEqual([...ALWAYS_PRESERVED]);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]?.scope).toBe("fixture_import");
  });

  it("refuses an unapproved environment before touching the port", () => {
    const { port, calls } = makePort();
    const result = executeReset(
      readJson("reset/invalid.reset-unapproved-environment.json"),
      port,
      COMPLETED_AT
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_ENVIRONMENT_NOT_APPROVED");
      expect(issuePaths(result.error)).toContain("environment.reset_approved");
    }
    expect(calls).toHaveLength(0);
  });

  it("refuses an unresolved dispatch before touching the port", () => {
    const { port, calls } = makePort();
    const result = executeReset(
      readJson("reset/invalid.reset-unresolved-dispatch.json"),
      port,
      COMPLETED_AT
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_DISPATCH_UNRESOLVED");
      expect(issuePaths(result.error)).toContain("dispatch_check");
    }
    expect(calls).toHaveLength(0);
  });

  it("refuses a malformed request with a reset refusal, not a pass", () => {
    const { port } = makePort();
    const valid = readJson("reset/valid.reset-request.json") as Record<string, unknown>;
    const { reset_id: _omitted, ...malformed } = valid;
    const result = executeReset(malformed, port, COMPLETED_AT);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_RESET_REFUSED");
    }
  });

  it("builds an auditable refused outcome that names its code", () => {
    const result = executeReset(
      readJson("reset/invalid.reset-unapproved-environment.json"),
      makePort().port,
      COMPLETED_AT
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const outcome = refusedOutcome(
        ResetIdSchema.parse("018f4c1e-0000-7000-8000-000000000108"),
        "env_local_wv0",
        result.error,
        COMPLETED_AT
      );
      expect(outcome.ok).toBe(true);
      if (outcome.ok) {
        expect(outcome.value.status).toBe("refused");
        expect(outcome.value.refusal_code).toBe("E_ENVIRONMENT_NOT_APPROVED");
        expect(outcome.value.cleared).toEqual({ rows_deleted: 0, objects_deleted: 0 });
      }
    }
  });

  it("repeats the adverse cases deterministically for an independent rerun", () => {
    const cases = [
      ["reset/invalid.reset-unapproved-environment.json", "E_ENVIRONMENT_NOT_APPROVED"],
      ["reset/invalid.reset-unresolved-dispatch.json", "E_DISPATCH_UNRESOLVED"]
    ] as const;

    for (const [fixture, expectedCode] of cases) {
      const first = executeReset(readJson(fixture), makePort().port, COMPLETED_AT);
      const second = executeReset(readJson(fixture), makePort().port, COMPLETED_AT);
      expect(first.ok).toBe(false);
      expect(second.ok).toBe(false);
      if (!first.ok && !second.ok) {
        expect(first.error.code).toBe(expectedCode);
        expect(second.error.code).toBe(expectedCode);
      }
    }
  });
});

describe("pinned run and assertions (TD-1-08)", () => {
  const evidence = readJson("evidence/valid.evidence-entry.json") as EvidenceEntry;
  const pin = {
    fixture_id: evidence.fixture.fixture_id,
    fixture_sha256: evidence.fixture.sha256,
    build_revision: evidence.revision.build_revision,
    mode: evidence.fixture.mode,
    clock_as_of: evidence.clock_as_of,
    environment: evidence.environment
  };

  it("records fixture, revision, mode and clock with the outcome", () => {
    const result = runPinned(pin, "reset-clean", () => ({ status: "completed" }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.pin.fixture_id).toBe(evidence.fixture.fixture_id);
      expect(result.value.pin.mode).toBe("simulated");
      expect(result.value.started_at).toBe(evidence.clock_as_of);
      expect(result.value.outcome).toEqual({ status: "completed" });
    }
  });

  it("rejects a pin whose build revision is not a git revision", () => {
    const result = runPinned({ ...pin, build_revision: "not-a-revision" }, "bad", () => null);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_VALIDATION");
      expect(issuePaths(result.error)).toContain("build_revision");
    }
  });

  it("records expected and actual for every assertion", () => {
    const assertions = [
      assertEqual("reset status", "completed", "completed"),
      assertEqual("rows cleared", "42", "41")
    ];
    expect(assertions[0]?.pass).toBe(true);
    expect(assertions[1]?.pass).toBe(false);
    expect(summarize(assertions)).toEqual({ total: 2, passed: 1, failed: 1, pass: false });
  });
});

describe("evidence index (TD-1-08)", () => {
  it("builds a valid evidence entry with an independent verifier", () => {
    const result = buildEvidenceEntry(readJson("evidence/valid.evidence-entry.json"));
    expect(result.ok).toBe(true);
  });

  it("refuses a self-review entry and names every independence path", () => {
    const result = buildEvidenceEntry(readJson("evidence/invalid.evidence-same-actor.json"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const paths = issuePaths(result.error);
      expect(paths).toContain("verifier.independent");
      expect(paths).toContain("verifier.actor_id");
      expect(paths).toContain("verifier.lane");
    }
  });

  it("indexes entries under one revision", () => {
    const entry = buildEvidenceEntry(readJson("evidence/valid.evidence-entry.json"));
    expect(entry.ok).toBe(true);
    if (entry.ok) {
      const revision: EvidenceRevision = {
        build_revision: "082492b",
        contract_version: "0.1.1"
      };
      const index = buildEvidenceIndex(revision, [entry.value]);
      expect(index.ok).toBe(true);
      if (index.ok) {
        expect(index.value.entries).toHaveLength(1);
        expect(index.value.revision.build_revision).toBe("082492b");
      }
    }
  });
});
