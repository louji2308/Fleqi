import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z, type ZodTypeAny } from "zod";
import {
  AGENT_DB_ROLE,
  AgentNameSchema,
  AgentRunSchema,
  AliasPreflightInputSchema,
  AliasPreflightReceiptSchema,
  BrainSectionSchema,
  CONTRACT_FAMILIES,
  CONTRACT_PACKET,
  CONTRACT_VERSION,
  ConversionStateSchema,
  EnvironmentIdentitySchema,
  EventRecordSchema,
  EvidenceEntrySchema,
  GrantMatrixSchema,
  LeadTierSchema,
  LlmCallSchema,
  MissionTypeSchema,
  OperationResultSchema,
  ReceiptSchema,
  ReplyCategorySchema,
  ResetOutcomeSchema,
  ResetRequestSchema,
  RunTokenClaimsSchema,
  SeedManifestSchema,
  SlotBindingSchema,
  TOOL_SPECS,
  ToolCallSchema,
  VerdictRecordSchema,
  VerdictSubmissionSchema,
  validateContract
} from "../src/index.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(fixtureRoot, relativePath), "utf8")) as unknown;
}

interface ValidCase {
  family: string;
  file: string;
  schema: ZodTypeAny;
}

interface RejectedCase extends ValidCase {
  /** The issue path that must appear, proving the fixture is rejected for the intended reason. */
  expectedPath: string;
  /** Optional text that must appear in the issue at `expectedPath`, to pin the exact reason. */
  expectedMessage?: string;
}

/** Test-local carrier so the five agent catalogues travel as one fixture. */
const AgentEnumsExampleSchema = z
  .object({
    reply_category: ReplyCategorySchema,
    conversion_state: ConversionStateSchema,
    brain_section: BrainSectionSchema,
    mission_type: MissionTypeSchema,
    lead_tier: LeadTierSchema
  })
  .strict();

const validCases: ValidCase[] = [
  { family: "event", file: "event/valid.event-record.json", schema: EventRecordSchema },
  { family: "run-tool-grant", file: "run/valid.agent-run.json", schema: AgentRunSchema },
  { family: "run-tool-grant", file: "run/valid.run-token.json", schema: RunTokenClaimsSchema },
  { family: "run-tool-grant", file: "run/valid.tool-call.json", schema: ToolCallSchema },
  { family: "run-tool-grant", file: "run/valid.grant-matrix.json", schema: GrantMatrixSchema },
  { family: "seed", file: "seed/valid.seed-manifest.json", schema: SeedManifestSchema },
  { family: "result-error", file: "result/valid.operation-result.json", schema: OperationResultSchema },
  { family: "result-error", file: "result/valid.operation-error.json", schema: OperationResultSchema },
  { family: "receipt", file: "receipt/valid.receipt-query.json", schema: ReceiptSchema },
  { family: "receipt", file: "receipt/valid.receipt-fact.json", schema: ReceiptSchema },
  { family: "receipt", file: "receipt/valid.receipt-brain.json", schema: ReceiptSchema },
  { family: "evidence", file: "evidence/valid.evidence-entry.json", schema: EvidenceEntrySchema },
  { family: "environment", file: "environment/valid.environment-identity.json", schema: EnvironmentIdentitySchema },
  { family: "reset", file: "reset/valid.reset-request.json", schema: ResetRequestSchema },
  { family: "reset", file: "reset/valid.reset-outcome.json", schema: ResetOutcomeSchema },
  { family: "tools", file: "tools/valid.create-mission-card-input.json", schema: TOOL_SPECS.create_mission_card.input },
  { family: "tools", file: "tools/valid.propose-fact-input.json", schema: TOOL_SPECS.propose_fact.input },
  { family: "llm", file: "llm/valid.llm-call.json", schema: LlmCallSchema },
  { family: "llm", file: "llm/valid.alias-preflight-input.json", schema: AliasPreflightInputSchema },
  { family: "llm", file: "llm/valid.alias-preflight-receipt.json", schema: AliasPreflightReceiptSchema },
  { family: "verdict", file: "verdict/valid.verdict-revise.json", schema: VerdictSubmissionSchema },
  { family: "verdict", file: "verdict/valid.verdict-record.json", schema: VerdictRecordSchema },
  { family: "slots", file: "slots/valid.slot-binding.json", schema: SlotBindingSchema },
  { family: "agent-enums", file: "agent-enums/valid.agent-enums.json", schema: AgentEnumsExampleSchema }
];

