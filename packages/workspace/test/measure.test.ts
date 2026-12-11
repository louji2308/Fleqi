import { describe, expect, it } from "vitest";
import { AS_OF, WORKSPACE_ID, seedWorkspace } from "../src/seed.js";
import { openDatabase } from "../src/db.js";
import {
  ingestPayments,
  ingestReplies,
  readMailboxCursor,
  writeMailboxCursor
} from "../src/measure.js";
import { one } from "../src/queries.js";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  const account = db.prepare("SELECT id, alias FROM account ORDER BY alias LIMIT 1").get() as {
    id: string;
    alias: string;
  };
  return { db, account };
}

const NOW = "2026-12-10T10:00:00.000Z";

describe("inbound measurement intake", () => {
  it("stores a reply once and counts duplicates", () => {
    const { db, account } = store();
    const reply = {
      externalId: "mail-1",
      account: account.alias,
      kind: "positive" as const,
      body: "Yes please",
      occurredAt: NOW
    };
    expect(ingestReplies(db, { workspaceId: WORKSPACE_ID, replies: [reply], now: NOW })).toMatchObject({
      accepted: 1,
      duplicates: 0
    });
    expect(ingestReplies(db, { workspaceId: WORKSPACE_ID, replies: [reply], now: NOW })).toMatchObject({
      accepted: 0,
      duplicates: 1
    });
    const count = one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM reply WHERE account_id = ?", account.id);
    expect(Number(count?.n)).toBe(1);
  });

  it("records an unsubscribe so the sender suppresses the contact", () => {
    const { db, account } = store();
    ingestReplies(db, {
      workspaceId: WORKSPACE_ID,
      replies: [{ externalId: "mail-2", account: account.alias, kind: "unsubscribe", occurredAt: NOW }],
      now: NOW
    });
    const suppression = one<{ kind: string }>(
      db,
      "SELECT kind FROM reply WHERE account_id = ? AND kind = 'unsubscribe'",
      account.id
    );
    expect(suppression?.kind).toBe("unsubscribe");
  });

  it("counts unmatched and invalid replies instead of dropping them", () => {
    const { db } = store();
    const summary = ingestReplies(db, {
      workspaceId: WORKSPACE_ID,
      now: NOW,
      replies: [
        { externalId: "mail-3", account: "nobody@nowhere.test", kind: "neutral", occurredAt: NOW },
        { externalId: "", account: "x@y.test", kind: "neutral", occurredAt: NOW },
        { externalId: "mail-4", account: "x@y.test", kind: "neutral", occurredAt: "not-a-date" }
      ]
    });
    expect(summary).toMatchObject({ accepted: 0, unmatched: 1, invalid: 2 });
  });

  it("links a reply to the account's latest touch and records the event", () => {
    const { db } = store();
    const latest = one<{ id: string; sent_at: string; alias: string }>(
      db,
      `SELECT t.id, t.sent_at, a.alias FROM touch t
        JOIN account a ON a.id = t.account_id
        ORDER BY t.sent_at DESC LIMIT 1`
    );
    expect(latest).toBeTruthy();
    const occurredAt = new Date(Date.parse(latest!.sent_at) + 3_600_000).toISOString();
    const summary = ingestReplies(db, {
      workspaceId: WORKSPACE_ID,
      replies: [{ externalId: "mail-touch", account: latest!.alias, kind: "positive", occurredAt }],
      now: occurredAt,
      source: "imap"
    });
    expect(summary.accepted).toBe(1);
    const reply = one<{ touch_id: string | null }>(
      db,
      "SELECT touch_id FROM reply WHERE occurred_at = ? AND body IS NULL",
      occurredAt
    );
    expect(reply?.touch_id).toBe(latest!.id);
    const event = one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM usage_event WHERE kind = 'email_replied' AND external_id = 'reply:mail-touch'"
    );
    expect(Number(event?.n)).toBe(1);
  });

  it("round-trips the mailbox high-water mark", () => {
    const { db } = store();
    expect(readMailboxCursor(db, WORKSPACE_ID, "INBOX")).toMatchObject({ lastUid: 0, uidValidity: null });
    writeMailboxCursor(db, {
      workspaceId: WORKSPACE_ID,
      mailbox: "INBOX",
      uidValidity: "77",
      lastUid: 42,
      now: NOW
    });
    expect(readMailboxCursor(db, WORKSPACE_ID, "INBOX")).toMatchObject({
      lastUid: 42,
      uidValidity: "77"
    });
    writeMailboxCursor(db, {
      workspaceId: WORKSPACE_ID,
      mailbox: "INBOX",
      uidValidity: "78",
      lastUid: 3,
      now: NOW
    });
    expect(readMailboxCursor(db, WORKSPACE_ID, "INBOX")).toMatchObject({
      lastUid: 3,
      uidValidity: "78"
    });
  });

  it("writes an invoice and a paid event once per external payment id", () => {
    const { db, account } = store();
    const payment = {
      externalId: "pi_1",
      account: account.alias,
      amountCents: 4900,
      period: "2026-12",
      occurredAt: NOW
    };
    expect(ingestPayments(db, { workspaceId: WORKSPACE_ID, payments: [payment], now: NOW })).toMatchObject({
      accepted: 1
    });
    expect(ingestPayments(db, { workspaceId: WORKSPACE_ID, payments: [payment], now: NOW })).toMatchObject({
      accepted: 0,
      duplicates: 1
    });
    const invoices = one<{ n: number; total: number }>(
      db,
      "SELECT COUNT(*) AS n, SUM(amount_cents) AS total FROM invoice WHERE account_id = ? AND external_id = 'pi_1'",
      account.id
    );
    expect(Number(invoices?.n)).toBe(1);
    expect(Number(invoices?.total)).toBe(4900);
    const paid = one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM usage_event WHERE account_id = ? AND kind = 'paid' AND external_id = 'payment:pi_1'",
      account.id
    );
    expect(Number(paid?.n)).toBe(1);
  });
});
