import type { DatabaseSync } from "node:sqlite";
import { computeBindingHash } from "@fleqi/policy";
import { holdoutAggregate, planSplit, segmentAccounts, sourceRowCounts } from "./queries.js";
import { POLICY_DEFAULTS } from "./policy.js";
import { sha256Hex, uuidFromHex } from "./hash.js";

/**
 * Deterministic Kestrel seed (SD-01–05).
 *
 * Every value below is generated into rows once, then read back by queries.
 * The numbers the product shows are consequences of the rows:
 *   800 eligible trials in the analysis window, exactly 168 activated
 *   (solo 60/400 = 15 %, team 108/400 = 27 %), 632 stalled,
 *   prior mission on 292 team-stalled accounts → 58 holdout / 117 / 117,
 *   current mission proposed on 340 solo-stalled accounts.
 *
 * Kestrel and Priya are fictional. The workspace stays `simulated` until a real
 * connector replaces the seed; the label is carried in the view, not inferred.
 */

export const SEED_VERSION = "kestrel-v2";

export const WORKSPACE_ID = uuidFromHex(sha256Hex("fleqi/workspace/kestrel"));
export const AS_OF = "2026-12-05T09:00:00.000Z";
const WINDOW_START = "2026-10-06T00:00:00.000Z";
const WINDOW_END = "2026-11-05T23:59:59.000Z";
const DAY = 24 * 60 * 60 * 1000;

export const PRIOR_MISSION_ID = uuidFromHex(sha256Hex("fleqi/mission/prior"));
export const CURRENT_MISSION_ID = uuidFromHex(sha256Hex("fleqi/mission/current"));
export const PRIOR_DRAFT_ID = uuidFromHex(sha256Hex("fleqi/draft/prior"));
export const CURRENT_DRAFT_ID = uuidFromHex(sha256Hex("fleqi/draft/current"));
export const PRIOR_APPROVAL_ID = uuidFromHex(sha256Hex("fleqi/approval/prior"));
export const PRIOR_SECOND_APPROVAL_ID = uuidFromHex(sha256Hex("fleqi/approval/prior/second"));
export const CURRENT_APPROVAL_ID = uuidFromHex(sha256Hex("fleqi/approval/current"));
export const PRIOR_BATCH_ID = uuidFromHex(sha256Hex("fleqi/batch/prior"));

const iso = (ms: number) => new Date(ms).toISOString();

function mulberry32(seed: string): () => number {
  let a = Number.parseInt(sha256Hex(seed).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = a;
  }
  return copy;
}

const accountId = (index: number) => uuidFromHex(sha256Hex(`fleqi/account/${index}`));
const accountAlias = (index: number) => `founder.${String(index + 1).padStart(4, "0")}@kestrel.example`;
const eventId = (key: string) => uuidFromHex(sha256Hex(`fleqi/event/${key}`));

type AccountDraft = {
  id: string;
  alias: string;
  seats: number;
  signedUpAt: string;
  activatedAt: string | null;
  cohort: "window" | "outside";
};

function buildAccounts(rng: () => number): AccountDraft[] {
  const accounts: AccountDraft[] = [];
  const pool: Array<{ seats: number; activated: boolean }> = [];
  for (let i = 0; i < 400; i += 1) pool.push({ seats: 1, activated: i < 60 });
  for (let i = 0; i < 400; i += 1) pool.push({ seats: 3 + (i % 6), activated: i < 108 });
  const windowPool = shuffle(pool, rng);
  const span = Date.parse(WINDOW_END) - Date.parse(WINDOW_START);

  for (let i = 0; i < 800; i += 1) {
    const spec = windowPool[i]!;
    const signedUp = Date.parse(WINDOW_START) + Math.floor((i * span) / 800);
    accounts.push({
      id: accountId(i),
      alias: accountAlias(i),
      seats: spec.seats,
      signedUpAt: iso(signedUp),
      activatedAt: spec.activated ? iso(signedUp + (1 + (i % 4)) * DAY + (i % 23) * 3600_000) : null,
      cohort: "window"
    });
  }

  for (let i = 0; i < 440; i += 1) {
    const before = i < 220;
    const base = before ? Date.parse("2026-08-01T00:00:00.000Z") : Date.parse("2026-11-06T00:00:00.000Z");
    const spanDays = before ? 65 : 28;
    const signedUp = base + Math.floor(((i % 220) * spanDays * DAY) / 220);
    const seats = i % 5 === 0 ? 1 : 3 + (i % 5);
    const activated = rng() < (seats === 1 ? 0.16 : 0.29);
    accounts.push({
      id: accountId(800 + i),
      alias: accountAlias(800 + i),
      seats,
      signedUpAt: iso(signedUp),
      activatedAt: activated ? iso(signedUp + 2 * DAY) : null,
      cohort: "outside"
    });
  }

  return accounts;
}

