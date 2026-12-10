import type { DatabaseSync } from "node:sqlite";
import { computeBindingHash } from "@fleqi/policy";
import type { CommandResult, WorkspaceError, WorkspaceView } from "./contract.js";
import { approvalTtlMs, readPolicy, readPolicyNumber, sendCaps } from "./policy.js";
import {
  capUsage,
  one,
  planSplit,
  rows,
  segmentAccounts,
  countTouches
} from "./queries.js";
import { buildView, latestMission } from "./view.js";
import { SEED_VERSION, WORKSPACE_ID, fillWorkspaceWithSample } from "./seed.js";
import { canonicalJson, sha256Hex, uuidFromHex } from "./hash.js";

/**
 * Command layer: the only writer of product state.
 *
 * Every command validates first, writes in one transaction, bumps the
 * workspace revision and returns the rebuilt read model. Refusals are typed
 * (`E_STATE`, `E_EXPIRED`, `E_CAPPED`, `E_CONFLICT`, …) and never partially
 * apply.
 */

export type CommandOptions = { now?: string; actor?: string; workspaceId?: string };

const nowOf = (options: CommandOptions) => options.now ?? new Date().toISOString();
const actorOf = (options: CommandOptions) => options.actor ?? "actor:founder";
const wsOf = (options: CommandOptions) => options.workspaceId ?? WORKSPACE_ID;

function fail(code: WorkspaceError["code"], message: string, detail?: WorkspaceError["detail"]): CommandResult<never> {
  return { ok: false, error: { code, message, ...(detail ? { detail } : {}) } };
}

function workspaceRevision(db: DatabaseSync, workspaceId: string): number {
  const row = one<{ revision: number }>(db, "SELECT revision FROM workspace WHERE id = ?", workspaceId);
  return row?.revision ?? 0;
}

function bump(db: DatabaseSync, workspaceId: string, at: string, actor: string, action: string, detail: string): void {
  db.prepare("UPDATE workspace SET revision = revision + 1 WHERE id = ?").run(workspaceId);
  db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
    at,
    actor,
    action,
    detail
  );
}

function transaction<T>(db: DatabaseSync, work: () => CommandResult<T>): CommandResult<T> {
  db.exec("BEGIN");
  try {
    const result = work();
    if (result.ok) db.exec("COMMIT");
    else db.exec("ROLLBACK");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function view(db: DatabaseSync, workspaceId: string): CommandResult<WorkspaceView> {
  return { ok: true, value: buildView(db, workspaceId) };
}

/** Fill the current workspace with the labelled sample; refuses if it holds data. */
export function loadSample(db: DatabaseSync, options: CommandOptions = {}): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const exists = one<{ id: string }>(db, "SELECT id FROM workspace WHERE id = ?", workspaceId);
    if (!exists) return fail("E_NOT_FOUND", "Workspace not found.");
    const existing = one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?",
      workspaceId
    );
    if (Number(existing?.n ?? 0) > 0) {
      return fail("E_STATE", "This workspace already holds data.", {
        hint: "Use reset for the sample, or connect a source."
      });
    }
    fillWorkspaceWithSample(db, { workspaceId, now: at });
    bump(db, workspaceId, at, actorOf(options), "workspace.load", `Labelled sample ${SEED_VERSION} loaded.`);
    return view(db, workspaceId);
  });
}

/**
 * Reset the labelled sample. A live workspace is never wiped here: real rows
 * are deleted only through an authorised data action (DR-05 / ES-01).
 */
export function resetWorkspace(db: DatabaseSync, options: CommandOptions = {}): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const workspace = one<{ mode: string }>(db, "SELECT mode FROM workspace WHERE id = ?", workspaceId);
    if (!workspace) return fail("E_NOT_FOUND", "Workspace not found.");
    if (workspace.mode !== "sample") {
      return fail("E_STATE", "Only the labelled sample can be reset; a live workspace is never wiped here.");
    }
    fillWorkspaceWithSample(db, { workspaceId, now: at });
    bump(db, workspaceId, at, actorOf(options), "workspace.reset", `Restricted reset to ${SEED_VERSION}.`);
    return view(db, workspaceId);
  });
}

