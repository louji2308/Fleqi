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
  input: { workspaceId: string; replies: ReplyRecord[]; now: string; source?: string }
): IntakeSummary {
  const summary: IntakeSummary = { accepted: 0, duplicates: 0, unmatched: 0, invalid: 0 };
  const source = input.source ?? "webhook";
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
      // A reply is evidence for the metric only when it belongs to a touch.
      // Use the latest touch sent to that account at or before the reply.
      const touch = one<{ id: string }>(
        db,
        `SELECT t.id FROM touch t
          WHERE t.account_id = ? AND t.sent_at <= ?
          ORDER BY t.sent_at DESC LIMIT 1`,
        account,
        reply.occurredAt
      );
      const id = uuidFromHex(sha256Hex(`fleqi/reply/${input.workspaceId}/${reply.externalId}`));
      const result = db
        .prepare(
          `INSERT INTO reply (id, workspace_id, account_id, touch_id, kind, body, occurred_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`
        )
        .run(
          id,
          input.workspaceId,
          account,
          touch?.id ?? null,
          reply.kind,
          reply.body ?? null,
          reply.occurredAt
        );
      if (Number(result.changes) === 1) {
        summary.accepted += 1;
        db.prepare(
          `INSERT INTO usage_event (id, workspace_id, account_id, kind, occurred_at, metadata, external_id)
           VALUES (?, ?, ?, 'email_replied', ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`
        ).run(
          uuidFromHex(sha256Hex(`fleqi/usage-event/reply/${id}`)),
          input.workspaceId,
          account,
          reply.occurredAt,
          JSON.stringify({ source, kind: reply.kind }),
          `reply:${reply.externalId}`
        );
      } else summary.duplicates += 1;
    }
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      input.now,
      `intake:replies:${source}`,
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

/** Every address a workspace already knows, used to bound a mailbox search. */
export function accountAliases(db: DatabaseSync, workspaceId: string): string[] {
  return db
    .prepare("SELECT DISTINCT alias FROM account WHERE workspace_id = ? ORDER BY alias")
    .all(workspaceId)
    .map((row) => String((row as { alias: string }).alias))
    .filter((alias) => alias.includes("@"));
}

export type MailboxCursor = {
  mailbox: string;
  uidValidity: string | null;
  lastUid: number;
};

/**
 * The poller's high-water mark, so a second poll fetches only newer mail.
 * A changed UIDVALIDITY means the server renumbered the mailbox; the cursor is
 * then reset rather than trusting a stale UID.
 */
export function readMailboxCursor(
  db: DatabaseSync,
  workspaceId: string,
  mailbox: string
): MailboxCursor {
  const row = one<{ mailbox: string; uid_validity: string | null; last_uid: number }>(
    db,
    "SELECT mailbox, uid_validity, last_uid FROM mailbox_cursor WHERE workspace_id = ? AND mailbox = ?",
    workspaceId,
    mailbox
  );
  return row
    ? { mailbox: row.mailbox, uidValidity: row.uid_validity, lastUid: Number(row.last_uid) }
    : { mailbox, uidValidity: null, lastUid: 0 };
}

export function writeMailboxCursor(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    mailbox: string;
    uidValidity: string | null;
    lastUid: number;
    now: string;
  }
): void {
  db.prepare(
    `INSERT INTO mailbox_cursor (workspace_id, mailbox, uid_validity, last_uid, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id, mailbox) DO UPDATE SET
       uid_validity = excluded.uid_validity,
       last_uid = excluded.last_uid,
       updated_at = excluded.updated_at`
  ).run(input.workspaceId, input.mailbox, input.uidValidity, input.lastUid, input.now);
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
