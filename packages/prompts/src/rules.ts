/**
 * Shared types for the per-prompt output rules (agent-build-plan 8.3).
 *
 * Each agent module declares, next to its output schema, which fields carry
 * model prose (digit rule, INV-11), which fields are IDs the model selected
 * (allow-list rule, INV-10) and any cross-field rule. `validateAgentOutput`
 * applies them; nothing here parses or validates by itself.
 */

/** Version of every writer output schema in this build. */
export const OUTPUT_SCHEMA_VERSION = "1.0.0" as const;

/** Kinds of ID a model may select; each maps to an allow-list built from tool results of the same run. */
export const ID_KINDS = [
  "finding_ids",
  "lead_ids",
  "play_ids",
  "offer_ids",
  "segment_ids",
  "fact_version_ids",
  "query_ids",
  "forecast_band_ids",
  "metric_ids",
  "receipt_ids",
  "mission_ids",
  "reply_ids",
  "source_document_ids",
  "chunk_ids",
  "step_ids",
  "stop_rule_ids",
  "slot_ids",
  "objection_keys"
] as const;
export type IdKind = (typeof ID_KINDS)[number];

/**
 * Kinds whose allow-list the runtime MUST supply whenever the output selects one
 * of them (fail closed). The remaining kinds are checked only when supplied:
 * their catalogues are validated by the tool handler (CF-29).
 */
export const REQUIRED_ID_KINDS: ReadonlySet<IdKind> = new Set<IdKind>([
  "finding_ids",
  "lead_ids",
  "play_ids",
  "offer_ids",
  "segment_ids",
  "fact_version_ids",
  "query_ids",
  "forecast_band_ids",
  "metric_ids",
  "receipt_ids",
  "mission_ids",
  "reply_ids",
  "source_document_ids",
  "chunk_ids"
]);

export type AllowedIds = Partial<Record<IdKind, readonly string[]>>;

export interface ValidationContext {
  allowedIds: AllowedIds;
  /** Rank-1 finding of the shortlist; when given, choosing another finding requires a skip reason. */
  topRankedFindingId?: string;
}

export interface TextField {
  path: string;
  text: string;
}

export interface IdRef {
  kind: IdKind;
  path: string;
  id: string;
}

export interface RuleIssue {
  path: string;
  message: string;
}

export interface OutputRules<T> {
  /** Model-written prose that must carry no digit outside `{{n:slot}}`. */
  textFields(output: T): TextField[];
  /** Every ID the model selected. */
  idRefs(output: T): IdRef[];
  /** Cross-field rules a schema cannot express; issues become `E_SCHEMA_VIOLATION`. */
  extra?(output: T, context: ValidationContext): RuleIssue[];
}

export const dotPath = (...parts: Array<string | number>): string => parts.join(".");

/** Structural slot binding: accepts the branded domain type and the unbranded tool-input type alike. */
export interface SlotLike {
  slot_id: string;
  source: { kind: "query_cell"; query_id: string } | { kind: "fact_field"; fact_version_id: string };
}

/** IDs a slot binding points at: query cells name a query, fact fields name a fact version. */
export function slotIdRefs(slots: readonly SlotLike[], base: string): IdRef[] {
  const refs: IdRef[] = [];
  slots.forEach((slot, index) => {
    if (slot.source.kind === "query_cell") {
      refs.push({ kind: "query_ids", path: dotPath(base, index, "source", "query_id"), id: slot.source.query_id });
    } else {
      refs.push({
        kind: "fact_version_ids",
        path: dotPath(base, index, "source", "fact_version_id"),
        id: slot.source.fact_version_id
      });
    }
  });
  return refs;
}