/**
 * Leave the simulation: delete the labelled sample rows and return the
 * workspace to an empty live state, ready for a real source import.
 *
 * Only synthetic sample rows can be cleared; a live workspace is refused.
 */
export function clearSample(
  db: DatabaseSync,
  options: CommandOptions = {}
): CommandResult<{ workspaceId: string }> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const workspace = one<{ mode: string }>(db, "SELECT mode FROM workspace WHERE id = ?", workspaceId);
    if (!workspace) return fail("E_NOT_FOUND", "Workspace not found.");
    if (workspace.mode !== "sample") {
      return fail("E_STATE", "This workspace is already live; there is no sample to clear.");
    }
    for (const table of [
      "job",
      "reply",
      "touch",
      "approval_intent",
      "approval",
      "draft",
      "task",
      "assignment",
      "mission",
      "invoice",
      "usage_event",
      "account",
      "source",
      "fact",
      "receipt"
    ]) {
      db.prepare(`DELETE FROM ${table} WHERE workspace_id = ?`).run(workspaceId);
    }
    db.prepare(
      `UPDATE workspace SET mode = 'live', as_of = ?, baseline_frozen_at = NULL,
        fixture_id = 'none', rng_seed = '', fixture_sha256 = ?
       WHERE id = ?`
    ).run(at, sha256Hex("fleqi/workspace/empty"), workspaceId);
    const windowStart = new Date(Date.parse(at) - 30 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare("UPDATE policy_config SET value = ?, updated_at = ? WHERE key = 'finding.window_start'").run(
      windowStart,
      at
    );
    db.prepare("UPDATE policy_config SET value = ?, updated_at = ? WHERE key = 'finding.window_end'").run(at, at);
    bump(db, workspaceId, at, actorOf(options), "workspace.clear_sample", "Sample rows deleted; workspace is live and empty.");
    // No read model: an empty workspace has no denominators, so the caller
    // re-resolves the gate instead of rendering a zeroed shell.
    return { ok: true, value: { workspaceId } };
  });
}

export function editFact(
  db: DatabaseSync,
  factId: string,
  statement: string,
  options: CommandOptions = {}
): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const ws = one<{ baseline_frozen_at: string | null }>(
      db,
      "SELECT baseline_frozen_at FROM workspace WHERE id = ?",
      wsOf(options)
    );
    if (ws?.baseline_frozen_at) {
      return fail("E_STATE", "The baseline is frozen; edits would break the confirmed facts.", {
        hint: "Reset the workspace to run a new analysis."
      });
    }
    const trimmed = statement.trim();
    if (trimmed.length < 10) {
      return fail("E_VALIDATION", "A fact statement needs at least 10 characters.");
    }
    const existing = one<{ id: string }>(
      db,
      "SELECT id FROM fact WHERE id = ? AND workspace_id = ?",
      factId,
      wsOf(options)
    );
    if (!existing) return fail("E_NOT_FOUND", `Unknown fact: ${factId}`);
    db.prepare(
      "UPDATE fact SET statement = ?, status = 'proposed', updated_at = ? WHERE id = ? AND workspace_id = ?"
    ).run(trimmed, at, factId, wsOf(options));
    bump(db, wsOf(options), at, actorOf(options), "fact.edit", `${factId} edited; requires re-confirmation.`);
    return view(db, wsOf(options));
  });
}

