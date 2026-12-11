import type { DatabaseSync } from "node:sqlite";
import { sha256Hex, uuidFromHex } from "./hash.js";

/**
 * Inbound measurement rows.
 *
 * Replies and payments arrive from a provider webhook (or a mailbox poller
 * later) and are written here. Ids are content-addressed from the provider's
 * external id, so a redelivered webhook is a no-op instead of a duplicate.
 * Rows that cannot be matched to an account are counted and returned, never
 * silently dropped.
 */

export const REPLY_KINDS = ["positive", "neutral", "unsubscribe", "bounce", "complaint"] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];

export type ReplyRecord = {
  externalId: string;
  account: string;
  kind: ReplyKind;
  body?: string;
  occurredAt: string;
};

export type PaymentRecord = {
  externalId: string;
  account: string;
  amountCents: number;
  period: string;
  occurredAt: string;
};

export type IntakeSummary = {
  accepted: number;
  duplicates: number;
  unmatched: number;
  invalid: number;
};

function one<T>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

function accountId(db: DatabaseSync, workspaceId: string, reference: string): string | undefined {
  return one<{ id: string }>(
    db,
    `SELECT id FROM account WHERE workspace_id = ? AND (external_id = ? OR alias = ? COLLATE NOCASE) LIMIT 1`,
    workspaceId,
    reference,
    reference
  )?.id;
}

export function ingestReplies(
  db: DatabaseSync,
  input: { workspaceId: string; replies: ReplyRecord[]; now: string }
): IntakeSummary {
  const summary: IntakeSummary = { accepted: 0, duplicates: 0, unmatched: 0, invalid: 0 };
  db.exec("BEGIN");
  try {
    for (const reply of input.replies) {
      const kind = REPLY_KINDS.includes(reply.kind);
      if (!reply.externalId || !kind || Number.isNaN(Date.parse(reply.occurredAt))) {
        summary.invalid += 1;
        continue;
      }
      const account = accountId(db, input.workspaceId, reply.account);
      if (!account) {
        summary.unmatched += 1;
        continue;
      }
      const id = uuidFromHex(sha256Hex(`fleqi/reply/${input.workspaceId}/${reply.externalId}`));
      const result = db
        .prepare(
          `INSERT INTO reply (id, workspace_id, account_id, touch_id, kind, body, occurred_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`
        )
        .run(id, input.workspaceId, account, reply.kind, reply.body ?? null, reply.occurredAt);
      if (Number(result.changes) === 1) summary.accepted += 1;
      else summary.duplicates += 1;
    }
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      input.now,
      "intake:replies",
      "replies.ingested",
      `${summary.accepted} accepted, ${summary.duplicates} duplicates, ${summary.unmatched} unmatched, ${summary.invalid} invalid.`
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return summary;
}

export function ingestPayments(
  db: DatabaseSync,
  input: { workspaceId: string; payments: PaymentRecord[]; now: string }
): IntakeSummary {
  const summary: IntakeSummary = { accepted: 0, duplicates: 0, unmatched: 0, invalid: 0 };
  db.exec("BEGIN");
  try {
    for (const payment of input.payments) {
      if (
        !payment.externalId ||
        !Number.isFinite(payment.amountCents) ||
        payment.amountCents < 0 ||
        Number.isNaN(Date.parse(payment.occurredAt))
      ) {
        summary.invalid += 1;
        continue;
      }
      const account = accountId(db, input.workspaceId, payment.account);
      if (!account) {
        summary.unmatched += 1;
        continue;
      }
      const invoiceId = uuidFromHex(sha256Hex(`fleqi/invoice/${input.workspaceId}/${payment.externalId}`));
      const eventId = uuidFromHex(sha256Hex(`fleqi/payment-event/${input.workspaceId}/${payment.externalId}`));
      const period = payment.period || payment.occurredAt.slice(0, 7);
      const invoice = db
        .prepare(
          `INSERT INTO invoice (id, workspace_id, account_id, amount_cents, period, issued_at, external_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`
        )
        .run(
          invoiceId,
          input.workspaceId,
          account,
          Math.round(payment.amountCents),
          period,
          payment.occurredAt,
          payment.externalId
        );
      if (Number(invoice.changes) !== 1) {
        summary.duplicates += 1;
        continue;
      }
      db.prepare(
        `INSERT INTO usage_event (id, workspace_id, account_id, kind, occurred_at, metadata, external_id)
         VALUES (?, ?, ?, 'paid', ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`
      ).run(
        eventId,
        input.workspaceId,
        account,
        payment.occurredAt,
        JSON.stringify({ source: "payment-webhook" }),
        `payment:${payment.externalId}`
      );
      summary.accepted += 1;
    }
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      input.now,
      "intake:payments",
      "payments.ingested",
      `${summary.accepted} accepted, ${summary.duplicates} duplicates, ${summary.unmatched} unmatched, ${summary.invalid} invalid.`
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return summary;
}
