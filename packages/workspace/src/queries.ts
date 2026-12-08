import type { DatabaseSync } from "node:sqlite";
import type { ArmRow, Arm } from "./contract.js";

/**
 * Every displayed number is produced here by SQL over store rows (ND-04).
 * No function in this file accepts a count as an argument.
 */

export function scalar(db: DatabaseSync, sql: string, ...params: Array<string | number>): number {
  const row = db.prepare(sql).get(...params) as { n: number } | undefined;
  return row ? Number(row.n) : 0;
}

export function rows<T>(db: DatabaseSync, sql: string, ...params: Array<string | number>): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function one<T>(db: DatabaseSync, sql: string, ...params: Array<string | number>): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export type ActivationStats = {
  eligible: number;
  completed: number;
  soloEligible: number;
  soloCompleted: number;
  teamEligible: number;
  teamCompleted: number;
};

export function activationStats(
  db: DatabaseSync,
  workspaceId: string,
  windowStart: string,
  windowEnd: string
): ActivationStats {
  const base = `FROM account a
    WHERE a.workspace_id = ?
      AND a.cohort = 'window'
      AND a.signed_up_at >= ? AND a.signed_up_at < ?
      AND NOT EXISTS (
        SELECT 1 FROM usage_event e
        WHERE e.account_id = a.id AND e.kind = 'paid' AND e.occurred_at < ?
      )`;
  const eligible = scalar(db, `SELECT COUNT(*) AS n ${base}`, workspaceId, windowStart, windowEnd, windowStart);
  const completed = scalar(
    db,
    `SELECT COUNT(*) AS n ${base} AND a.activated_at IS NOT NULL`,
    workspaceId,
    windowStart,
    windowEnd,
    windowStart
  );
  const soloEligible = scalar(db, `SELECT COUNT(*) AS n ${base} AND a.seats = 1`, workspaceId, windowStart, windowEnd, windowStart);
  const soloCompleted = scalar(
    db,
    `SELECT COUNT(*) AS n ${base} AND a.seats = 1 AND a.activated_at IS NOT NULL`,
    workspaceId,
    windowStart,
    windowEnd,
    windowStart
  );
  const teamEligible = eligible - soloEligible;
  const teamCompleted = completed - soloCompleted;
  return { eligible, completed, soloEligible, soloCompleted, teamEligible, teamCompleted };
}

export type SegmentAccount = { id: string; alias: string; seats: number };

/** The mission segment is a query, not a typed list. */
export function segmentAccounts(
  db: DatabaseSync,
  workspaceId: string,
  rule: "solo_stalled" | "team_stalled",
  windowStart: string,
  windowEnd: string
): SegmentAccount[] {
  const seatClause = rule === "solo_stalled" ? "a.seats = 1" : "a.seats > 1";
  return rows<SegmentAccount>(
    db,
    `SELECT a.id, a.alias, a.seats
     FROM account a
     WHERE a.workspace_id = ?
       AND ${seatClause}
       AND a.cohort = 'window'
       AND a.signed_up_at >= ? AND a.signed_up_at < ?
       AND a.activated_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM usage_event e
         WHERE e.account_id = a.id AND e.kind = 'paid'
       )
     ORDER BY a.alias`,
    workspaceId,
    windowStart,
    windowEnd
  );
}

/** Deterministic 0/1 split: holdout first, then control, then treatment. */
export function planSplit(
  accounts: SegmentAccount[],
  holdoutShare: number
): Array<{ account: SegmentAccount; arm: Arm }> {
  const holdout = Math.round(accounts.length * holdoutShare);
  const remaining = accounts.length - holdout;
  const control = Math.floor(remaining / 2);
  return accounts.map((account, index) => ({
    account,
    arm: index < holdout ? "holdout" : index < holdout + control ? "control" : "treatment"
  }));
}

export type ArmTotal = { arm: Arm; assigned: number; paid: number };

export function armTotals(db: DatabaseSync, missionId: string, from: string, to: string): ArmTotal[] {
  const result = rows<{ arm: Arm; assigned: number; paid: number }>(
    db,
    `SELECT a.arm AS arm,
            COUNT(*) AS assigned,
            SUM(CASE WHEN EXISTS (
                  SELECT 1 FROM usage_event e
                  WHERE e.account_id = a.account_id AND e.kind = 'paid'
                    AND e.occurred_at >= ? AND e.occurred_at < ?
                ) THEN 1 ELSE 0 END) AS paid
     FROM assignment a
     WHERE a.mission_id = ?
     GROUP BY a.arm
     ORDER BY a.arm`,
    from,
    to,
    missionId
  );
  return result.map((r) => ({ arm: r.arm, assigned: Number(r.assigned), paid: Number(r.paid) }));
}