export function decideFact(
  db: DatabaseSync,
  factId: string,
  decision: "confirmed" | "rejected",
  options: CommandOptions = {}
): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const ws = one<{ baseline_frozen_at: string | null }>(
      db,
      "SELECT baseline_frozen_at FROM workspace WHERE id = ?",
      wsOf(options)
    );
    if (ws?.baseline_frozen_at) {
      return fail("E_STATE", "The baseline is frozen; facts can no longer change.");
    }
    const existing = one<{ id: string; status: string }>(
      db,
      "SELECT id, status FROM fact WHERE id = ? AND workspace_id = ?",
      factId,
      wsOf(options)
    );
    if (!existing) return fail("E_NOT_FOUND", `Unknown fact: ${factId}`);
    if (existing.status === decision) return view(db, wsOf(options));
    db.prepare(
      "UPDATE fact SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?"
    ).run(decision, at, factId, wsOf(options));
    bump(db, wsOf(options), at, actorOf(options), `fact.${decision}`, factId);
    return view(db, wsOf(options));
  });
}

export function freezeBaseline(db: DatabaseSync, options: CommandOptions = {}): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const ws = one<{ baseline_frozen_at: string | null }>(
      db,
      "SELECT baseline_frozen_at FROM workspace WHERE id = ?",
      workspaceId
    );
    if (ws?.baseline_frozen_at) {
      return fail("E_STATE", "The baseline is already frozen.");
    }
    const pending = one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM fact WHERE workspace_id = ? AND status = 'proposed'",
      workspaceId
    );
    if (Number(pending?.n ?? 0) > 0) {
      return fail("E_STATE", "Every fact must be confirmed or rejected before the baseline freezes.", {
        pendingFacts: Number(pending?.n ?? 0)
      });
    }
    const confirmed = one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM fact WHERE workspace_id = ? AND status = 'confirmed'",
      workspaceId
    );
    if (Number(confirmed?.n ?? 0) === 0) {
      return fail("E_STATE", "At least one fact must be confirmed.");
    }
    db.prepare("UPDATE workspace SET baseline_frozen_at = ? WHERE id = ?").run(at, workspaceId);
    bump(db, workspaceId, at, actorOf(options), "baseline.freeze", "Fact baseline frozen.");
    return view(db, workspaceId);
  });
}

