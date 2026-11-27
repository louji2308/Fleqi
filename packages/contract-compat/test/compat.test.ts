import { describe, expect, it } from "vitest";
import { CONTRACT_FAMILIES, CONTRACT_VERSION, sampleMissionReadModel } from "@fleqi/domain";
import { CONSUMER_SIGNATURES } from "../src/index.js";

/**
 * Contract compatibility gate (TD-1-10).
 *
 * Each Track B consumer must show a positive case and a rejected case that
 * fails for the named reason. A consumer with an unproven case stays unsigned
 * and the gate stays blocked (LN-08, GATE-01).
 */

const EXPECTED_CONSUMERS = ["TD-1-03", "TD-1-05", "TD-1-07", "TD-1-08", "TD-1-09"];

describe("consumer signatures (TD-1-10)", () => {
  it("covers every built Track B consumer once", () => {
    expect(CONSUMER_SIGNATURES.map((entry) => entry.consumer_id)).toEqual(EXPECTED_CONSUMERS);
  });

  it("signs every consumer against the same contract version", () => {
    for (const entry of CONSUMER_SIGNATURES) {
      expect(entry.contract_version).toBe(CONTRACT_VERSION);
      expect(entry.positive.pass).toBe(true);
      expect(entry.rejected.pass).toBe(true);
      expect(entry.signed).toBe(true);
    }
  });

  it("names the refusal code on every rejected case", () => {
    for (const entry of CONSUMER_SIGNATURES) {
      expect(entry.rejected.code).toBeDefined();
      expect(entry.rejected.code).not.toBe("<none>");
      expect(entry.rejected.detail.length).toBeGreaterThan(0);
    }
  });

  it("keeps the packet at thirteen families and one version", () => {
    expect(CONTRACT_VERSION).toBe("0.2.0");
    expect(CONTRACT_FAMILIES).toHaveLength(13);
  });

  it("exposes the read-model examples a consumer imports", () => {
    expect(sampleMissionReadModel.mission_id).toBeDefined();
    expect(sampleMissionReadModel.decision_receipt.simulated).toBe(true);
  });
});
