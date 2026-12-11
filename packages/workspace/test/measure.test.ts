import { describe, expect, it } from "vitest";
import { AS_OF, WORKSPACE_ID, seedWorkspace } from "../src/seed.js";
import { openDatabase } from "../src/db.js";
import { ingestPayments, ingestReplies } from "../src/measure.js";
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
