/**
 * Receipt field map (TD-1-09, LN-07).
 *
 * Maps each demo beat BT-0..BT-9 and each screen SC-01..SC-10 to the receipt
 * fields it must be able to resolve, its mode labels, a fixture alias, an
 * offline lookup path and a capture slot.
 *
 * Source: workflow-and-ui-demo screens table, DS-01..DS-10, SD-04 and the
 * receipt contract in `@fleqi/domain`. No screen or beat is delivered in this
 * phase (HOOK-01); every capture slot is therefore unfilled.
 */

export type BeatId =
  | "BT-0"
  | "BT-1"
  | "BT-2"
  | "BT-3"
  | "BT-4"
  | "BT-5"
  | "BT-6"
  | "BT-7"
  | "BT-8"
  | "BT-9";

export type ScreenId =
  | "SC-01"
  | "SC-02"
  | "SC-03"
  | "SC-04"
  | "SC-05"
  | "SC-06"
  | "SC-07"
  | "SC-08"
  | "SC-09"
  | "SC-10";

/** Every receipt field path a map entry may require. Derived from `ReceiptSchema`. */
export const KNOWN_RECEIPT_FIELDS = [
  "receipt_id",
  "kind",
  "workspace_id",
  "subject",
  "value",
  "query",
  "simulated",
  "issued_at",
  "evidence_refs",
  "redacted",
  "original_run",
  "subject.mission_id",
  "subject.run_id",
  "subject.fact_version_id",
  "subject.brain_version_id",
  "subject.decision_id",
  "subject.intent_id",
  "subject.batch_id",
  "value.value_number",
  "value.numerator",
  "value.denominator",
  "value.claim_text",
  "value.unit",
  "query.query_id",
  "query.query_version",
  "query.metric_contract_version",
  "query.manifest_hash",
  "query.source_as_of",
  "query.data_age_seconds",
  "query.inputs",
  "original_run.run_id",
  "original_run.at",
  "original_run.fixture_id"
] as const;

export type KnownReceiptField = (typeof KNOWN_RECEIPT_FIELDS)[number];

/** Baseline fields every displayed value resolves through. */
const BASE_FIELDS: readonly KnownReceiptField[] = [
  "receipt_id",
  "kind",
  "subject",
  "simulated",
  "issued_at",
  "evidence_refs",
  "redacted"
];

/** The stable alias for the sample workspace fixture. */
export const SAMPLE_FIXTURE_ALIAS = "kestrel-sample";

export interface CaptureSlot {
  slot_id: string;
  expected_path: string;
  filled: boolean;
  evidence_id: string | null;
}

export interface ReceiptMapEntry {
  id: BeatId | ScreenId;
  kind: "beat" | "screen";
  screens: ScreenId[];
  beats: BeatId[];
  required_receipt_fields: KnownReceiptField[];
  mode_labels: string[];
  fixture_alias: string;
  offline_lookup: string;
  capture_slot: CaptureSlot;
}

function slot(id: string, expectedPath: string): CaptureSlot {
  return { slot_id: id, expected_path: expectedPath, filled: false, evidence_id: null };
}

function beat(
  id: BeatId,
  screens: ScreenId[],
  extraFields: readonly KnownReceiptField[]
): ReceiptMapEntry {
  return {
    id,
    kind: "beat",
    screens,
    beats: [id],
    required_receipt_fields: [...BASE_FIELDS, ...extraFields],
    mode_labels: ["Simulated data", "Live call", "Recorded fallback", "Static fallback"],
    fixture_alias: SAMPLE_FIXTURE_ALIAS,
    offline_lookup: `demo/receipts/offline/${id}.json`,
    capture_slot: slot(id, `demo/receipts/captures/${id}.json`)
  };
}

