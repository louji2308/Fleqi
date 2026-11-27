import {
  CONTRACT_VERSION,
  EvidenceEntrySchema,
  EvidenceIndexSchema,
  type ContractResult,
  type EvidenceEntry,
  type EvidenceIndex,
  type EvidenceRevision
} from "@fleqi/domain";
import { parseContract } from "./parse.js";

/**
 * Evidence index builder (TD-1-08, LN-05).
 *
 * Source: `EvidenceEntrySchema` / `EvidenceIndexSchema` in `@fleqi/domain`
 * (implementation-plan EX-01, workflow-and-ui-demo SD-04, AGENTS.md DOD-08).
 * The schema already refuses a verifier that shares the operator's actor or
 * lane; the harness only composes entries and never weakens that rule.
 */

export function buildEvidenceEntry(input: unknown): ContractResult<EvidenceEntry> {
  return parseContract(EvidenceEntrySchema, input, "evidence-entry");
}

export function buildEvidenceIndex(
  revision: EvidenceRevision,
  entries: readonly EvidenceEntry[]
): ContractResult<EvidenceIndex> {
  return parseContract(
    EvidenceIndexSchema,
    { contract_version: CONTRACT_VERSION, revision, entries },
    "evidence-index"
  );
}
