import { randomUUID } from "node:crypto";
import type { ContractResult } from "@fleqi/domain";
import type { ToolExecutionContext, ToolExecutor } from "./gateway.js";

/**
 * DEVELOPMENT-ONLY in-memory tool store (DL-123). It is deliberately labelled:
 * it is a local fixture for the contract kit, not a production store, not a
 * cloud gate and not evidence for EX-02. A real DB-backed executor is a later
 * LN-02 item with its own migration and grant review.
 */
export interface LocalStoreOptions {
  readonly holdoutMarkers?: readonly string[];
}

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const WS = "11111111-1111-4111-8111-111111111111";
const Q = "a".repeat(64);
const F1 = id(201);
const LEAD1 = id(401);
const HOLDOUT = id(402);
const SRC = id(101);
const CHUNK = id(111);
const TV = id(601);
const EC = id(701);
const FV = id(801);

const page = <T>(items: T[]) => ({ items, total: items.length, next_cursor: null });

const hasDirectMarker = (value: unknown, markers: readonly string[]): boolean =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.values(value).some((item) => typeof item === "string" && markers.some((marker) => item.includes(marker)));

function stripHoldouts(value: unknown, markers: readonly string[]): unknown {
  if (typeof value === "string") return markers.some((marker) => value.includes(marker)) ? undefined : value;
  if (Array.isArray(value)) return value.map((item) => stripHoldouts(item, markers)).filter((item) => item !== undefined);
  if (value !== null && typeof value === "object") {
    if (hasDirectMarker(value, markers)) return undefined;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const cleaned = stripHoldouts(item, markers);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return value;
}

export class LocalToolStore implements ToolExecutor {
  private readonly holdoutMarkers: readonly string[];

  constructor(options: LocalStoreOptions = {}) {
    this.holdoutMarkers = options.holdoutMarkers ?? [HOLDOUT, "holdout-acct"];
  }

  async execute(context: ToolExecutionContext): Promise<ContractResult<unknown>> {
    const input = context.input as Record<string, unknown>;
    let value: unknown;

    switch (context.tool) {
      case "search_sources":
        value = page([
          { source_document_id: SRC, chunk_id: CHUNK, excerpt: "Acme exports invoices to accounting tools.", is_third_party: false, simulated: true }
        ]);
        break;
      case "get_ranked_findings":
        value = page([
          { finding_id: F1, diagnostic_id: "C01", rank: 1, title: "Accounts stall at the connect step", conversion_state: "new", segment_id: "seg-smb", simulated: true }
        ]);
        break;
      case "get_lead":
        // Filter before paging so `total` is also a post-filter aggregate (QA F-2).
        value = page(stripHoldouts([
          { lead_id: LEAD1, account_alias: "acct-one", tier: "B", conversion_state: "new", latest_event_summary: "Signed up" },
          { lead_id: HOLDOUT, account_alias: "holdout-acct", tier: "B", conversion_state: "new", latest_event_summary: "Signed up" }
        ], this.holdoutMarkers) as Array<Record<string, unknown>>);
        break;
      case "get_policy":
        value = {
          rulebook_version: "local-1",
          rules: [{ rule_id: "truth.cited", category: "truth", text: "Every claim cites a fact or query." }]
        };
        break;
      case "get_offer_menu":
        value = { plays: [{ play_id: "activation-nudge", name: "Activation nudge", conversion_states: ["new"], requires_offer: false }], offers: [] };
        break;
      case "get_evidence_card":
        value = { evidence_card_id: EC, finding_id: F1, query_id: Q, stalled_step: "connect", slots: [] };
        break;
      case "get_facts":
        value = page([{ fact_version_id: FV, section: "facts", statement: "Acme exports invoices", is_trust: false, proof_permission_ref: null }]);
        break;
      case "get_template":
        value = { template_version_id: TV, subject: "Your setup", blocks: [{ kind: "fixed", text: "Hi there" }, { kind: "free_line" }] };
        break;
      case "write_template":
        value = { template_version_id: id(900 + Math.floor(Math.random() * 100)) };
        break;
      default:
        return {
          ok: false,
          contract_version: "0.2.0",
          error: {
            code: "E_STATE_CONFLICT",
            what_failed: `LocalToolStore has no handler for ${context.tool}`,
            retryable: false,
            what_was_protected: "No unhandled tool wrote to the local store",
            action: "none",
            reference_id: "local-store"
          }
        };
    }

    return {
      ok: true,
      contract_version: "0.2.0",
      value: stripHoldouts(value, this.holdoutMarkers)
    };
  }
}

/** Stable UUIDs and workspace id used by the local fixtures, for test harnesses. */
export const LOCAL_FIXTURE = {
  workspace_id: WS as `11111111-1111-4111-8111-111111111111`,
  lead_id: LEAD1,
  holdout_lead_id: HOLDOUT,
  finding_id: F1,
  source_document_id: SRC,
  query_id: Q,
  evidence_card_id: EC,
  fact_version_id: FV,
  template_version_id: TV,
  newId: () => randomUUID()
} as const;