function screen(
  id: ScreenId,
  beats: BeatId[],
  extraFields: readonly KnownReceiptField[]
): ReceiptMapEntry {
  return {
    id,
    kind: "screen",
    screens: [id],
    beats,
    required_receipt_fields: [...BASE_FIELDS, ...extraFields],
    mode_labels: ["Simulated data", "Live call", "Recorded fallback", "Static fallback"],
    fixture_alias: SAMPLE_FIXTURE_ALIAS,
    offline_lookup: `demo/receipts/offline/${id}.json`,
    capture_slot: slot(id, `demo/receipts/captures/${id}.json`)
  };
}

export const BEAT_RECEIPT_MAP: readonly ReceiptMapEntry[] = [
  beat("BT-0", ["SC-01"], ["evidence_refs"]),
  beat("BT-1", ["SC-02"], ["query.query_id", "query.manifest_hash", "query.source_as_of", "query.data_age_seconds", "value.value_number", "value.numerator", "value.denominator"]),
  beat("BT-2", ["SC-03"], ["subject.fact_version_id", "value.claim_text"]),
  beat("BT-3", ["SC-04"], ["query.query_id", "query.metric_contract_version", "query.source_as_of", "value.value_number", "value.numerator", "value.denominator"]),
  beat("BT-4", ["SC-05"], ["subject.brain_version_id", "subject.run_id"]),
  beat("BT-5", ["SC-06"], ["subject.batch_id"]),
  beat("BT-6", ["SC-07"], ["subject.decision_id"]),
  beat("BT-7", ["SC-08"], ["subject.intent_id", "subject.run_id"]),
  beat("BT-8", ["SC-10"], ["query.query_id", "query.manifest_hash", "value.value_number", "value.numerator", "value.denominator", "original_run.run_id", "original_run.fixture_id"]),
  beat("BT-9", ["SC-01", "SC-10"], ["subject.run_id", "evidence_refs"])
];

export const SCREEN_RECEIPT_MAP: readonly ReceiptMapEntry[] = [
  screen("SC-01", ["BT-0", "BT-9"], ["evidence_refs"]),
  screen("SC-02", ["BT-1"], ["query.query_id", "query.manifest_hash", "query.source_as_of", "query.data_age_seconds", "value.value_number", "value.numerator", "value.denominator"]),
  screen("SC-03", ["BT-2"], ["subject.fact_version_id", "value.claim_text"]),
  screen("SC-04", ["BT-3"], ["query.query_id", "query.metric_contract_version", "query.source_as_of", "value.value_number", "value.numerator", "value.denominator"]),
  screen("SC-05", ["BT-4"], ["subject.brain_version_id", "subject.run_id"]),
  screen("SC-06", ["BT-5"], ["subject.batch_id"]),
  screen("SC-07", ["BT-6"], ["subject.decision_id"]),
  screen("SC-08", ["BT-7"], ["subject.intent_id", "subject.run_id"]),
  screen("SC-09", ["BT-4", "BT-7"], ["subject.run_id"]),
  screen("SC-10", ["BT-8", "BT-9"], ["query.query_id", "query.manifest_hash", "value.value_number", "value.numerator", "value.denominator", "original_run.run_id", "original_run.fixture_id"])
];

export const ALL_RECEIPT_MAP_ENTRIES: readonly ReceiptMapEntry[] = [
  ...BEAT_RECEIPT_MAP,
  ...SCREEN_RECEIPT_MAP
];

/** Capture slots that have no filled evidence yet. */
export function unfilledCaptureSlots(): CaptureSlot[] {
  return ALL_RECEIPT_MAP_ENTRIES.map((entry) => entry.capture_slot).filter((slotEntry) => !slotEntry.filled);
}

/** Every required field that is not part of the frozen receipt contract. */
export function unknownRequiredFields(): string[] {
  const known = new Set<string>(KNOWN_RECEIPT_FIELDS);
  const unknown = new Set<string>();
  for (const entry of ALL_RECEIPT_MAP_ENTRIES) {
    for (const field of entry.required_receipt_fields) {
      if (!known.has(field)) {
        unknown.add(field);
      }
    }
  }
  return [...unknown];
}
