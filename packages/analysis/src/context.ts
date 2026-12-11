import type { DatabaseSync } from "node:sqlite";
import {
  activationStats,
  readPolicy,
  readWorkspaceRow,
  segmentAccounts,
  sourceRowCounts
} from "@fleqi/workspace";

/**
 * Grounded analysis context.
 *
 * Every number the model sees is computed here from store rows through the
 * same query layer the UI uses. The model never counts anything itself, and
 * nothing from the Kestrel sample is typed in.
 */

export type AnalysisContext = {
  window: { start: string; end: string };
  sources: Array<{ kind: string; label: string; rows: number; matchRate: number }>;
  accounts: number;
  activation: {
    eligible: number;
    completed: number;
    rate: number;
    solo: { eligible: number; completed: number; rate: number };
    team: { eligible: number; completed: number; rate: number };
  };
  stalled: { solo: number; team: number };
  billing: { invoices: number; paidAccounts: number; totalCents: number };
  nextRecipient: { solo: string | null; team: string | null };
};

function rate(completed: number, eligible: number): number {
  if (eligible === 0) return 0;
  return Math.round((completed / eligible) * 10_000) / 10_000;
}

export function buildAnalysisContext(db: DatabaseSync, workspaceId: string): AnalysisContext {
  const workspace = readWorkspaceRow(db, workspaceId);
  if (!workspace) throw new Error("workspace not found");
  const windowStart = readPolicy(db, "finding.window_start");
  const windowEnd = readPolicy(db, "finding.window_end");
  const stats = activationStats(db, workspaceId, windowStart, windowEnd);
  const solo = segmentAccounts(db, workspaceId, "solo_stalled", windowStart, windowEnd);
  const team = segmentAccounts(db, workspaceId, "team_stalled", windowStart, windowEnd);
  const counts = sourceRowCounts(db, workspaceId);

  const accountRow = db.prepare("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?").get(workspaceId) as {
    n: number;
  };
  const billing = db
    .prepare(
      `SELECT COUNT(*) AS invoices, COUNT(DISTINCT account_id) AS paidAccounts,
              COALESCE(SUM(amount_cents), 0) AS totalCents
         FROM invoice WHERE workspace_id = ?`
    )
    .get(workspaceId) as { invoices: number; paidAccounts: number; totalCents: number };

  const sources = db
    .prepare(
      "SELECT kind, label, row_count, match_rate FROM source WHERE workspace_id = ? ORDER BY position"
    )
    .all(workspaceId) as Array<{ kind: string; label: string; row_count: number; match_rate: number }>;

  return {
    window: { start: windowStart, end: windowEnd },
    sources: sources.map((source) => ({
      kind: source.kind,
      label: source.label,
      rows: source.row_count,
      matchRate: source.match_rate
    })),
    accounts: Number(accountRow.n),
    activation: {
      eligible: stats.eligible,
      completed: stats.completed,
      rate: rate(stats.completed, stats.eligible),
      solo: {
        eligible: stats.soloEligible,
        completed: stats.soloCompleted,
        rate: rate(stats.soloCompleted, stats.soloEligible)
      },
      team: {
        eligible: stats.teamEligible,
        completed: stats.teamCompleted,
        rate: rate(stats.teamCompleted, stats.teamEligible)
      }
    },
    stalled: { solo: solo.length, team: team.length },
    billing: {
      invoices: Number(billing.invoices),
      paidAccounts: Number(billing.paidAccounts),
      totalCents: Number(billing.totalCents)
    },
    nextRecipient: {
      solo: solo[0]?.alias ?? null,
      team: team[0]?.alias ?? null
    }
  };
}

/** The same context, rendered as compact text for the model. */
export function contextText(context: AnalysisContext): string {
  return [
    `Analysis window: ${context.window.start} to ${context.window.end}.`,
    `Accounts imported: ${context.accounts}.`,
    `Eligible trials in the window: ${context.activation.eligible}; activated (first project dashboard): ${context.activation.completed} (${(context.activation.rate * 100).toFixed(1)}%).`,
    `Solo-seat: ${context.activation.solo.completed}/${context.activation.solo.eligible} activated (${(context.activation.solo.rate * 100).toFixed(1)}%).`,
    `Team: ${context.activation.team.completed}/${context.activation.team.eligible} activated (${(context.activation.team.rate * 100).toFixed(1)}%).`,
    `Stalled at the first project step: ${context.stalled.solo} solo, ${context.stalled.team} team.`,
    `Billing: ${context.billing.invoices} invoices across ${context.billing.paidAccounts} accounts, ${context.billing.totalCents} cents total.`,
    `Sources: ${context.sources.map((s) => `${s.label} (${s.kind}, ${s.rows} rows, match ${(s.matchRate * 100).toFixed(1)}%)`).join("; ") || "none"}.`,
    `Next recipient if the solo segment is chosen: ${context.nextRecipient.solo ?? "none"}.`,
    `Next recipient if the team segment is chosen: ${context.nextRecipient.team ?? "none"}.`
  ].join("\n");
}