export type Estimate = { value: number; low: number; high: number; method: string };

/**
 * OF §5: difference in paid rates between the two assigned arms, 95 % Wald
 * interval, scaled to the assigned population. Pure function over counts.
 */
export function estimateEffect(
  control: { assigned: number; paid: number },
  treatment: { assigned: number; paid: number }
): Estimate {
  const n = control.assigned + treatment.assigned;
  if (control.assigned === 0 || treatment.assigned === 0 || n === 0) {
    return { value: 0, low: 0, high: 0, method: "OF §5 Wald interval (no assigned population yet)" };
  }
  const pc = control.paid / control.assigned;
  const pt = treatment.paid / treatment.assigned;
  const se = Math.sqrt((pc * (1 - pc)) / control.assigned + (pt * (1 - pt)) / treatment.assigned);
  const margin = 1.96 * se;
  return {
    value: Math.round((pt - pc) * n),
    low: Math.round((pt - pc - margin) * n),
    high: Math.round((pt - pc + margin) * n),
    method: `OF §5: difference in paid rates between assigned arms, 95% Wald interval, scaled to ${n} assigned accounts. Recomputed from the arm counts by packages/workspace/test/receipts.test.ts.`
  };
}

/** Accounts that paid strictly after their first touch (derived, never typed). */
export function postTouchCount(db: DatabaseSync, missionId: string): number {
  return scalar(
    db,
    `SELECT COUNT(DISTINCT a.account_id) AS n
     FROM assignment a
     JOIN touch t ON t.account_id = a.account_id AND t.mission_id = a.mission_id
     WHERE a.mission_id = ?
       AND EXISTS (
         SELECT 1 FROM usage_event e
         WHERE e.account_id = a.account_id AND e.kind = 'paid'
           AND e.occurred_at > t.sent_at
       )`,
    missionId
  );
}

export function holdoutAggregate(
  db: DatabaseSync,
  missionId: string
): { assigned: number; messages: number; tasks: number } {
  const assigned = scalar(
    db,
    "SELECT COUNT(*) AS n FROM assignment WHERE mission_id = ? AND arm = 'holdout'",
    missionId
  );
  const messages = scalar(
    db,
    `SELECT COUNT(*) AS n FROM touch t
     JOIN assignment a ON a.account_id = t.account_id AND a.mission_id = t.mission_id
     WHERE t.mission_id = ? AND a.arm = 'holdout'`,
    missionId
  );
  const tasks = scalar(
    db,
    `SELECT COUNT(*) AS n FROM task k
     JOIN assignment a ON a.account_id = k.account_id AND a.mission_id = k.mission_id
     WHERE k.mission_id = ? AND a.arm = 'holdout'`,
    missionId
  );
  return { assigned, messages, tasks };
}

/** Per-contact cap usage for the last 7 / 30 days (INV-08). */
export function capUsage(
  db: DatabaseSync,
  accountId: string,
  at: string
): { last7Days: number; last30Days: number } {
  const day = 24 * 60 * 60 * 1000;
  const t = Date.parse(at);
  const from7 = new Date(t - 7 * day).toISOString();
  const from30 = new Date(t - 30 * day).toISOString();
  return {
    last7Days: scalar(
      db,
      "SELECT COUNT(*) AS n FROM touch WHERE account_id = ? AND sent_at > ? AND sent_at <= ?",
      accountId,
      from7,
      at
    ),
    last30Days: scalar(
      db,
      "SELECT COUNT(*) AS n FROM touch WHERE account_id = ? AND sent_at > ? AND sent_at <= ?",
      accountId,
      from30,
      at
    )
  };
}

export function sourceRowCounts(db: DatabaseSync, workspaceId: string): { crm: number; usage: number; billing: number } {
  return {
    crm: scalar(db, "SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?", workspaceId),
    usage: scalar(db, "SELECT COUNT(*) AS n FROM usage_event WHERE workspace_id = ?", workspaceId),
    billing: scalar(db, "SELECT COUNT(*) AS n FROM invoice WHERE workspace_id = ?", workspaceId)
  };
}

export function countTouches(db: DatabaseSync, missionId: string): number {
  return scalar(db, "SELECT COUNT(*) AS n FROM touch WHERE mission_id = ?", missionId);
}

export function countReplies(db: DatabaseSync, missionId: string): number {
  return scalar(
    db,
    `SELECT COUNT(*) AS n FROM reply r
     JOIN touch t ON t.id = r.touch_id
     WHERE t.mission_id = ?`,
    missionId
  );
}
