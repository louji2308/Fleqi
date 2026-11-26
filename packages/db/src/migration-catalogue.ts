import {
  CONTRACT_VERSION,
  type ContractError,
  type ContractResult
} from "@fleqi/domain";

/**
 * DB-facing migration catalogue snapshot (TD-1-03, LN-02).
 *
 * Source of truth: ARCH A8.2 (stores and physical homes, per-table writer
 * role) and ARCH A8.4 (grant matrix), frozen through the naming registry in
 * ARCH Appendix D and the one-writer decision AD-27 (conflict CF-19, invariant
 * INV-19).
 *
 * This module derives the snapshot the seed CLI and the independent reviewer
 * consume. It deliberately does NOT invent table shapes: concrete Drizzle table
 * objects and migration SQL are backend migration work behind a versioned
 * change (TD-1-04 isolated DB) and stay with the storage lane.
 */

export const MIGRATION_CATALOGUE_SNAPSHOT_VERSION = "0.1.0";

export interface MigrationCatalogueSource {
  document: "ARCH";
  section: string;
  decision: string;
}

export interface MigrationCatalogueEntry {
  store: string;
  table: string;
  /** The single writer role for this table (ARCH A8.2, AD-27 / CF-19 / INV-19). */
  writer_role: string;
}

export interface MigrationCatalogueSnapshot {
  snapshot_version: string;
  source: MigrationCatalogueSource;
  entries: readonly MigrationCatalogueEntry[];
}

export const MIGRATION_CATALOGUE_SNAPSHOT: MigrationCatalogueSnapshot = {
  snapshot_version: MIGRATION_CATALOGUE_SNAPSHOT_VERSION,
  source: {
    document: "ARCH",
    section: "A8.2/A8.4",
    decision: "AD-27"
  },
  entries: [
    { store: "results", table: "assignment", writer_role: "code_measure" },
    { store: "results", table: "tool_call", writer_role: "code_gateway" },
    { store: "results", table: "agent_run", writer_role: "code_workflow" },
    { store: "results", table: "run_step", writer_role: "code_workflow" },
    { store: "results", table: "approval", writer_role: "code_policy" },
    { store: "results", table: "send_intent", writer_role: "code_send" },
    { store: "results", table: "audit_event", writer_role: "code_audit" },
    { store: "wh", table: "manifest", writer_role: "code_pipeline" },
    { store: "brain", table: "fact_version", writer_role: "agent_brain" }
  ]
};

/** Writer role of the one table that persists treatment assignment. */
export const ASSIGNMENT_WRITER_ROLE = "code_measure";

/**
 * Assignment is append-only evidence: no UPDATE or DELETE grant exists for it
 * (ARCH A8.2, invariant INV-19), and the key is `(mission_id, account_id)`.
 */
export const ASSIGNMENT_APPEND_ONLY = true;

/**
 * Typed second-writer refusal. A table may have exactly one writer; a second
 * mapping for the same table is refused with `E_ROLE_FORBIDDEN` before any write
 * reaches the store (fail closed, ARCH A13.4).
 */
export function checkSingleWriter(
  entries: readonly MigrationCatalogueEntry[]
): ContractResult<{ entries: MigrationCatalogueEntry[] }> {
  const writerByTable = new Map<string, string>();;

  for (const entry of entries) {
    const key = `${entry.store}.${entry.table}`;
    const previous = writerByTable.get(key);
    if (previous !== undefined) {
      const error: ContractError = {
        code: "E_ROLE_FORBIDDEN",
        what_failed: `Second writer refused on ${key}`,
        retryable: false,
        what_was_protected:
          "One writer per table (ARCH A8.2, AD-27; CF-19, INV-19).",
        action: "none",
        reference_id: key,
        issues: [
          {
            path: key,
            message: `only ${previous} may write ${key}; a second writer requires an authorised decision`
          }
        ]
      };
      return { ok: false, contract_version: CONTRACT_VERSION, error };
    }
    writerByTable.set(key, entry.writer_role);
  }

  return { ok: true, contract_version: CONTRACT_VERSION, value: { entries: [...entries] } };
}
