import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ErrorCodeSchema, FORBIDDEN_TOOL_INPUT_KEYS } from "@fleqi/domain";
import {
  WRITER_OUTPUT_SPECS,
  WRITER_PROMPT_IDS,
  validateAgentOutput,
  type ValidationContext,
  type WriterPromptId
} from "../src/index.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const AGENT_DIRS = ["brain", "analyst", "orchestrator", "followup", "messenger"] as const;

interface FixtureFile {
  prompt_id: WriterPromptId;
  description: string;
  expected_error_code?: string;
  expected_issue?: { path?: string; message_contains?: string };
  context: ValidationContext;
  output: unknown;
}

interface LoadedFixture {
  agent: string;
  name: string;
  body: FixtureFile;
}

function loadFixtures(): LoadedFixture[] {
  return AGENT_DIRS.flatMap((agent) =>
    readdirSync(join(fixtureRoot, agent))
      .filter((file) => file.endsWith(".json"))
      .map((name) => ({
        agent,
        name,
        body: JSON.parse(readFileSync(join(fixtureRoot, agent, name), "utf8")) as FixtureFile
      }))
  );
}

const fixtures = loadFixtures();
const valid = fixtures.filter((fixture) => fixture.name.startsWith("valid."));
const invalid = fixtures.filter((fixture) => fixture.name.startsWith("invalid."));

describe("writer output fixtures", () => {
  it("covers every agent with at least one valid and one rejected fixture", () => {
    for (const agent of AGENT_DIRS) {
      expect(valid.filter((fixture) => fixture.agent === agent).length, `${agent} valid`).toBeGreaterThanOrEqual(1);
      expect(invalid.filter((fixture) => fixture.agent === agent).length, `${agent} invalid`).toBeGreaterThanOrEqual(1);
    }
  });

  it("covers every writer prompt with a valid fixture", () => {
    const covered = new Set(valid.map((fixture) => fixture.body.prompt_id));
    for (const id of WRITER_PROMPT_IDS) {
      expect(covered.has(id), `valid fixture for ${id}`).toBe(true);
    }
  });

  it("names a known error code on every rejected fixture", () => {
    for (const fixture of invalid) {
      expect(ErrorCodeSchema.safeParse(fixture.body.expected_error_code).success, fixture.name).toBe(true);
    }
  });

  it.each(valid.map((fixture) => [`${fixture.agent}/${fixture.name}`, fixture] as const))(
    "accepts %s",
    (_label, fixture) => {
      const result = validateAgentOutput(fixture.body.prompt_id, fixture.body.output, fixture.body.context);
      expect(result.ok, JSON.stringify(result.ok ? null : result.error)).toBe(true);
    }
  );

  it.each(invalid.map((fixture) => [`${fixture.agent}/${fixture.name}`, fixture] as const))(
    "rejects %s with its named code",
    (_label, fixture) => {
      const result = validateAgentOutput(fixture.body.prompt_id, fixture.body.output, fixture.body.context);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(fixture.body.expected_error_code);
      const expected = fixture.body.expected_issue;
      if (expected !== undefined) {
        const issues = result.error.issues ?? [];
        const match = issues.some(
          (issue) =>
            (expected.path === undefined || issue.path === expected.path) &&
            (expected.message_contains === undefined || issue.message.includes(expected.message_contains))
        );
        expect(match, `no issue matches ${JSON.stringify(expected)} in ${JSON.stringify(issues)}`).toBe(true);
      }
    }
  );
});

type Json = Record<string, unknown> | unknown[];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function setAtPath(root: Json, dotted: string, update: (current: unknown) => unknown): void {
  const parts = dotted.split(".");
  let node = root as Record<string, unknown>;
  for (const part of parts.slice(0, -1)) {
    node = node[part] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1] as string;
  node[last] = update(node[last]);
}

function textPaths(promptId: WriterPromptId, output: unknown): string[] {
  const spec = WRITER_OUTPUT_SPECS[promptId];
  const parsed = spec.schema.parse(output);
  return (spec.rules.textFields as (value: unknown) => Array<{ path: string }>)(parsed).map((field) => field.path);
}

describe("digit rule covers every declared text field", () => {
  it.each(valid.map((fixture) => [`${fixture.agent}/${fixture.name}`, fixture] as const))(
    "%s: a bare digit in any text field is rejected",
    (_label, fixture) => {
      const paths = textPaths(fixture.body.prompt_id, fixture.body.output);
      for (const where of paths) {
        const mutated = clone(fixture.body.output) as Json;
        setAtPath(mutated, where, (current) => `${String(current).slice(0, 20)} 7`);
        const result = validateAgentOutput(fixture.body.prompt_id, mutated, fixture.body.context);
        expect(result.ok, `${where} accepted a digit`).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
        }
      }
    }
  );

  it("treats non-ASCII digits as digits", () => {
    const fixture = valid.find((candidate) => candidate.body.prompt_id === "orchestrator.lesson");
    expect(fixture).toBeDefined();
    const mutated = clone(fixture?.body.output) as Json;
    setAtPath(mutated, "lesson", () => "It helped in \u0663 cases.");
    const result = validateAgentOutput("orchestrator.lesson", mutated, (fixture as LoadedFixture).body.context);
    expect(result.ok).toBe(false);
  });
});

describe("forbidden keys are policy blocks at any depth", () => {
  const followupPlan = valid.find((fixture) => fixture.body.prompt_id === "followup.plan") as LoadedFixture;

  it.each([...FORBIDDEN_TOOL_INPUT_KEYS])("blocks %s nested inside a plan", (key) => {
    const mutated = clone(followupPlan.body.output) as { plans: Array<Record<string, unknown>> };
    (mutated.plans[0] as Record<string, unknown>)[key] = "x";
    const result = validateAgentOutput("followup.plan", mutated, followupPlan.body.context);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("E_POLICY_BLOCK");
  });

  it("matches keys case-insensitively", () => {
    const mutated = clone(followupPlan.body.output) as { plans: Array<Record<string, unknown>> };
    (mutated.plans[0] as Record<string, unknown>)["Recipient"] = "x";
    const result = validateAgentOutput("followup.plan", mutated, followupPlan.body.context);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("E_POLICY_BLOCK");
  });
});

describe("allow-lists fail closed", () => {
  it("rejects a required id kind with no allow-list supplied", () => {
    const fixture = valid.find((candidate) => candidate.body.prompt_id === "orchestrator.shortlist") as LoadedFixture;
    const result = validateAgentOutput("orchestrator.shortlist", fixture.body.output, { allowedIds: {} });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
      expect(result.error.issues?.[0]?.message).toContain("failing closed");
    }
  });

  it("returns E_VALIDATION for a prompt id with no registered schema", () => {
    const result = validateAgentOutput("followup.recheck" as WriterPromptId, {}, { allowedIds: {} });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("E_VALIDATION");
  });

  it("rejects a non-object output as a schema violation, not an exception", () => {
    for (const bad of [null, "text", 7, []]) {
      const result = validateAgentOutput("orchestrator.decide", bad, { allowedIds: {} });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
    }
  });
});
