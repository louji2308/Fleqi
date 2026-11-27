import { describe, expect, it } from "vitest";
import { criticAliasFor, type CriticRoutingInput } from "../src/routing.js";

const base: CriticRoutingInput = {
  writer_alias: "small",
  is_template: false,
  has_trust_pricing_or_credit_claim: false,
  account_tier: "B"
};

function alias(input: Partial<CriticRoutingInput>) {
  const result = criticAliasFor({ ...base, ...input });
  if (!result.ok) throw new Error(result.error.what_failed);
  return result.value;
}

describe("criticAliasFor (ARCH §6.7)", () => {
  it("routes a plain small-written draft on tiers B to D to critic", () => {
    for (const tier of ["B", "C", "D"] as const) {
      expect(alias({ account_tier: tier })).toBe("critic");
    }
  });

  it("routes every mid-written draft to critic-strong", () => {
    for (const tier of ["A", "B", "C", "D"] as const) {
      expect(alias({ writer_alias: "mid", account_tier: tier })).toBe("critic-strong");
    }
  });

  it("routes every template, trust/pricing/credit claim and tier A to critic-strong even when small wrote it", () => {
    expect(alias({ is_template: true })).toBe("critic-strong");
    expect(alias({ has_trust_pricing_or_credit_claim: true })).toBe("critic-strong");
    expect(alias({ account_tier: "A" })).toBe("critic-strong");
  });

  it("is exhaustive over the 32 combinations and only returns critic for the one plain small case", () => {
    let critic = 0;
    for (const writer_alias of ["mid", "small"] as const)
      for (const is_template of [true, false])
        for (const has_trust_pricing_or_credit_claim of [true, false])
          for (const account_tier of ["A", "B", "C", "D"] as const) {
            const value = alias({ writer_alias, is_template, has_trust_pricing_or_credit_claim, account_tier });
            if (value === "critic") {
              critic += 1;
              expect(writer_alias).toBe("small");
              expect(is_template || has_trust_pricing_or_credit_claim || account_tier === "A").toBe(false);
            }
          }
    expect(critic).toBe(3);
  });

  it.each(["strong", "critic", "critic-strong", "embed", "gpt", ""])(
    "fails closed with E_CRITIC_UNAVAILABLE when the writer alias is %j",
    (writer_alias) => {
      const result = criticAliasFor({ ...base, writer_alias });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("E_CRITIC_UNAVAILABLE");
      expect(result.error.retryable).toBe(false);
    }
  );

  it("refuses a malformed routing input with E_VALIDATION", () => {
    const tier = criticAliasFor({ ...base, account_tier: "E" });
    expect(tier.ok === false && tier.error.code).toBe("E_VALIDATION");
    const flag = criticAliasFor({ ...base, is_template: "yes" } as unknown as CriticRoutingInput);
    expect(flag.ok === false && flag.error.code).toBe("E_VALIDATION");
  });
});