const rejectedCases: RejectedCase[] = [
  {
    family: "event",
    file: "event/invalid.event-record.json",
    schema: EventRecordSchema,
    expectedPath: "is_simulated"
  },
  {
    family: "run-tool-grant",
    file: "run/invalid.run-token.json",
    schema: RunTokenClaimsSchema,
    expectedPath: "aud"
  },
  {
    family: "run-tool-grant",
    file: "run/invalid.tool-call.json",
    schema: ToolCallSchema,
    expectedPath: "latency_ms"
  },
  {
    family: "run-tool-grant",
    file: "run/invalid.grant-matrix.json",
    schema: GrantMatrixSchema,
    expectedPath: "grants.0.level"
  },
  {
    family: "seed",
    file: "seed/invalid.seed-manifest.json",
    schema: SeedManifestSchema,
    expectedPath: "is_simulated"
  },
  {
    family: "result-error",
    file: "result/invalid.operation-error.json",
    schema: OperationResultSchema,
    expectedPath: "error.what_was_protected"
  },
  {
    family: "receipt",
    file: "receipt/invalid.receipt-query.json",
    schema: ReceiptSchema,
    expectedPath: "query"
  },
  {
    family: "receipt",
    file: "receipt/invalid.receipt-fact.json",
    schema: ReceiptSchema,
    expectedPath: "value.claim_text"
  },
  {
    family: "receipt",
    file: "receipt/invalid.receipt-brain.json",
    schema: ReceiptSchema,
    expectedPath: "subject.brain_version_id"
  },
  {
    family: "evidence",
    file: "evidence/invalid.evidence-entry.json",
    schema: EvidenceEntrySchema,
    expectedPath: "verifier.actor_id"
  },
  {
    family: "environment",
    file: "environment/invalid.environment-identity.json",
    schema: EnvironmentIdentitySchema,
    expectedPath: "production"
  },
  {
    family: "reset",
    file: "reset/invalid.reset-request.json",
    schema: ResetRequestSchema,
    expectedPath: "dispatch_check.state"
  },
  {
    family: "reset",
    file: "reset/invalid.reset-unapproved-environment.json",
    schema: ResetRequestSchema,
    expectedPath: "environment.reset_approved"
  },
  {
    family: "reset",
    file: "reset/invalid.reset-outcome.json",
    schema: ResetOutcomeSchema,
    expectedPath: "refusal_code"
  },
  {
    family: "tools",
    file: "tools/invalid.create-mission-card-recipient.json",
    schema: TOOL_SPECS.create_mission_card.input,
    expectedPath: "",
    expectedMessage: "recipient"
  },
  {
    family: "tools",
    file: "tools/invalid.propose-fact-trust-without-source.json",
    schema: TOOL_SPECS.propose_fact.input,
    expectedPath: "trust_source_document_id"
  },
  {
    family: "llm",
    file: "llm/invalid.llm-call.json",
    schema: LlmCallSchema,
    expectedPath: "usage.input_tokens"
  },
  {
    family: "llm",
    file: "llm/invalid.alias-preflight-input.json",
    schema: AliasPreflightInputSchema,
    expectedPath: "spend_ceiling_usd"
  },
  {
    family: "llm",
    file: "llm/invalid.alias-preflight-receipt.json",
    schema: AliasPreflightReceiptSchema,
    expectedPath: "redacted"
  },
  {
    family: "verdict",
    file: "verdict/invalid.verdict-revise-without-rule.json",
    schema: VerdictSubmissionSchema,
    expectedPath: "rule_id"
  },
  {
    family: "verdict",
    file: "verdict/invalid.verdict-record-reviewer-not-critic.json",
    schema: VerdictRecordSchema,
    expectedPath: "reviewer_alias"
  },
  {
    family: "slots",
    file: "slots/invalid.slot-binding.json",
    schema: SlotBindingSchema,
    expectedPath: "slot_id"
  },
  {
    family: "agent-enums",
    file: "agent-enums/invalid.agent-enums.json",
    schema: AgentEnumsExampleSchema,
    expectedPath: "reply_category"
  }
];

