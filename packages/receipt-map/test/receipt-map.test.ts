import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ContractError } from "@fleqi/domain";
import {
  ALL_RECEIPT_MAP_ENTRIES,
  BEAT_RECEIPT_MAP,
  KNOWN_RECEIPT_FIELDS,
  labelForMode,
  MODE_LABELS,
  needsSimulatedBadge,
  resolveProvenance,
  SAMPLE_QUERY_RECEIPT,
  sampleProvenanceEntry,
  SCREEN_RECEIPT_MAP,
  unfilledCaptureSlots,
  unknownRequiredFields
} from "../src/index.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(join(fixtureRoot, relative), "utf8")) as unknown;
}

function issuePaths(error: ContractError): string[] {
  return (error.issues ?? []).map((issue) => issue.path);
}

const EXPECTED_BEATS = ["BT-0", "BT-1", "BT-2", "BT-3", "BT-4", "BT-5", "BT-6", "BT-7", "BT-8", "BT-9"];
const EXPECTED_SCREENS = ["SC-01", "SC-02", "SC-03", "SC-04", "SC-05", "SC-06", "SC-07", "SC-08", "SC-09", "SC-10"];

describe("receipt field map (TD-1-09)", () => {
  it("covers BT-0..BT-9 and SC-01..SC-10 exactly once", () => {
    expect(BEAT_RECEIPT_MAP.map((entry) => entry.id)).toEqual(EXPECTED_BEATS);
    expect(SCREEN_RECEIPT_MAP.map((entry) => entry.id)).toEqual(EXPECTED_SCREENS);
    expect(ALL_RECEIPT_MAP_ENTRIES).toHaveLength(20);
  });

  it("requires only fields that exist in the frozen receipt contract", () => {
    expect(unknownRequiredFields()).toEqual([]);
    for (const entry of ALL_RECEIPT_MAP_ENTRIES) {
      expect(entry.required_receipt_fields.length).toBeGreaterThan(0);
      for (const field of entry.required_receipt_fields) {
        expect(KNOWN_RECEIPT_FIELDS as readonly string[]).toContain(field);
      }
    }
  });

  it("names every mode label, fixture alias and offline lookup", () => {
    for (const entry of ALL_RECEIPT_MAP_ENTRIES) {
      expect(entry.mode_labels).toEqual([
        "Simulated data",
        "Live call",
        "Recorded fallback",
        "Static fallback"
      ]);
      expect(entry.fixture_alias).toBe("kestrel-sample");
      expect(entry.offline_lookup).toMatch(/^demo\/receipts\/offline\//);
    }
  });

  it("reports every capture slot as unfilled in this phase", () => {
    const slots = unfilledCaptureSlots();
    expect(slots).toHaveLength(20);
    expect(slots.every((slot) => slot.filled === false && slot.evidence_id === null)).toBe(true);
  });

  it("uses the exact SD-04 labels", () => {
    expect(MODE_LABELS).toEqual({
      simulated: "Simulated data",
      live: "Live call",
      recorded_fallback: "Recorded fallback",
      static_fallback: "Static fallback"
    });
    expect(labelForMode("simulated")).toBe("Simulated data");
    expect(needsSimulatedBadge("simulated")).toBe(true);
    expect(needsSimulatedBadge("live")).toBe(false);
  });
});

describe("sample provenance (TD-1-09)", () => {
  it("mirrors the sample receipt fixture", () => {
    expect(readJson("receipt/sample-query-receipt.json")).toEqual(SAMPLE_QUERY_RECEIPT);
  });

  it("resolves one sample entry to its query, counts and value", () => {
    const result = sampleProvenanceEntry();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.numerator).toBe(25);
      expect(result.value.denominator).toBe(100);
      expect(result.value.displayed_value).toBe(0.25);
      expect(result.value.recomputed_ratio).toBe(0.25);
      expect(result.value.query_id).toBe(SAMPLE_QUERY_RECEIPT.query?.query_id);
      expect(result.value.simulated).toBe(true);
    }
  });

  it("refuses a typed value that the query did not produce", () => {
    const tampered = {
      ...SAMPLE_QUERY_RECEIPT,
      value: { ...SAMPLE_QUERY_RECEIPT.value, value_number: 0.5 }
    };
    const result = resolveProvenance(tampered);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_STALE_DATA");
      expect(issuePaths(result.error)).toContain("value.value_number");
    }
  });

  it("refuses a non-query receipt", () => {
    const factReceipt = {
      ...SAMPLE_QUERY_RECEIPT,
      kind: "fact",
      subject: {
        mission_id: SAMPLE_QUERY_RECEIPT.subject.mission_id,
        fact_version_id: "018f4c1e-0000-7000-8000-00000000010b"
      },
      value: { claim_text: "Activation is defined as the first completed setup step." },
      query: undefined
    };
    const result = resolveProvenance(factReceipt);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_VALIDATION");
      expect(issuePaths(result.error)).toContain("kind");
    }
  });
});
