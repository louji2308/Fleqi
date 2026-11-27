import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION, FORBIDDEN_TOOL_INPUT_KEYS } from "@fleqi/domain";
import { forbiddenKeys, idsAllowed, noUnslottedDigits } from "../src/index.js";

describe("noUnslottedDigits", () => {
  it("passes text whose numbers are slots", () => {
    const result = noUnslottedDigits([{ path: "a", text: "{{n:stalled_rate}} of accounts stop." }]);
    expect(result.ok).toBe(true);
    expect(result.contract_version).toBe(CONTRACT_VERSION);
  });

  it("fails with E_SCHEMA_VIOLATION naming each offending field", () => {
    const result = noUnslottedDigits([
      { path: "a", text: "clean" },
      { path: "b", text: "stalls at step 3" },
      { path: "c", text: "{{n:ok}} then 40%" }
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
      expect(result.error.issues?.map((issue) => issue.path)).toEqual(["b", "c"]);
      expect(result.error.retryable).toBe(false);
    }
  });

  it("does not echo the model text in the error", () => {
    const result = noUnslottedDigits([{ path: "b", text: "secret 9 text" }]);
    expect(JSON.stringify(result)).not.toContain("secret 9 text");
  });
});

describe("idsAllowed", () => {
  it("passes ids on the allow-list, as array or set", () => {
    expect(idsAllowed(["a", "b"], ["a", "b", "c"]).ok).toBe(true);
    expect(idsAllowed(["a"], new Set(["a"])).ok).toBe(true);
    expect(idsAllowed([], []).ok).toBe(true);
  });

  it("fails with E_SCHEMA_VIOLATION and a path for each unlisted id", () => {
    const result = idsAllowed(["a", { id: "x", path: "plans.0.lead_id" }, "y"], ["a"]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_SCHEMA_VIOLATION");
      expect(result.error.issues?.map((issue) => issue.path)).toEqual(["plans.0.lead_id", "[2]"]);
    }
  });

  it("fails closed on an empty allow-list", () => {
    expect(idsAllowed(["a"], []).ok).toBe(false);
  });
});

describe("forbiddenKeys", () => {
  it("passes clean output, including values that look like keys", () => {
    expect(forbiddenKeys({ a: { b: [{ c: "recipient" }] }, role_play: 1 }).ok).toBe(true);
    expect(forbiddenKeys("recipient").ok).toBe(true);
    expect(forbiddenKeys(null).ok).toBe(true);
  });

  it("blocks every forbidden key at any depth with E_POLICY_BLOCK", () => {
    for (const key of FORBIDDEN_TOOL_INPUT_KEYS) {
      const result = forbiddenKeys({ outer: [{ inner: { [key]: "x" } }] });
      expect(result.ok, key).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("E_POLICY_BLOCK");
        expect(result.error.issues?.[0]?.path).toBe(`outer.0.inner.${key}`);
      }
    }
  });

  it("reports every offending key, not only the first", () => {
    const result = forbiddenKeys({ to: "a", nested: { send_at: "b" } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.issues?.map((issue) => issue.path)).toEqual(["to", "nested.send_at"]);
  });
});