describe("contract packet version", () => {
  it("exports a semver draft version", () => {
    expect(CONTRACT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(CONTRACT_VERSION).toBe("0.2.0");
  });

  it("describes all thirteen contract families", () => {
    expect(CONTRACT_PACKET.contract_version).toBe(CONTRACT_VERSION);
    expect(CONTRACT_PACKET.item).toBe("TD-1-02");
    expect(CONTRACT_PACKET.families).toHaveLength(13);
    const ids = CONTRACT_PACKET.families.map((family) => family.id);
    expect(new Set(ids).size).toBe(13);
    expect(ids.slice(8)).toEqual(["tools", "llm", "verdict", "slots", "agent-enums"]);
  });

  it("keeps the fixture packet index in step with the source", () => {
    const packet = readJson("packet.json") as {
      contract_version: string;
      sources_of_truth: string;
      families: Array<{ family: string; valid: string[]; rejected: string[] }>;
    };
    expect(packet.contract_version).toBe(CONTRACT_VERSION);
    expect(packet.sources_of_truth).toBe(CONTRACT_PACKET.sources_of_truth);
    expect(packet.families.map((family) => family.family)).toEqual(
      CONTRACT_FAMILIES.map((family) => family.id)
    );
    expect(packet.families).toHaveLength(13);

    for (const family of packet.families) {
      expect(family.valid.length, `${family.family} needs a valid fixture`).toBeGreaterThan(0);
      expect(family.rejected.length, `${family.family} needs a rejected fixture`).toBeGreaterThan(0);
      for (const file of [...family.valid, ...family.rejected]) {
        expect(existsSync(join(fixtureRoot, file)), `missing fixture ${file}`).toBe(true);
      }
    }

    const covered = new Set([...validCases, ...rejectedCases].map((testCase) => testCase.file));
    const listed = packet.families.flatMap((family) => [...family.valid, ...family.rejected]);
    expect(listed.filter((file) => !covered.has(file))).toEqual([]);
  });
});

describe("agent roles", () => {
  it("maps every logical agent to its exact ARCH §8.4 DB role", () => {
    expect(AGENT_DB_ROLE).toEqual({
      buyer_brain: "agent_brain",
      conversion_analyst: "agent_analyst",
      conversion_orchestrator: "agent_orchestrator",
      lead_followup: "agent_followup",
      conversion_messenger: "agent_messenger",
      critic: "agent_critic"
    });
    expect(Object.keys(AGENT_DB_ROLE).sort()).toEqual([...AgentNameSchema.options].sort());
    expect(Object.values(AGENT_DB_ROLE).sort()).toEqual([
      "agent_analyst",
      "agent_brain",
      "agent_critic",
      "agent_followup",
      "agent_messenger",
      "agent_orchestrator"
    ]);
  });
});

describe("evidence item ids", () => {
  it("accepts a multi-digit phase item id", () => {
    const entry = readJson("evidence/valid.evidence-entry.json") as Record<string, unknown>;
    const result = validateContract(EvidenceEntrySchema, { ...entry, item_id: "TD-10-02" });
    expect(result.ok, result.ok ? "" : JSON.stringify(result.error)).toBe(true);
  });
});

describe("valid fixtures", () => {
  for (const testCase of validCases) {
    it(`parses ${testCase.file}`, () => {
      const result = validateContract(testCase.schema, readJson(testCase.file));
      expect(result.ok, result.ok ? "" : JSON.stringify(result.error)).toBe(true);

      if (result.ok) {
        const value = result.value as Record<string, unknown>;
        if ("contract_version" in value) {
          expect(value.contract_version).toBe(CONTRACT_VERSION);
        }
      }
    });
  }
});

describe("rejected fixtures", () => {
  for (const testCase of rejectedCases) {
    it(`rejects ${testCase.file} with a typed error at ${testCase.expectedPath}`, () => {
      const result = validateContract(testCase.schema, readJson(testCase.file), testCase.file);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("E_VALIDATION");
        expect(result.error.retryable).toBe(false);
        expect(result.error.what_was_protected.length).toBeGreaterThan(0);
        expect(result.error.reference_id).toBe(testCase.file);
        const paths = result.error.issues?.map((issue) => issue.path) ?? [];
        expect(paths, JSON.stringify(result.error.issues)).toContain(testCase.expectedPath);
        if (testCase.expectedMessage !== undefined) {
          const messages = (result.error.issues ?? [])
            .filter((issue) => issue.path === testCase.expectedPath)
            .map((issue) => issue.message);
          expect(messages.join(" | ")).toContain(testCase.expectedMessage);
        }
      }
    });
  }
});
