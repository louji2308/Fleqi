import {
  CONTRACT_VERSION,
  type ContractError,
  type ContractResult
} from "@fleqi/domain";

/**
 * Assignment uniqueness examples and ordering guard (TD-1-03, LN-02).
 *
 * ARCH A8.2/A8.4 freeze the assignment key as `(mission_id, account_id)` with
 * no UPDATE or DELETE grant (AD-27, CF-19, INV-19), and the plan requires the
 * assignment to be persisted before any draft is written (SD-03). The writer
 * role is the single measurement code writer.
 */

import { ASSIGNMENT_APPEND_ONLY, ASSIGNMENT_WRITER_ROLE } from "./migration-catalogue.js";

export const ASSIGNMENT_KEY_FIELDS = ["mission_id", "account_id"] as const;
export type AssignmentKeyField = (typeof ASSIGNMENT_KEY_FIELDS)[number];

export interface AssignmentKeyRow {
  mission_id: string;
  account_id: string;
  arm?: string;
  holdout?: boolean;
  assigned_at?: string;
}

export interface AssignmentDraftRef {
  draft_id: string;
  mission_id: string;
  account_id: string;
}

export function assignmentKeyOf(row: {
  mission_id: string;
  account_id: string;
}): string {
  return `${row.mission_id}:${row.account_id}`;
}

/** Returns every duplicated assignment key in the supplied rows. */
export function findDuplicateAssignmentKeys(
  rows: readonly { mission_id: string; account_id: string }[]
): string[] {
  const seen = new Map<string, number>();
  const duplicates: string[] = [];
  for (const row of rows) {
    const key = assignmentKeyOf(row);
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > 1 && !duplicates.includes(key)) {
      duplicates.push(key);
    }
  }
  return duplicates;
}

/**
 * A draft may only be written for an account that already carries a persisted
 * assignment for the mission; otherwise the write is refused with
 * `E_STATE_CONFLICT` (fail closed, ARCH A13.4).
 */
export function assertDraftHasAssignment(
  draft: AssignmentDraftRef,
  assignments: readonly AssignmentKeyRow[]
): ContractResult<{ draft_id: string }> {
  const assigned = assignments.some(
    (row) =>
      row.mission_id === draft.mission_id && row.account_id === draft.account_id
  );

  if (assigned) {
    return { ok: true, contract_version: CONTRACT_VERSION, value: { draft_id: draft.draft_id } };
  }

  const error: ContractError = {
    code: "E_STATE_CONFLICT",
    what_failed: `Draft ${draft.draft_id} names an account without a persisted assignment`,
    retryable: false,
    what_was_protected:
      "Assignment must be persisted before any draft is written (SD-03).",
    action: "none",
    reference_id: draft.draft_id,
    issues: [
      {
        path: `drafts.${draft.draft_id}`,
        message: "assignment must precede the draft for the same mission and account"
      }
    ]
  };
  return { ok: false, contract_version: CONTRACT_VERSION, error };
}