export function isSeeded(db: DatabaseSync): boolean {
  const row = db.prepare("SELECT COUNT(*) AS n FROM workspace").get() as { n: number };
  return Number(row.n) > 0;
}

export function workspaceExists(db: DatabaseSync, workspaceId: string): boolean {
  const row = db.prepare("SELECT COUNT(*) AS n FROM workspace WHERE id = ?").get(workspaceId) as { n: number };
  return Number(row.n) > 0;
}

export type SeedOptions = {
  databasePath?: string;
  now?: string;
  transaction?: boolean;
  /** Fill this workspace instead of the default Kestrel id. */
  workspaceId?: string;
  /** Workspace display name when the sample creates the row itself. */
  name?: string;
};

function insertWorkspaceRow(
  db: DatabaseSync,
  workspaceId: string,
  name: string,
  databasePath: string,
  now: string
): void {
  db.prepare(
    `INSERT INTO workspace (id, name, founder, plan, mode, as_of, revision, baseline_frozen_at,
      fixture_id, rng_seed, fixture_sha256, database_path, created_at)
     VALUES (?, ?, ?, ?, 'sample', ?, 0, NULL, ?, ?, ?, ?, ?)`
  ).run(
    workspaceId,
    name,
    "Priya",
    "Pro • sample plan",
    AS_OF,
    `SD-02-kestrel-${SEED_VERSION}`,
    "kestrel-demo-2026-12-05",
    sha256Hex(`${SEED_VERSION}|kestrel`),
    databasePath,
    now
  );
}

/**
 * Create a real, empty workspace owned by a new account.
 *
 * No sample rows are written: the workspace starts with zero accounts, zero
 * facts and zero missions until the owner connects a source (P-6.2) or
 * explicitly loads the labelled sample. `fixture_id` records `none` so a
 * reader can tell an empty real workspace from a simulation.
 */
export function createEmptyWorkspace(
  db: DatabaseSync,
  input: { workspaceId: string; name: string; founder: string; now?: string; databasePath?: string }
): void {
  const now = input.now ?? new Date().toISOString();
  db.prepare(
    `INSERT INTO workspace (id, name, founder, plan, mode, as_of, revision, baseline_frozen_at,
      fixture_id, rng_seed, fixture_sha256, database_path, created_at)
     VALUES (?, ?, ?, 'Trial', 'live', ?, 0, NULL, 'none', '', ?, ?, ?)`
  ).run(
    input.workspaceId,
    input.name,
    input.founder,
    now,
    sha256Hex("fleqi/workspace/empty"),
    input.databasePath ?? ":memory:",
    now
  );
  // A live workspace starts with the architecture's policy values; the
  // analysis window is the last 30 days up to the creation time. Loading the
  // labelled sample later replaces these with the sample's frozen window.
  const windowStart = new Date(Date.parse(now) - 30 * 24 * 60 * 60 * 1000).toISOString();
  for (const policy of POLICY_DEFAULTS) {
    const value =
      policy.key === "finding.window_start"
        ? windowStart
        : policy.key === "finding.window_end"
          ? now
          : policy.value;
    db.prepare(
      `INSERT INTO policy_config (key, value, source, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, source = excluded.source, updated_at = excluded.updated_at`
    ).run(policy.key, value, policy.source, now);
  }
}

