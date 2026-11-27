import { describe, expect, it } from "vitest";
import { MAX_REVIEW_ROUNDS, MAX_REVISIONS, nextStateAfterVerdict } from "../src/bounds.js";

describe("nextStateAfterVerdict (ARCH SM-03)", () => {
  it("allows at most two revisions across at most three review rounds", () => {
    expect(MAX_REVISIONS).toBe(2);
    expect(MAX_REVIEW_ROUNDS).toBe(3);
  });

  it("passes on Pass in any round", () => {
    for (const round of [1, 2, 3]) {
      expect(nextStateAfterVerdict(round, "pass")).toEqual({ state: "passed", reason: "pass" });
    }
  });

  it("loops Revise back for revision in rounds 1 and 2", () => {
    expect(nextStateAfterVerdict(1, "revise")).toEqual({ state: "revise", reason: "revise_within_bound" });
    expect(nextStateAfterVerdict(2, "revise")).toEqual({ state: "revise", reason: "revise_within_bound" });
  });

  it("turns a third Revise into Block", () => {
    expect(nextStateAfterVerdict(3, "revise")).toEqual({ state: "blocked", reason: "revision_limit_reached" });
  });

  it("blocks on Block in any round", () => {
    for (const round of [1, 2, 3]) {
      expect(nextStateAfterVerdict(round, "block")).toEqual({ state: "blocked", reason: "block" });
    }
  });

  it("sends a missing verdict to a person, never to passed", () => {
    for (const round of [1, 2, 3]) {
      expect(nextStateAfterVerdict(round, null)).toEqual({ state: "to_person", reason: "no_verdict" });
      expect(nextStateAfterVerdict(round, undefined)).toEqual({ state: "to_person", reason: "no_verdict" });
    }
  });

  it("sends an unknown decision or an out-of-bounds round to a person, never to passed", () => {
    expect(nextStateAfterVerdict(1, "approve")).toEqual({ state: "to_person", reason: "no_verdict" });
    for (const round of [0, 4, 1.5, Number.NaN]) {
      const next = nextStateAfterVerdict(round, "pass");
      expect(next.state).toBe("to_person");
      expect(next.reason).toBe("invalid_round");
    }
  });

  it("walks the full bounded loop: Revise, Revise, Revise ends as Block", () => {
    const states = [1, 2, 3].map((round) => nextStateAfterVerdict(round, "revise").state);
    expect(states).toEqual(["revise", "revise", "blocked"]);
  });
});
