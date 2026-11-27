import { describe, expect, it } from "vitest";
import { VerdictSubmissionSchema, collectSchemaKeys } from "@fleqi/domain";
import {
  CRITIC_REVIEW_OUTPUT_VERSION,
  CRITIC_REVIEW_PROMPT_ID,
  CriticReviewOutputSchema,
  HANDLER_SET_INDEPENDENCE_FIELDS,
  parseCriticOutput
} from "../src/output.js";
import { loadFixture } from "./fixtures.js";

describe("critic.review output schema v1.0.0", () => {
  it("is versioned and named after the prompt", () => {
    expect(CRITIC_REVIEW_OUTPUT_VERSION).toBe("1.0.0");
    expect(CRITIC_REVIEW_PROMPT_ID).toBe("critic.review");
  });

  it("reuses the domain VerdictSubmissionSchema instead of redefining it", () => {
    expect(CriticReviewOutputSchema).toBe(VerdictSubmissionSchema);
  });

  it("has no field the model could use to assert independence", () => {
    const keys = collectSchemaKeys(CriticReviewOutputSchema);
    expect(keys.sort()).toEqual(
      ["decision", "draft_id", "end", "offending_span", "reason", "review_round", "rule_id", "start"].sort()
    );
    for (const field of HANDLER_SET_INDEPENDENCE_FIELDS) {
      expect(keys).not.toContain(field);
    }
  });

  it.each(["verdicts/valid.pass.json", "verdicts/valid.revise.json", "verdicts/valid.block.json"])(
    "accepts %s",
    (path) => {
      const result = parseCriticOutput(loadFixture(path));
      expect(result.ok).toBe(true);
    }
  );

  it.each([
    ["verdicts/invalid.revise-without-rule.json", "rule_id"],
    ["verdicts/invalid.pass-with-span.json", "offending_span"],
    ["verdicts/invalid.carries-independence.json", ""]
  ])("rejects %s as a schema violation", (path, issuePath) => {
    const result = parseCriticOutput(loadFixture(path));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
    expect(result.error.retryable).toBe(false);
    const paths = (result.error.issues ?? []).map((issue) => issue.path);
    if (issuePath !== "") expect(paths).toContain(issuePath);
    else expect(result.error.issues?.length ?? 0).toBeGreaterThan(0);
  });

  it("rejects every handler-set independence field when the model sends it", () => {
    const base = loadFixture("verdicts/valid.pass.json") as Record<string, unknown>;
    for (const field of HANDLER_SET_INDEPENDENCE_FIELDS) {
      const result = parseCriticOutput({ ...base, [field]: "tier" });
      expect(result.ok, field).toBe(false);
    }
  });

  it("rejects a block without an offending span and a non-object", () => {
    const block = loadFixture("verdicts/valid.block.json") as Record<string, unknown>;
    expect(parseCriticOutput({ ...block, offending_span: null }).ok).toBe(false);
    expect(parseCriticOutput("pass").ok).toBe(false);
    expect(parseCriticOutput(null).ok).toBe(false);
  });
});
