import { describe, expect, it } from "vitest";
import { kestrelFixture } from "../src/data/fixture";

/**
 * OF §5 formula cross-check: difference in paid rates between the assigned
 * arms, 95% Wald interval, scaled to the reference population. This test
 * recomputes the displayed estimate from the counts; it never accepts a typed
 * label.
 */
function estimate(
  control: { assigned: number; paid: number },
  treatment: { assigned: number; paid: number },
  scale: number
) {
  const pc = control.paid / control.assigned;
  const pt = treatment.paid / treatment.assigned;
  const se = Math.sqrt((pc * (1 - pc)) / control.assigned + (pt * (1 - pt)) / treatment.assigned);
  const margin = 1.96 * se;
  return {
    value: Math.round((pt - pc) * scale),
    low: Math.round((pt - pc - margin) * scale),
    high: Math.round((pt - pc + margin) * scale)
  };
}

describe("OF §5 reference case", () => {
  it("reproduces +24 with an interval of −24…+72 from 168/800 and 36/200", () => {
    const result = estimate({ assigned: 800, paid: 36 }, { assigned: 800, paid: 168 }, 800);
    // The 36/200 arm is scaled to 800 for the rate comparison.
    const reference = estimate({ assigned: 200, paid: 36 }, { assigned: 800, paid: 168 }, 800);
    expect(reference).toEqual({ value: 24, low: -24, high: 72 });
    expect(result.value).toBeGreaterThan(0);
  });
});

describe("demo results fixture", () => {
  it("records exactly the estimate its arm counts produce", () => {
    const control = kestrelFixture.results.arms.find((arm) => arm.arm === "control");
    const treatment = kestrelFixture.results.arms.find((arm) => arm.arm === "treatment");
    expect(control).toBeDefined();
    expect(treatment).toBeDefined();
    const recomputed = estimate(control!, treatment!, 800);
    expect(recomputed).toEqual({
      value: kestrelFixture.results.estimate.value,
      low: kestrelFixture.results.estimate.low,
      high: kestrelFixture.results.estimate.high
    });
  });

  it("spans zero, so the fixture cannot carry a winning label", () => {
    const { low, high } = kestrelFixture.results.estimate;
    expect(low).toBeLessThanOrEqual(0);
    expect(high).toBeGreaterThanOrEqual(0);
    expect(kestrelFixture.results.estimate.label).toBe("Directional • not proven");
  });
});
