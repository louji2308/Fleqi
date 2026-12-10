import type { DatabaseSync } from "node:sqlite";
import {
  capUsage,
  readApprovalEnvelope,
  sendCaps,
  sha256Hex,
  uuidFromHex,
  type WorkspaceError
} from "@fleqi/workspace";
import { buildMime } from "./mime.js";
import type { SenderPort } from "./port.js";

/**
 * Deliver one approved email.
 *
 * Immediately before any transport call the sender re-reads the approval and
 * re-checks: state, expiry, binding hash, recipient workspace, holdout,
 * suppression and per-contact caps. The exact MIME is archived first; a failed
 * transport marks the archive failed and never marks the approval sent.
 * Nothing here is simulated: the default port is a dry run, and a live port is
 * only passed in by a caller that has explicit authorisation.
 */

export type SendOutcome =
  | {
      ok: true;
      messageId: string;
      provider: string;
      providerMessageId: string;
      mimeSha256: string;
      to: string;
      /** False for the dry run: the message is archived but nothing left the machine. */
      delivered: boolean;
    }
  | { ok: false; error: WorkspaceError };

export type SendOptions = {
  workspaceId: string;
  approvalId: string;
  now: string;
  port: SenderPort;
  fromAddress: string;
  /** Live sends are restricted to these addresses until the founder authorises production. */
  allowRecipients?: string[];
};

function fail(code: WorkspaceError["code"], message: string, detail?: WorkspaceError["detail"]): SendOutcome {
  return { ok: false, error: { code, message, ...(detail ? { detail } : {}) } };
}

export async function sendApproval(db: DatabaseSync, options: SendOptions): Promise<SendOutcome> {
  const { workspaceId, approvalId, now, port } = options;
  const envelope = readApprovalEnvelope(db, approvalId, workspaceId);
  if (!envelope) return fail("E_NOT_FOUND", `Unknown approval: ${approvalId}`);
  if (envelope.state === "sent") return fail("E_STATE", "This approval was already sent.");
  if (envelope.state !== "approved") {
    return fail("E_STATE", `Approval is ${envelope.state}; approve the exact email first.`);
  }
  if (Date.parse(now) >= Date.parse(envelope.expiresAt)) {
    db.prepare("UPDATE approval SET state = 'expired' WHERE id = ? AND state = 'approved'").run(approvalId);
    return fail("E_EXPIRED", "The approval window has expired; review the email again.", {
      expiresAt: envelope.expiresAt
    });
  }
  if (!envelope.bindingValid) {
    return fail("E_CONFLICT", "An approved field changed after review; the send is blocked.");
  }

  const account = db
    .prepare("SELECT id, alias FROM account WHERE workspace_id = ? AND alias = ? COLLATE NOCASE")
    .get(workspaceId, envelope.recipientAlias) as { id: string; alias: string } | undefined;
  if (!account) return fail("E_NOT_FOUND", "The recipient is not in this workspace.");

  const assignment = db
    .prepare("SELECT arm FROM assignment WHERE mission_id = ? AND account_id = ?")
    .get(envelope.missionId, account.id) as { arm: string } | undefined;
  if (assignment?.arm === "holdout") {
    return fail("E_HOLDOUT", "The recipient is in the holdout arm and can never receive a message.");
  }

  const suppressed = db
    .prepare(
      `SELECT kind FROM reply WHERE workspace_id = ? AND account_id = ?
         AND kind IN ('unsubscribe','complaint','bounce') ORDER BY occurred_at DESC LIMIT 1`
    )
    .get(workspaceId, account.id) as { kind: string } | undefined;
  if (suppressed) {
    return fail("E_FORBIDDEN", `The recipient is suppressed (${suppressed.kind}).`, { reason: suppressed.kind });
  }

  const caps = sendCaps(db);
  const usage = capUsage(db, account.id, now);
  if (usage.last7Days >= caps.per7Days || usage.last30Days >= caps.per30Days) {
    return fail("E_CAPPED", "Per-contact send cap reached.", {
      last7Days: usage.last7Days,
      last30Days: usage.last30Days
    });
  }

  if (options.allowRecipients && !options.allowRecipients.includes(account.alias.toLowerCase())) {
    return fail("E_FORBIDDEN", "Live sending is restricted to allow-listed recipients.", {
      recipient: account.alias
    });
  }

  const domain = options.fromAddress.split("@")[1] ?? "fleqi.local";
  const mime = buildMime({
    from: options.fromAddress,
    to: account.alias,
    subject: envelope.subject,
    body: envelope.body,
    footer: envelope.footer,
    date: now,
    messageId: `<fq-${sha256Hex(`${approvalId}:${now}`).slice(0, 24)}@${domain}>`,
    unsubscribe: `unsubscribe@${domain}`
  });
  const mimeSha256 = sha256Hex(mime);
  const messageId = uuidFromHex(sha256Hex(`fleqi/message/${approvalId}/${mimeSha256}`));

  const delivered = db
    .prepare("SELECT id FROM message WHERE approval_id = ? AND mime_sha256 = ? AND state = 'sent'")
    .get(approvalId, mimeSha256) as { id: string } | undefined;
  if (delivered) return fail("E_STATE", "This exact message was already delivered.");

  db.prepare(
    `INSERT INTO message (id, workspace_id, approval_id, account_id, to_address, subject, mime, mime_sha256,
       provider, provider_message_id, state, error, created_at, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'archived', NULL, ?, NULL)
     ON CONFLICT (id) DO NOTHING`
  ).run(
    messageId,
    workspaceId,
    approvalId,
    account.id,
    account.alias,
    envelope.subject,
    mime,
    mimeSha256,
    port.provider,
    now
  );

  try {
    const delivery = await port.send({ mime, from: options.fromAddress, to: account.alias });
    const delivered = delivery.provider !== "dry-run";
    if (delivered) {
      db.prepare(
        `UPDATE message SET state = 'sent', provider = ?, provider_message_id = ?, sent_at = ?
          WHERE id = ? AND state = 'archived'`
      ).run(delivery.provider, delivery.providerMessageId, now, messageId);
      db.prepare("UPDATE approval SET state = 'sent', sent_at = ? WHERE id = ? AND state = 'approved'").run(
        now,
        approvalId
      );
    } else {
      db.prepare("UPDATE message SET provider = ?, provider_message_id = ? WHERE id = ? AND state = 'archived'").run(
        delivery.provider,
        delivery.providerMessageId,
        messageId
      );
    }
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      now,
      `sender:${delivery.provider}`,
      delivered ? "approval.sent" : "approval.dry_run",
      delivered
        ? `${approvalId} → ${account.alias}; message ${messageId}, provider id ${delivery.providerMessageId}.`
        : `${approvalId} → ${account.alias}; archived as ${messageId}, nothing delivered (dry run).`
    );
    return {
      ok: true,
      messageId,
      provider: delivery.provider,
      providerMessageId: delivery.providerMessageId,
      mimeSha256,
      to: account.alias,
      delivered
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "transport failed";
    db.prepare("UPDATE message SET state = 'failed', error = ? WHERE id = ?").run(message, messageId);
    return fail("E_STATE", "The provider refused the message; the approval stays approved for a retry.", {
      reason: message
    });
  }
}
