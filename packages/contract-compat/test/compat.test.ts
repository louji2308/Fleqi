import { describe, expect, it } from "vitest";
import * as critic from "@fleqi/critic-prompts";
import { CONTRACT_FAMILIES, CONTRACT_VERSION, TOOL_NAMES, sampleMissionReadModel } from "@fleqi/domain";
import * as writer from "@fleqi/prompts";
import { CONSUMER_SIGNATURES } from "../src/index.js";

/**
 * Contract compatibility gate (TD-1-10).
 *
 * Each Track B consumer must show a positive case and a rejected case that
 * fails for the named reason. A consumer with an unproven case stays unsigned
 * and the gate stays blocked (LN-08, GATE-01).
 */

const EXPECTED_CONSUMERS = ["TD-1-03", "TD-1-05", "TD-1-06", "TD-1-07", "TD-1-08", "TD-1-09"];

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

  it("signs TD-1-06 at 0.2.0 for the writer and Critic packages", () => {
    const entry = CONSUMER_SIGNATURES.find((item) => item.consumer_id === "TD-1-06");
    expect(entry?.package_name).toBe("@fleqi/prompts + @fleqi/critic-prompts");
    expect(entry?.contract_version).toBe("0.2.0");
    expect(entry?.signed).toBe(true);
  });

  it("ND-03: no agent may start a run or invoke another agent", () => {
    for (const name of TOOL_NAMES) {
      expect(name, name).not.toMatch(/agent|(start|invoke|spawn).*run/);
    }
    for (const pkg of [writer, critic]) {
      for (const name of Object.keys(pkg)) {
        expect(name, name).not.toMatch(/startRun|invokeAgent|callAgent/);
      }
    }
  });

  it("exposes the read-model examples a consumer imports", () => {
    expect(sampleMissionReadModel.mission_id).toBeDefined();
    expect(sampleMissionReadModel.decision_receipt.simulated).toBe(true);
  });
});