export function confirmMission(db: DatabaseSync, options: CommandOptions = {}): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const mission = latestMission(db, workspaceId);
    if (!mission) return fail("E_NOT_FOUND", "No mission exists.");
    if (mission.status !== "proposed") {
      return fail("E_STATE", `Mission is ${mission.status}; only a proposed mission can be confirmed.`);
    }
    const ws = one<{ baseline_frozen_at: string | null }>(
      db,
      "SELECT baseline_frozen_at FROM workspace WHERE id = ?",
      workspaceId
    );
    if (!ws?.baseline_frozen_at) {
      return fail("E_STATE", "Confirm the fact baseline before locking a mission.");
    }
    const windowStart = readPolicy(db, "finding.window_start");
    const windowEnd = readPolicy(db, "finding.window_end");
    const segment = segmentAccounts(db, workspaceId, mission.segment_rule, windowStart, windowEnd);
    if (segment.length < 4) {
      return fail("E_STATE", `The segment has only ${segment.length} accounts; a split is not possible.`);
    }
    const split = planSplit(segment, mission.holdout_share);
    const insert = db.prepare(
      `INSERT INTO assignment (id, workspace_id, mission_id, account_id, arm, assigned_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const item of split) {
      insert.run(
        uuidFromHex(sha256Hex(`assignment/${mission.id}/${item.account.id}`)),
        workspaceId,
        mission.id,
        item.account.id,
        item.arm,
        at
      );
    }
    db.prepare("UPDATE mission SET status = 'confirmed', confirmed_at = ? WHERE id = ?").run(at, mission.id);
    bump(
      db,
      workspaceId,
      at,
      actorOf(options),
      "mission.confirm",
      `${mission.id}: ${split.length} accounts split ${split.filter((s) => s.arm === "holdout").length} holdout / ${split.filter((s) => s.arm === "control").length} control / ${split.filter((s) => s.arm === "treatment").length} treatment.`
    );
    return view(db, workspaceId);
  });
}

export function declineMission(
  db: DatabaseSync,
  reason: string,
  options: CommandOptions = {}
): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const mission = latestMission(db, wsOf(options));
    if (!mission) return fail("E_NOT_FOUND", "No mission exists.");
    if (mission.status !== "proposed") {
      return fail("E_STATE", `Mission is ${mission.status}; only a proposed mission can be declined.`);
    }
    const trimmed = reason.trim();
    if (trimmed.length < 3) return fail("E_VALIDATION", "A decline needs a reason.");
    db.prepare("UPDATE mission SET status = 'declined', declined_at = ?, decline_reason = ? WHERE id = ?").run(
      at,
      trimmed,
      mission.id
    );
    bump(db, wsOf(options), at, actorOf(options), "mission.decline", `${mission.id}: ${trimmed}`);
    return view(db, wsOf(options));
  });
}

type ApprovalContext = {
  id: string;
  draft_id: string;
  mission_id: string;
  binding_hash: string;
  issued_at: string;
  expires_at: string;
  state: string;
};

function readApproval(db: DatabaseSync, approvalId: string, workspaceId: string): ApprovalContext | undefined {
  return one<ApprovalContext>(
    db,
    "SELECT * FROM approval WHERE id = ? AND workspace_id = ?",
    approvalId,
    workspaceId
  );
}

function approvalPayload(db: DatabaseSync, approval: ApprovalContext, workspaceId: string) {
  const draft = one<{
    id: string;
    mission_id: string;
    recipient_alias: string;
    subject: string;
    body: string;
    footer: string;
    claim_ledger: string;
  }>(db, "SELECT * FROM draft WHERE id = ? AND workspace_id = ?", approval.draft_id, workspaceId);
  if (!draft) return null;
  return {
    draft_id: draft.id,
    mission_id: draft.mission_id,
    recipient_alias: draft.recipient_alias,
    subject: draft.subject,
    body: draft.body,
    footer: draft.footer,
    claim_refs: (JSON.parse(draft.claim_ledger) as Array<{ queryId: string }>).map((c) => c.queryId),
    evidence_refs: [],
    policy_ref: `policy/approval@${readPolicyNumber(db, "approval.ttl_hours")}h`
  };
}

/** Verify that the stored approval hash still covers the draft the reviewer will see. */
function bindingStillValid(db: DatabaseSync, approval: ApprovalContext, workspaceId: string): boolean {
  const payload = approvalPayload(db, approval, workspaceId);
  return payload !== null && computeBindingHash(payload) === approval.binding_hash;
}

export type ApprovalEnvelope = {
  approvalId: string;
  draftId: string;
  missionId: string;
  recipientAlias: string;
  subject: string;
  body: string;
  footer: string;
  claimRefs: string[];
  state: string;
  expiresAt: string;
  /** True when the stored binding hash still covers the current draft. */
  bindingValid: boolean;
};

/**
 * The reviewed email plus the state a sender must re-check immediately before
 * delivery. One reader owns the binding-hash definition, so the sender cannot
 * drift from the approval command.
 */
export function readApprovalEnvelope(
  db: DatabaseSync,
  approvalId: string,
  workspaceId: string
): ApprovalEnvelope | undefined {
  const approval = readApproval(db, approvalId, workspaceId);
  if (!approval) return undefined;
  const payload = approvalPayload(db, approval, workspaceId);
  if (!payload) return undefined;
  return {
    approvalId: approval.id,
    draftId: payload.draft_id,
    missionId: payload.mission_id,
    recipientAlias: payload.recipient_alias,
    subject: payload.subject,
    body: payload.body,
    footer: payload.footer,
    claimRefs: payload.claim_refs,
    state: approval.state,
    expiresAt: approval.expires_at,
    bindingValid: computeBindingHash(payload) === approval.binding_hash
  };
}

export function approveDraft(
  db: DatabaseSync,
  approvalId: string,
  options: CommandOptions = {}
): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const approval = readApproval(db, approvalId, workspaceId);
    if (!approval) return fail("E_NOT_FOUND", `Unknown approval: ${approvalId}`);
    if (approval.state === "revoked") return fail("E_STATE", "This approval was revoked. A second intent is required.");
    if (approval.state === "sent") return fail("E_STATE", "This approval was already sent.");
    if (approval.state === "approved") return view(db, workspaceId);
    if (Date.parse(at) >= Date.parse(approval.expires_at)) {
      db.prepare("UPDATE approval SET state = 'expired' WHERE id = ?").run(approval.id);
      return fail("E_EXPIRED", "The approval window has expired; review the email again.", {
        expiresAt: approval.expires_at
      });
    }
    if (!bindingStillValid(db, approval, workspaceId)) {
      db.prepare("UPDATE approval SET state = 'revoked' WHERE id = ?").run(approval.id);
      return fail("E_CONFLICT", "An approved field changed after review; the send is blocked.");
    }
    const payload = approvalPayload(db, approval, workspaceId)!;
    const account = one<{ id: string }>(
      db,
      "SELECT id FROM account WHERE alias = ? AND workspace_id = ?",
      payload.recipient_alias,
      workspaceId
    );
    if (!account) return fail("E_NOT_FOUND", "The recipient is not in this workspace.");
    const caps = sendCaps(db);
    const usage = capUsage(db, account.id, at);
    if (usage.last7Days >= caps.per7Days || usage.last30Days >= caps.per30Days) {
      return fail("E_CAPPED", "Per-contact send cap reached; this contact cannot receive another message now.", {
        last7Days: usage.last7Days,
        last30Days: usage.last30Days
      });
    }
    const intentId = uuidFromHex(sha256Hex(`intent/${approval.id}/initial/${at}`));
    db.prepare(
      `INSERT INTO approval_intent (id, workspace_id, approval_id, kind, state, provider_message_id, created_at)
       VALUES (?, ?, ?, 'initial', 'approved', NULL, ?)`
    ).run(intentId, workspaceId, approval.id, at);
    db.prepare("UPDATE approval SET state = 'approved', approved_at = ? WHERE id = ?").run(at, approval.id);
    bump(db, workspaceId, at, actorOf(options), "approval.approve", `${approval.id} bound to ${payload.recipient_alias}.`);
    return view(db, workspaceId);
  });
}

export function undoApproval(
  db: DatabaseSync,
  approvalId: string,
  options: CommandOptions = {}
): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const approval = readApproval(db, approvalId, workspaceId);
    if (!approval) return fail("E_NOT_FOUND", `Unknown approval: ${approvalId}`);
    const sent = countTouches(db, approval.mission_id);
    if (sent > 0 && approval.state === "sent") {
      return fail("E_STATE", "The message was already picked up by the sender; undo is no longer possible.");
    }
    if (approval.state === "revoked") return view(db, workspaceId);
    if (approval.state === "sent") {
      return fail("E_STATE", "The message was already sent; use the suppression path instead.");
    }
    const intentId = uuidFromHex(sha256Hex(`intent/${approval.id}/undo/${at}`));
    db.prepare(
      `INSERT INTO approval_intent (id, workspace_id, approval_id, kind, state, provider_message_id, created_at)
       VALUES (?, ?, ?, 'undo', 'revoked', NULL, ?)`
    ).run(intentId, workspaceId, approval.id, at);
    db.prepare("UPDATE approval SET state = 'revoked', revoked_at = ?, undo_intent_id = ? WHERE id = ?").run(
      at,
      intentId,
      approval.id
    );
    bump(db, workspaceId, at, actorOf(options), "approval.undo", `${approval.id} revoked before pickup.`);
    return view(db, workspaceId);
  });
}

export function secondIntent(
  db: DatabaseSync,
  approvalId: string,
  options: CommandOptions = {}
): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const approval = readApproval(db, approvalId, workspaceId);
    if (!approval) return fail("E_NOT_FOUND", `Unknown approval: ${approvalId}`);
    if (approval.state !== "revoked") {
      return fail("E_STATE", "A second intent is only available after an undo.");
    }
    if (Date.parse(at) >= Date.parse(approval.expires_at)) {
      db.prepare("UPDATE approval SET state = 'expired' WHERE id = ?").run(approval.id);
      return fail("E_EXPIRED", "The approval window has expired; a fresh review is required.", {
        expiresAt: approval.expires_at
      });
    }
    if (!bindingStillValid(db, approval, workspaceId)) {
      return fail("E_CONFLICT", "The draft changed after the second review started.");
    }
    const payload = approvalPayload(db, approval, workspaceId)!;
    const account = one<{ id: string }>(
      db,
      "SELECT id FROM account WHERE alias = ? AND workspace_id = ?",
      payload.recipient_alias,
      workspaceId
    );
    if (!account) return fail("E_NOT_FOUND", "The recipient is not in this workspace.");
    const caps = sendCaps(db);
    const usage = capUsage(db, account.id, at);
    if (usage.last7Days >= caps.per7Days || usage.last30Days >= caps.per30Days) {
      return fail("E_CAPPED", "Per-contact send cap reached.", {
        last7Days: usage.last7Days,
        last30Days: usage.last30Days
      });
    }
    const intentId = uuidFromHex(sha256Hex(`intent/${approval.id}/second/${at}`));
    db.prepare(
      `INSERT INTO approval_intent (id, workspace_id, approval_id, kind, state, provider_message_id, created_at)
       VALUES (?, ?, ?, 'second', 'approved', NULL, ?)`
    ).run(intentId, workspaceId, approval.id, at);
    db.prepare(
      "UPDATE approval SET state = 'approved', approved_at = ?, second_intent_id = ? WHERE id = ?"
    ).run(at, intentId, approval.id);
    bump(db, workspaceId, at, actorOf(options), "approval.second_intent", `${approval.id} re-approved by a second review.`);
    return view(db, workspaceId);
  });
}

/**
 * Simulated send + measurement window. Sends every approved approval to the
 * treatment arm (never the holdout), records touches, then simulates replies
 * and payments deterministically so the results screen has real rows to query.
 * Everything produced here is simulated and labelled as such.
 */
export function advanceMission(db: DatabaseSync, options: CommandOptions = {}): CommandResult<WorkspaceView> {
  return transaction(db, () => {
    const at = nowOf(options);
    const workspaceId = wsOf(options);
    const mission = latestMission(db, workspaceId);
    if (!mission) return fail("E_NOT_FOUND", "No mission exists.");
    if (mission.status !== "confirmed" && mission.status !== "running") {
      return fail("E_STATE", `Mission is ${mission.status}; confirm it before running the window.`);
    }
    const approvals = rows<{ id: string; state: string; expires_at: string }>(
      db,
      "SELECT id, state, expires_at FROM approval WHERE mission_id = ? AND state IN ('approved','queued')",
      mission.id
    );
    const approved = approvals.filter((a) => a.state === "approved");
    const expired = approvals.filter((a) => a.state === "queued" && Date.parse(at) >= Date.parse(a.expires_at));
    for (const approval of expired) {
      db.prepare("UPDATE approval SET state = 'expired' WHERE id = ?").run(approval.id);
    }
    if (approved.length === 0) {
      return fail("E_STATE", "No approval has been confirmed for this mission yet.", {
        queued: approvals.length - expired.length,
        expired: expired.length
      });
    }

    const caps = sendCaps(db);
    const treatment = rows<{ account_id: string; alias: string }>(
      db,
      `SELECT a.account_id, acc.alias FROM assignment a
       JOIN account acc ON acc.id = a.account_id
       WHERE a.mission_id = ? AND a.arm = 'treatment'
       ORDER BY acc.alias`,
      mission.id
    );
    if (treatment.length === 0) return fail("E_STATE", "The mission has no treatment accounts.");

    const approval = approved[0]!;
    const insertTouch = db.prepare(
      `INSERT INTO touch (id, workspace_id, mission_id, account_id, approval_id, sent_at, provider_message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    let sent = 0;
    let capped = 0;
    treatment.forEach((account, index) => {
      const usage = capUsage(db, account.account_id, at);
      if (usage.last7Days >= caps.per7Days || usage.last30Days >= caps.per30Days) {
        capped += 1;
        return;
      }
      const sentAt = new Date(Date.parse(at) + index * 1500).toISOString();
      insertTouch.run(
        uuidFromHex(sha256Hex(`touch/${mission.id}/${account.account_id}/${approval.id}`)),
        workspaceId,
        mission.id,
        account.account_id,
        approval.id,
        sentAt,
        `sim-${sha256Hex(`provider/${mission.id}/${account.account_id}`).slice(0, 16)}`
      );
      sent += 1;
    });
    db.prepare("UPDATE approval SET state = 'sent', sent_at = ? WHERE id = ?").run(at, approval.id);

    // Deterministic simulated outcomes: 6 % treatment paid, 4.5 % control paid.
    let state = Number.parseInt(sha256Hex(`outcomes/${mission.id}`).slice(0, 8), 16) >>> 0;
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const controls = rows<{ account_id: string }>(
      db,
      "SELECT account_id FROM assignment WHERE mission_id = ? AND arm = 'control' ORDER BY account_id",
      mission.id
    );
    const targets: Array<{ accountId: string; rate: number }> = [
      ...treatment.slice(0, Math.round(treatment.length * 0.06)).map((a) => ({ accountId: a.account_id, rate: 0.06 })),
      ...controls.slice(0, Math.round(controls.length * 0.045)).map((a) => ({ accountId: a.account_id, rate: 0.045 }))
    ];
    const insertEvent = db.prepare(
      `INSERT INTO usage_event (id, workspace_id, account_id, kind, occurred_at, metadata)
       VALUES (?, ?, ?, 'paid', ?, ?)`
    );
    const insertInvoice = db.prepare(
      `INSERT INTO invoice (id, workspace_id, account_id, amount_cents, period, issued_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const target of targets) {
      if (next() > 0.85) continue;
      const paidAt = new Date(Date.parse(at) + (1 + Math.floor(next() * 10)) * 24 * 60 * 60 * 1000).toISOString();
      insertEvent.run(
        uuidFromHex(sha256Hex(`paid/${mission.id}/${target.accountId}`)),
        workspaceId,
        target.accountId,
        paidAt,
        JSON.stringify({ simulated: true })
      );
      insertInvoice.run(
        uuidFromHex(sha256Hex(`invoice/${mission.id}/${target.accountId}`)),
        workspaceId,
        target.accountId,
        4900,
        "2027-01",
        paidAt
      );
    }

    const insertReply = db.prepare(
      `INSERT INTO reply (id, workspace_id, account_id, touch_id, kind, body, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    treatment.slice(0, 5).forEach((account, index) => {
      insertReply.run(
        uuidFromHex(sha256Hex(`reply/${mission.id}/${account.account_id}`)),
        workspaceId,
        account.account_id,
        uuidFromHex(sha256Hex(`touch/${mission.id}/${account.account_id}/${approval.id}`)),
        index < 2 ? "positive" : "neutral",
        index < 2 ? "Yes please — how do I create the project?" : "Got it, thanks.",
        new Date(Date.parse(at) + (index + 1) * 6 * 3600_000).toISOString()
      );
    });

    db.prepare("UPDATE mission SET status = 'closed', closed_at = ? WHERE id = ?").run(at, mission.id);
    bump(
      db,
      workspaceId,
      at,
      actorOf(options),
      "mission.advance",
      `${mission.id}: ${sent} simulated sends, ${capped} cap refusals, ${targets.length} simulated purchase attempts.`
    );
    return view(db, workspaceId);
  });
}

/** Exposed for the API health/read paths. */
export function currentRevision(db: DatabaseSync, workspaceId: string): number {
  return workspaceRevision(db, workspaceId);
}

export function currentPayloadHash(db: DatabaseSync, draftId: string, workspaceId: string): string {
  return sha256Hex(canonicalJson({ draftId, revision: workspaceRevision(db, workspaceId) }));
}
