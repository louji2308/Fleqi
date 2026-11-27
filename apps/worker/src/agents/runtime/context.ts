import type { GrantedToolName } from "@fleqi/domain";
import type { AllowedIds, ContextLayer, ContextSection, IdKind } from "@fleqi/prompts";

/**
 * Context helpers: ID allow-lists collected from tool results (INV-10),
 * untrusted-text marking (ARCH 6.4, 6.11) and section construction.
 */

/** Output keys whose string values become allow-list entries of the given kind. */
export const ID_KEY_KINDS: Readonly<Record<string, IdKind>> = {
  finding_id: "finding_ids",
  lead_id: "lead_ids",
  play_id: "play_ids",
  offer_id: "offer_ids",
  segment_id: "segment_ids",
  fact_version_id: "fact_version_ids",
  query_id: "query_ids",
  forecast_band_id: "forecast_band_ids",
  metric_id: "metric_ids",
  mission_id: "mission_ids",
  reply_id: "reply_ids",
  source_document_id: "source_document_ids",
  chunk_id: "chunk_ids",
  step_id: "step_ids",
  stop_rule_id: "stop_rule_ids",
  slot_id: "slot_ids",
  objection_key: "objection_keys"
};

/** Read tools whose output carries customer-authored text (ARCH 6.4: wrapped in an untrusted envelope). */
export const UNTRUSTED_READ_TOOLS: ReadonlySet<GrantedToolName> = new Set<GrantedToolName>([
  "search_sources",
  "read_reply",
  "get_lead",
  "get_draft"
]);

export class IdCollector {
  private readonly kinds = new Map<IdKind, Set<string>>();

  add(kind: IdKind, ids: readonly string[]): void {
    const set = this.kinds.get(kind) ?? new Set<string>();
    for (const id of ids) set.add(id);
    this.kinds.set(kind, set);
  }

  addAll(ids: AllowedIds): void {
    for (const [kind, list] of Object.entries(ids) as Array<[IdKind, readonly string[] | undefined]>) {
      if (list !== undefined) this.add(kind, list);
    }
  }

  /** Walk a tool output and collect every value under a known ID key. */
  collect(value: unknown): void {
    const seen = new Set<object>();
    const walk = (node: unknown): void => {
      if (typeof node !== "object" || node === null || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      for (const [key, child] of Object.entries(node)) {
        const kind = ID_KEY_KINDS[key];
        if (kind !== undefined && typeof child === "string") this.add(kind, [child]);
        walk(child);
      }
    };
    walk(value);
  }

  /** Replace the allow-list of one kind (handlers narrow a kind to the run's single item). */
  restrict(kind: IdKind, ids: readonly string[]): void {
    this.kinds.set(kind, new Set(ids));
  }

  toAllowedIds(): AllowedIds {
    const out: AllowedIds = {};
    for (const [kind, set] of this.kinds) out[kind] = [...set];
    return out;
  }
}

/** Compact JSON for a context section; customer text keeps its characters so envelope checks still see it. */
export function sectionText(value: unknown): string {
  return JSON.stringify(value);
}

export function section(
  name: string,
  layer: ContextLayer,
  value: unknown,
  untrusted?: { source: string; id: string }
): ContextSection {
  const text = typeof value === "string" ? value : sectionText(value);
  return { name, layer, text: text.length === 0 ? "none" : text, ...(untrusted === undefined ? {} : { untrusted }) };
}

const ENVELOPE_TAG = /<\s*\/?\s*(?:untrusted|context)\b/i;

/** True when text claims to open or close an envelope (an injection attempt in trusted data). */
export function containsEnvelopeTag(text: string): boolean {
  return ENVELOPE_TAG.test(text);
}
