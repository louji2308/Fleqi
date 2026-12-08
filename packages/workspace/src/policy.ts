import type { DatabaseSync } from "node:sqlite";

/**
 * Policy values read from the store, never re-typed in the UI.
 *
 * Sources: Architecture §10 (approval and send rules, INV-06/08/18/WF-09).
 * The previous UI shipped "15 minutes" and "200 messages / 24 h", neither of
 * which exists in the architecture. These keys are the only copy.
 */

export const POLICY_DEFAULTS = [
  { key: "approval.ttl_hours", value: "48", source: "ARCH §10.1 / INV-18 / WF-09" },
  { key: "approval.reminder_hours", value: "24", source: "ARCH WF-09" },
  { key: "send.cap_per_7_days", value: "1", source: "ARCH INV-08 / §10.6" },
  { key: "send.cap_per_30_days", value: "3", source: "ARCH INV-08 / §10.6" },
  { key: "finding.window_start", value: "2026-10-06T00:00:00.000Z", source: "SD-02 sample window" },
  { key: "finding.window_end", value: "2026-11-05T23:59:59.000Z", source: "SD-02 sample window" },
  { key: "metric.version", value: "metric-contract-v1", source: "ARCH §8.8" },
  { key: "match.gate", value: "0.9", source: "workflow-and-ui-demo SC-02" },
  { key: "holdout.default_share", value: "0.2", source: "OF §2 (10–50%, default 20%)" },
  { key: "suppression.mode", value: "Honoured before every send; unsubscribe is immediate", source: "ARCH INV-06" },
  { key: "pause.state", value: "Not paused; automatic pause on bounce/complaint thresholds", source: "ARCH INV-18" },
  { key: "freshness.stale_hold_hours", value: "6", source: "ARCH INV-18 stale-hold" }
] as const;

export function readPolicy(db: DatabaseSync, key: string): string {
  const row = db.prepare("SELECT value FROM policy_config WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  if (!row) throw new Error(`policy key missing: ${key}`);
  return row.value;
}

export function readPolicyNumber(db: DatabaseSync, key: string): number {
  const n = Number(readPolicy(db, key));
  if (!Number.isFinite(n)) throw new Error(`policy key is not numeric: ${key}`);
  return n;
}

export function approvalTtlMs(db: DatabaseSync): number {
  return readPolicyNumber(db, "approval.ttl_hours") * 60 * 60 * 1000;
}

export function approvalReminderMs(db: DatabaseSync): number {
  return readPolicyNumber(db, "approval.reminder_hours") * 60 * 60 * 1000;
}

export function sendCaps(db: DatabaseSync): { per7Days: number; per30Days: number } {
  return {
    per7Days: readPolicyNumber(db, "send.cap_per_7_days"),
    per30Days: readPolicyNumber(db, "send.cap_per_30_days")
  };
}