/**
 * Replace this workspace's rows with the labelled Kestrel sample.
 *
 * The workspace row and its memberships survive, so an authenticated owner
 * keeps their account. Every row is written under the same workspace id and
 * the workspace flips to `sample`, which is what the Simulated header reads.
 */
export function fillWorkspaceWithSample(
  db: DatabaseSync,
  options: { workspaceId: string; now?: string; databasePath?: string }
): void {
  const now = options.now ?? AS_OF;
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
    db.prepare(`DELETE FROM ${table} WHERE workspace_id = ?`).run(options.workspaceId);
  }
  db.prepare(
    `UPDATE workspace SET mode = 'sample', as_of = ?, baseline_frozen_at = NULL,
      fixture_id = ?, rng_seed = ?, fixture_sha256 = ?, database_path = ?
     WHERE id = ?`
  ).run(
    AS_OF,
    `SD-02-kestrel-${SEED_VERSION}`,
    "kestrel-demo-2026-12-05",
    sha256Hex(`${SEED_VERSION}|kestrel`),
    options.databasePath ?? ":memory:",
    options.workspaceId
  );
  insertSampleRows(db, options.workspaceId, now);
}

export function seedWorkspace(db: DatabaseSync, options: SeedOptions = {}): void {
  if (isSeeded(db)) throw new Error("workspace already seeded");
  const workspaceId = options.workspaceId ?? WORKSPACE_ID;
  const now = options.now ?? AS_OF;
  const ownTransaction = options.transaction !== false;
  if (ownTransaction) db.exec("BEGIN");
  try {
    insertWorkspaceRow(
      db,
      workspaceId,
      options.name ?? "Kestrel",
      options.databasePath ?? ":memory:",
      now
    );
    insertSampleRows(db, workspaceId, now);
    if (ownTransaction) db.exec("COMMIT");
  } catch (error) {
    if (ownTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function insertSampleRows(db: DatabaseSync, workspaceId: string, now: string): void {
  const rng = mulberry32(`${SEED_VERSION}:kestrel`);
  const accounts = buildAccounts(rng);
  const nowMs = Date.parse(now);
  // The current approval window is anchored to the seeding clock, so a fresh
  // demo database always has a live, reviewable 48-hour approval. Historical
  // rows for the prior mission keep their fixed dates.
  const currentDraftAt = nowMs - 2 * 60 * 60 * 1000;
  const currentReviewedAt = currentDraftAt + 6 * 60 * 1000;
  const currentIssuedAt = nowMs - 60 * 60 * 1000;
  const currentExpiresAt = currentIssuedAt + 48 * 60 * 60 * 1000;
  const currentReminderAt = currentIssuedAt + 24 * 60 * 60 * 1000;

  for (const policy of POLICY_DEFAULTS) {
    db.prepare(
      `INSERT INTO policy_config (key, value, source, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, source = excluded.source, updated_at = excluded.updated_at`
    ).run(policy.key, policy.value, policy.source, now);
  }

  {
    const insertAccount = db.prepare(
      `INSERT INTO account (id, workspace_id, alias, seats, signed_up_at, activated_at, cohort, source_as_of)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertEvent = db.prepare(
      `INSERT INTO usage_event (id, workspace_id, account_id, kind, occurred_at, metadata)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    for (const account of accounts) {
      insertAccount.run(
        account.id,
        workspaceId,
        account.alias,
        account.seats,
        account.signedUpAt,
        account.activatedAt,
        account.cohort,
        AS_OF
      );
      insertEvent.run(
        eventId(`${account.id}:signup`),
        workspaceId,
        account.id,
        "signup",
        account.signedUpAt,
        "{}"
      );
      if (account.activatedAt) {
        insertEvent.run(
          eventId(`${account.id}:dashboard`),
          workspaceId,
          account.id,
          "dashboard_open",
          account.activatedAt,
          "{}"
        );
        if (rng() < 0.6) {
          insertEvent.run(
            eventId(`${account.id}:project`),
            workspaceId,
            account.id,
            "project_created",
            iso(Date.parse(account.activatedAt) + DAY),
            "{}"
          );
        }
      }
    }

    const facts = [
      {
        id: "fact-activation",
        statement: "Activation means an invited team member opens the first project dashboard.",
        sourceLabel: "Onboarding guide • section 2",
        excerpt:
          "A trial is considered activated once an invited team member opens the first project dashboard. Opens of the marketing site or the settings page do not count.",
        trust: "verified source",
        activation: "first_project_dashboard_at",
        paid: "subscription_status = active",
        status: "proposed"
      },
      {
        id: "fact-trial-window",
        statement: "A trial lasts 14 days from signup, and a paid subscription continues the workspace.",
        sourceLabel: "Pricing page • FAQ",
        excerpt: "Every trial runs for 14 days. Upgrade any time and your workspace keeps its data.",
        trust: "verified source",
        activation: "n/a",
        paid: "subscription_status = active",
        status: "proposed"
      },
      {
        id: "fact-price",
        statement: "The monthly plan costs US$49 per workspace.",
        sourceLabel: "Pricing page • cached copy",
        excerpt: "Plans start at US$39 per month.",
        trust: "rejected source",
        activation: "n/a",
        paid: "n/a",
        status: "rejected"
      }
    ] as const;

    facts.forEach((fact, position) => {
      db.prepare(
        `INSERT INTO fact (id, workspace_id, position, statement, source_label, excerpt, trust,
          mapping_activation, mapping_paid, metric_version, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        fact.id,
        workspaceId,
        position,
        fact.statement,
        fact.sourceLabel,
        fact.excerpt,
        fact.trust,
        fact.activation,
        fact.paid,
        "metric-contract-v1",
        fact.status,
        now
      );
    });

    const insertMission = db.prepare(
      `INSERT INTO mission (id, workspace_id, position, status, goal, trigger_code, tool, tool_args,
        tool_result, reason, segment, segment_rule, metric, window_label, window_start, window_end,
        forecast_lift, detectable_lift, comparison, holdout_share, decline_reason, created_at,
        confirmed_at, declined_at, closed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    insertMission.run(
      PRIOR_MISSION_ID,
      workspaceId,
      0,
      "closed",
      "Nudge stalled team trials to create their first project.",
      "code: activation_rate < 0.25 for 7 days",
      "read_usage_summary",
      '{ "step": "first_project", "range": "30d", "seats": ">1" }',
      "ok • 292 rows • simulated",
      "Team accounts stall later than solo accounts but convert more often once they create a first project.",
      "Trial accounts with more than one seat, stalled at the first project step for 5+ days",
      "team_stalled",
      "activation_rate",
      "2026-11-21 → 2026-12-05",
      "2026-11-21T09:00:00.000Z",
      "2026-12-05T09:00:00.000Z",
      0.06,
      0.055,
      "assigned control vs assigned treatment",
      0.2,
      null,
      "2026-11-21T08:30:00.000Z",
      "2026-11-21T08:55:00.000Z",
      null,
      "2026-12-05T09:00:00.000Z"
    );

    insertMission.run(
      CURRENT_MISSION_ID,
      workspaceId,
      1,
      "proposed",
      "Nudge invited solo accounts to open their first project dashboard.",
      "code: activation_rate < 0.25 for 7 days",
      "read_usage_summary",
      '{ "step": "first_project", "range": "30d", "seats": "=1" }',
      "ok • 340 rows • simulated",
      "Solo accounts complete the first project step at roughly half the rate of team accounts in the same window.",
      "Solo-seat trial accounts stalled at the first project step for 5+ days",
      "solo_stalled",
      "activation_rate",
      "next 14 days",
      "2026-12-05T09:00:00.000Z",
      "2026-12-19T09:00:00.000Z",
      0.06,
      0.055,
      "assigned control vs assigned treatment",
      0.2,
      null,
      "2026-12-05T08:58:00.000Z",
      null,
      null,
      null
    );

    const insertAssignment = db.prepare(
      `INSERT INTO assignment (id, workspace_id, mission_id, account_id, arm, assigned_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const teamSegment = segmentAccounts(db, workspaceId, "team_stalled", WINDOW_START, WINDOW_END);
    const priorSplit = planSplit(teamSegment, 0.2);
    for (const item of priorSplit) {
      insertAssignment.run(
        uuidFromHex(sha256Hex(`fleqi/assignment/${PRIOR_MISSION_ID}/${item.account.id}`)),
        workspaceId,
        PRIOR_MISSION_ID,
        item.account.id,
        item.arm,
        "2026-11-21T09:00:00.000Z"
      );
    }

    const treatmentAccounts = priorSplit.filter((item) => item.arm === "treatment").map((item) => item.account);
    const priorLead = treatmentAccounts[0];
    const currentSegment = segmentAccounts(db, workspaceId, "solo_stalled", WINDOW_START, WINDOW_END);
    const currentLead = currentSegment[0];

    // Drafts and approvals are inserted before the touches that reference them
    // (foreign keys are ON, so order is part of the schema contract).
    const insertDraft = db.prepare(
      `INSERT INTO draft (id, workspace_id, mission_id, recipient_alias, subject, body, footer,
        claim_ledger, verdict_decision, verdict_rule, verdict_offending, verdict_excerpt,
        verdict_reviewed_at, revision_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const priorBody =
      "Hi Priya,\n\nYour team has more than one seat and has opened the dashboard, but no first project yet. Creating one is a two-minute step and keeps the trial data in place.\n\nOpen the guide: https://kestrel.example/guide/first-project\n\nYou received this because you started a Kestrel trial. Unsubscribe.";
    const priorFooter =
      "Kestrel • fictional example • sent from a sandbox identity to a verified test inbox";

    insertDraft.run(
      PRIOR_DRAFT_ID,
      workspaceId,
      PRIOR_MISSION_ID,
      priorLead?.alias ?? accountAlias(0),
      "A quicker first project",
      priorBody,
      priorFooter,
      JSON.stringify([
        {
          claim: "The workspace is on a trial with more than one seat and no first project.",
          evidence: "Activation query over the sample workspace; q-activation-v1",
          queryId: "q-activation-v1"
        }
      ]),
      "pass",
      null,
      "",
      "Usage cohort, n=800 eligible trials, simulated fixture; query q-activation-v1",
      "2026-11-21T08:42:00.000Z",
      null,
      "2026-11-21T08:35:00.000Z"
    );

    const currentBefore =
      "Hi Priya, your team already opened the dashboard twice. Teams that create their first project in week one are 2x more likely to stay. Here is a two-minute guide to create yours.";
    const currentAfter =
      "Your workspace has one seat and has not created a first project yet. In the sample workspace, teams that created a first project in week one activated more often. Here is a two-minute guide.";

    insertDraft.run(
      CURRENT_DRAFT_ID,
      workspaceId,
      CURRENT_MISSION_ID,
      currentLead?.alias ?? accountAlias(799),
      "A quicker first project",
      currentAfter,
      "Kestrel • fictional example • kestrel.example",
      JSON.stringify([
        {
          claim:
            "In the sample workspace, teams that created a first project in week one activated more often.",
          evidence: "Activation cohort, n=800 eligible trials, simulated sample; query q-activation-v1",
          queryId: "q-activation-v1"
        }
      ]),
      "pass",
      null,
      "",
      "Activation cohort, n=800 eligible trials, simulated sample; query q-activation-v1",
      iso(currentReviewedAt),
      JSON.stringify({
        changedLine: "Teams that create their first project in week one are 2x more likely to stay.",
        before: currentBefore,
        after: currentAfter,
        freshVerdict: {
          decision: "pass",
          rule: null,
          offending: "",
          excerpt: "Activation cohort, n=800 eligible trials, simulated sample; query q-activation-v1",
          reviewedAt: iso(currentReviewedAt)
        }
      }),
      iso(currentDraftAt)
    );

    const insertApproval = db.prepare(
      `INSERT INTO approval (id, workspace_id, mission_id, draft_id, binding_hash, issued_at, expires_at,
        reminder_at, state, approved_at, revoked_at, sent_at, undo_intent_id, second_intent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const priorBinding = computeBindingHash({
      draft_id: PRIOR_DRAFT_ID,
      mission_id: PRIOR_MISSION_ID,
      recipient_alias: priorLead?.alias ?? accountAlias(0),
      subject: "A quicker first project",
      body: priorBody,
      footer: priorFooter,
      claim_refs: ["q-activation-v1"],
      evidence_refs: [],
      policy_ref: "policy/approval@48h"
    });

    insertApproval.run(
      PRIOR_APPROVAL_ID,
      workspaceId,
      PRIOR_MISSION_ID,
      PRIOR_DRAFT_ID,
      priorBinding,
      "2026-11-21T08:45:00.000Z",
      "2026-11-23T08:45:00.000Z",
      "2026-11-22T08:45:00.000Z",
      "sent",
      "2026-11-21T08:50:00.000Z",
      null,
      "2026-11-21T09:05:00.000Z",
      null,
      null
    );

    const currentBinding = computeBindingHash({
      draft_id: CURRENT_DRAFT_ID,
      mission_id: CURRENT_MISSION_ID,
      recipient_alias: currentLead?.alias ?? accountAlias(799),
      subject: "A quicker first project",
      body: currentAfter,
      footer: "Kestrel • fictional example • kestrel.example",
      claim_refs: ["q-activation-v1"],
      evidence_refs: [],
      policy_ref: "policy/approval@48h"
    });

    insertApproval.run(
      CURRENT_APPROVAL_ID,
      workspaceId,
      CURRENT_MISSION_ID,
      CURRENT_DRAFT_ID,
      currentBinding,
      iso(currentIssuedAt),
      iso(currentExpiresAt),
      iso(currentReminderAt),
      "queued",
      null,
      null,
      null,
      null,
      null
    );

    // Each send needs its own approval (INV-06/18): the day-8 follow-up is a
    // second, separately approved message to the same contact, not a reuse.
    insertApproval.run(
      PRIOR_SECOND_APPROVAL_ID,
      workspaceId,
      PRIOR_MISSION_ID,
      PRIOR_DRAFT_ID,
      priorBinding,
      "2026-11-28T08:45:00.000Z",
      "2026-11-30T08:45:00.000Z",
      "2026-11-29T08:45:00.000Z",
      "sent",
      "2026-11-28T08:50:00.000Z",
      null,
      "2026-11-29T09:05:00.000Z",
      null,
      null
    );

    const insertTouch = db.prepare(
      `INSERT INTO touch (id, workspace_id, mission_id, account_id, approval_id, sent_at, provider_message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    treatmentAccounts.forEach((account, index) => {
      const first = Date.parse("2026-11-21T09:05:00.000Z") + index * 20_000;
      insertTouch.run(
        uuidFromHex(sha256Hex(`fleqi/touch/${account.id}/1`)),
        workspaceId,
        PRIOR_MISSION_ID,
        account.id,
        PRIOR_APPROVAL_ID,
        iso(first),
        `sim-${sha256Hex(`touch/${account.id}/1`).slice(0, 16)}`
      );
      // Second touch on day 8: inside the 3-per-30-days cap, and the 1-per-7-days
      // gap is respected (ARCH INV-08 / §10.6). It carries its own approval.
      insertTouch.run(
        uuidFromHex(sha256Hex(`fleqi/touch/${account.id}/2`)),
        workspaceId,
        PRIOR_MISSION_ID,
        account.id,
        PRIOR_SECOND_APPROVAL_ID,
        iso(first + 8 * DAY),
        `sim-${sha256Hex(`touch/${account.id}/2`).slice(0, 16)}`
      );
    });

    const controls = priorSplit.filter((item) => item.arm === "control").map((item) => item.account);
    const holdouts = priorSplit.filter((item) => item.arm === "holdout").map((item) => item.account);
    const activatedInWindow = accounts.filter((a) => a.cohort === "window" && a.activatedAt !== null);
    const outside = accounts.filter((a) => a.cohort === "outside");

    const pickEvenly = <T,>(items: T[], count: number): T[] =>
      Array.from({ length: count }, (_, i) => items[Math.floor((i * items.length) / count)]!).filter(
        (item, index, all) => all.indexOf(item) === index
      );

    const paidByPriorMission = [
      ...controls.slice(0, 4).map((account) => ({ account, from: "2026-11-23T10:00:00.000Z" })),
      ...treatmentAccounts.slice(0, 7).map((account) => ({ account, from: "2026-11-24T10:00:00.000Z" })),
      ...holdouts.slice(0, 3).map((account) => ({ account, from: "2026-11-25T10:00:00.000Z" }))
    ];

    const extraPaid = [
      ...pickEvenly(activatedInWindow, 90).map((account) => ({
        account,
        from: iso(Date.parse(account.signedUpAt) + 9 * DAY)
      })),
      ...pickEvenly(outside, 206).map((account) => ({
        account,
        from: iso(Date.parse(account.signedUpAt) + 21 * DAY)
      }))
    ];

    const ceiling = Date.parse("2026-12-04T12:00:00.000Z");
    const insertInvoice = db.prepare(
      `INSERT INTO invoice (id, workspace_id, account_id, amount_cents, period, issued_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    [...paidByPriorMission, ...extraPaid].forEach((entry, index) => {
      const at = Math.min(Date.parse(entry.from) + (index % 9) * 3600_000, ceiling);
      insertEvent.run(
        eventId(`${entry.account.id}:paid`),
        workspaceId,
        entry.account.id,
        "paid",
        iso(at),
        "{}"
      );
      insertInvoice.run(
        uuidFromHex(sha256Hex(`fleqi/invoice/${entry.account.id}`)),
        workspaceId,
        entry.account.id,
        4900,
        "2026-12",
        iso(at)
      );
    });

    const insertReply = db.prepare(
      `INSERT INTO reply (id, workspace_id, account_id, touch_id, kind, body, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    ["positive", "positive", "neutral", "neutral", "neutral"].forEach((kind, index) => {
      const account = treatmentAccounts[index];
      if (!account) return;
      const at = Date.parse("2026-11-22T11:00:00.000Z") + index * 6 * 3600_000;
      insertReply.run(
        uuidFromHex(sha256Hex(`fleqi/reply/${account.id}`)),
        workspaceId,
        account.id,
        uuidFromHex(sha256Hex(`fleqi/touch/${account.id}/1`)),
        kind,
        kind === "positive" ? "Yes please — how do I create the project?" : "Got it, thanks.",
        iso(at)
      );
    });

    const counts = sourceRowCounts(db, workspaceId);
    const insertSource = db.prepare(
      `INSERT INTO source (id, workspace_id, kind, label, row_count, match_rate, as_of, position, weakest)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertSource.run("src-crm", workspaceId, "crm", "CRM accounts", counts.crm, 0.982, AS_OF, 0, 0);
    insertSource.run("src-usage", workspaceId, "usage", "Product usage events", counts.usage, 0.914, AS_OF, 1, 1);
    insertSource.run("src-billing", workspaceId, "billing", "Billing invoices", counts.billing, 0.997, AS_OF, 2, 0);

    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      now,
      "actor:seed",
      "seed.sample",
      `Seeded ${SEED_VERSION}: ${accounts.length} accounts, ${counts.usage} usage events, ${counts.billing} invoices.`
    );

    const holdout = holdoutAggregate(db, PRIOR_MISSION_ID);
    if (holdout.messages !== 0) throw new Error("seed produced a holdout message");
  }
}
