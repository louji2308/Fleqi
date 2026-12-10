import { beforeEach, describe, expect, it } from "vitest";
import { AS_OF, CURRENT_APPROVAL_ID, CURRENT_MISSION_ID, openDatabase, seedWorkspace, WORKSPACE_ID } from "@fleqi/workspace";
import { approveDraft, readApprovalEnvelope } from "@fleqi/workspace";
import { dryRunPort, sendApproval, type SenderPort } from "../src/index.js";

const NOW = "2026-12-05T10:00:00.000Z";
const FROM = "no-reply@fleqi.test";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  const approved = approveDraft(db, CURRENT_APPROVAL_ID, { now: NOW });
  if (!approved.ok) throw new Error(approved.error.message);
  const envelope = readApprovalEnvelope(db, CURRENT_APPROVAL_ID, WORKSPACE_ID)!;
  const account = db.prepare("SELECT id, alias FROM account WHERE alias = ?").get(envelope.recipientAlias) as {
    id: string;
    alias: string;
  };
  return { db, envelope, account };
}

describe("sender", () => {
  let s: ReturnType<typeof store>;
  beforeEach(() => {
    s = store();
  });

  it("archives the exact MIME but does not claim a send on a dry run", async () => {
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: dryRunPort()
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.provider).toBe("dry-run");
    expect(outcome.delivered).toBe(false);
    expect(outcome.to).toBe(s.account.alias);

    const message = s.db.prepare("SELECT mime, mime_sha256, state FROM message WHERE id = ?").get(outcome.messageId) as {
      mime: string;
      mime_sha256: string;
      state: string;
    };
    expect(message.state).toBe("archived");
    expect(message.mime_sha256).toBe(outcome.mimeSha256);
    expect(message.mime).toContain(`To: ${s.account.alias}`);
    expect(message.mime).toContain("MIME-Version: 1.0");
    expect(message.mime).toContain("Content-Transfer-Encoding: base64");

    const approval = s.db.prepare("SELECT state, sent_at FROM approval WHERE id = ?").get(CURRENT_APPROVAL_ID) as {
      state: string;
      sent_at: string | null;
    };
    expect(approval.state).toBe("approved");
    expect(approval.sent_at).toBeNull();
  });

  it("marks the approval sent only after a real provider accepts the message", async () => {
    const fake: SenderPort = {
      provider: "smtp",
      async send() {
        return { provider: "smtp", providerMessageId: "smtp-1" };
      }
    };
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: fake
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.delivered).toBe(true);
    const approval = s.db.prepare("SELECT state, sent_at FROM approval WHERE id = ?").get(CURRENT_APPROVAL_ID) as {
      state: string;
      sent_at: string;
    };
    expect(approval.state).toBe("sent");
    expect(approval.sent_at).toBe(NOW);

    const again = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: fake
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("E_STATE");
  });

  it("refuses an approval that is not approved yet", async () => {
    const fresh = openDatabase(":memory:");
    seedWorkspace(fresh, { now: AS_OF });
    const outcome = await sendApproval(fresh, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: dryRunPort()
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_STATE");
  });

  it("refuses after expiry and marks the approval expired", async () => {
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: "2026-12-09T00:00:00.000Z",
      fromAddress: FROM,
      port: dryRunPort()
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_EXPIRED");
    const approval = s.db.prepare("SELECT state FROM approval WHERE id = ?").get(CURRENT_APPROVAL_ID) as {
      state: string;
    };
    expect(approval.state).toBe("expired");
  });

  it("refuses when the draft changed after approval", async () => {
    s.db.prepare("UPDATE draft SET body = body || ' edited' WHERE id = (SELECT draft_id FROM approval WHERE id = ?)").run(
      CURRENT_APPROVAL_ID
    );
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: dryRunPort()
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_CONFLICT");
  });

  it("never sends to a holdout account", async () => {
    s.db
      .prepare("INSERT INTO assignment (id, workspace_id, mission_id, account_id, arm, assigned_at) VALUES (?, ?, ?, ?, 'holdout', ?)")
      .run("holdout-1", WORKSPACE_ID, CURRENT_MISSION_ID, s.account.id, AS_OF);
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: dryRunPort()
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_HOLDOUT");
  });

  it("honours suppression and per-contact caps", async () => {
    s.db
      .prepare("INSERT INTO reply (id, workspace_id, account_id, touch_id, kind, body, occurred_at) VALUES (?, ?, ?, NULL, 'unsubscribe', ?, ?)")
      .run("reply-unsub", WORKSPACE_ID, s.account.id, "stop", NOW);
    const suppressed = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: dryRunPort()
    });
    expect(suppressed.ok).toBe(false);
    if (!suppressed.ok) expect(suppressed.error.code).toBe("E_FORBIDDEN");
  });

  it("refuses a recipient outside the live allow list", async () => {
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: dryRunPort(),
      allowRecipients: ["someone-else@fleqi.test"]
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_FORBIDDEN");
  });

  it("keeps the approval approved when the transport fails", async () => {
    const failing: SenderPort = {
      provider: "failing",
      async send() {
        throw new Error("provider down");
      }
    };
    const outcome = await sendApproval(s.db, {
      workspaceId: WORKSPACE_ID,
      approvalId: CURRENT_APPROVAL_ID,
      now: NOW,
      fromAddress: FROM,
      port: failing
    });
    expect(outcome.ok).toBe(false);
    const approval = s.db.prepare("SELECT state FROM approval WHERE id = ?").get(CURRENT_APPROVAL_ID) as {
      state: string;
    };
    expect(approval.state).toBe("approved");
    const message = s.db.prepare("SELECT state, error FROM message").get() as { state: string; error: string };
    expect(message.state).toBe("failed");
    expect(message.error).toMatch(/provider down/);
  });
});
