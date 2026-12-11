import { beforeEach, describe, expect, it } from "vitest";
import { FakeLlm } from "@fleqi/llm/testing";
import {
  createEmptyWorkspace,
  openDatabase,
  readApprovalEnvelope,
  seedWorkspace,
  WORKSPACE_ID,
  AS_OF
} from "@fleqi/workspace";
import { analyzeWorkspace, buildAnalysisContext, reviewDraft, type Proposal } from "../src/index.js";

const NOW = "2026-12-10T10:00:00.000Z";
const WS = "22222222-2222-4222-8222-222222222222";
const DAY = 24 * 60 * 60 * 1000;

const proposal: Proposal = {
  finding: {
    headline: "Solo trials stall before the first project",
    detail: "Most solo-seat trials never open a first project dashboard, while team trials activate more often."
  },
  facts: [
    {
      statement: "Activation means an account opens its first project dashboard.",
      sourceKind: "usage",
      excerpt: "Dashboard opens are recorded as usage events in the imported data."
    }
  ],
  mission: {
    goal: "Nudge stalled solo trials to open their first project dashboard.",
    segmentRule: "solo_stalled",
    reason: "Solo-seat trials make up the larger stalled segment in this workspace."
  },
  draft: {
    subject: "A quicker first project",
    body: "Hi there, your trial has not created a first project yet. Here is a two-minute guide that walks you through it. Reply if you want help.",
    claim: "The workspace has a trial with no first project yet."
  }
};

function live(options: { soloStalled?: number; teamStalled?: number; soloActive?: number } = {}) {
  const db = openDatabase(":memory:");
  createEmptyWorkspace(db, { workspaceId: WS, name: "Acme", founder: "Ada", now: NOW });
  const insert = db.prepare(
    `INSERT INTO account (id, workspace_id, alias, seats, signed_up_at, activated_at, cohort, source_as_of)
     VALUES (?, ?, ?, ?, ?, ?, 'window', ?)`
  );
  const signedUp = new Date(Date.parse(NOW) - 10 * DAY).toISOString();
  const activated = new Date(Date.parse(NOW) - 8 * DAY).toISOString();
  let index = 0;
  const add = (seats: number, active: boolean) => {
    insert.run(`acc-${index}`, WS, `founder.${index}@acme.test`, seats, signedUp, active ? activated : null, NOW);
    index += 1;
  };
  for (let i = 0; i < (options.soloStalled ?? 10); i += 1) add(1, false);
  for (let i = 0; i < (options.teamStalled ?? 6); i += 1) add(3, false);
  for (let i = 0; i < (options.soloActive ?? 4); i += 1) add(1, true);
  add(3, true);
  return db;
}

describe("live analysis", () => {
  let db: ReturnType<typeof live>;

  beforeEach(() => {
    db = live();
  });

  it("computes its context from rows, not typed numbers", () => {
    const context = buildAnalysisContext(db, WS);
    expect(context.accounts).toBe(21);
    expect(context.stalled).toEqual({ solo: 10, team: 6 });
    expect(context.activation.eligible).toBe(21);
    expect(context.activation.completed).toBe(5);
  });

  it("writes facts, a mission and an unreviewed draft after one validated call", async () => {
    const llm = new FakeLlm([{ json: proposal }]);
    const outcome = await analyzeWorkspace(db, { workspaceId: WS, now: NOW, llm });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]).toMatchObject({
      promptRef: "conversion_analyst.workspace_analysis@1.0.0",
      agent: "conversion_analyst",
      simulated: false
    });

    const facts = db.prepare("SELECT trust, status, source_label FROM fact").all() as Array<{
      trust: string;
      status: string;
      source_label: string;
    }>;
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({ trust: "inferred", status: "proposed" });

    const mission = db
      .prepare("SELECT segment_rule, holdout_share, window_start, window_end, detectable_lift, forecast_lift FROM mission")
      .get() as {
      segment_rule: string;
      holdout_share: number;
      window_start: string;
      window_end: string;
      detectable_lift: number;
      forecast_lift: number;
    };
    expect(mission.segment_rule).toBe("solo_stalled");
    expect(mission.holdout_share).toBe(0.2);
    expect(mission.window_start).toBe(NOW);
    expect(mission.window_end).toBe(new Date(Date.parse(NOW) + 14 * DAY).toISOString());
    expect(mission.detectable_lift).toBeGreaterThan(0);
    expect(mission.forecast_lift).toBe(mission.detectable_lift);

    const draft = db.prepare("SELECT verdict_decision, verdict_excerpt, recipient_alias FROM draft").get() as {
      verdict_decision: string;
      verdict_excerpt: string;
      recipient_alias: string;
    };
    expect(draft.verdict_decision).toBe("revise");
    expect(draft.verdict_excerpt).toMatch(/Critic has not run/);
    expect(draft.recipient_alias).toBe("founder.0@acme.test");

    const approvals = db.prepare("SELECT COUNT(*) AS n FROM approval").get() as { n: number };
    expect(Number(approvals.n)).toBe(0);
    expect(outcome.view.facts).toHaveLength(1);
    expect(outcome.view.mission.status).toBe("proposed");
    expect(outcome.meta.modelId).toBe("fake:mid");
  });

  it("refuses a second run once a mission exists", async () => {
    expect((await analyzeWorkspace(db, { workspaceId: WS, now: NOW, llm: new FakeLlm([{ json: proposal }]) })).ok).toBe(
      true
    );
    const second = await analyzeWorkspace(db, { workspaceId: WS, now: NOW, llm: new FakeLlm([{ json: proposal }]) });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe("E_STATE");
  });

  it("never analyzes the labelled sample", async () => {
    const sample = openDatabase(":memory:");
    seedWorkspace(sample, { now: AS_OF });
    const outcome = await analyzeWorkspace(sample, { workspaceId: WORKSPACE_ID, now: NOW, llm: new FakeLlm([]) });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_STATE");
    expect((sample.prepare("SELECT COUNT(*) AS n FROM mission").get() as { n: number }).n).toBe(2);
  });

  it("writes nothing when the model output is invalid", async () => {
    const outcome = await analyzeWorkspace(db, { workspaceId: WS, now: NOW, llm: new FakeLlm([{ json: { nope: true } }]) });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_VALIDATION");
    expect((db.prepare("SELECT COUNT(*) AS n FROM fact").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM mission").get() as { n: number }).n).toBe(0);
  });

  it("writes nothing when the model returns no JSON", async () => {
    const outcome = await analyzeWorkspace(db, { workspaceId: WS, now: NOW, llm: new FakeLlm([{ text: "not json" }]) });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_CONFLICT");
    expect((db.prepare("SELECT COUNT(*) AS n FROM fact").get() as { n: number }).n).toBe(0);
  });

  it("refuses a segment too small to split", async () => {
    const small = live({ soloStalled: 2 });
    const outcome = await analyzeWorkspace(small, {
      workspaceId: WS,
      now: NOW,
      llm: new FakeLlm([{ json: proposal }])
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_CONFLICT");
    expect((small.prepare("SELECT COUNT(*) AS n FROM fact").get() as { n: number }).n).toBe(0);
  });

  it("refuses an empty workspace", async () => {
    const empty = openDatabase(":memory:");
    createEmptyWorkspace(empty, { workspaceId: WS, name: "Acme", founder: "Ada", now: NOW });
    const outcome = await analyzeWorkspace(empty, { workspaceId: WS, now: NOW, llm: new FakeLlm([]) });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_STATE");
  });
});

const passVerdict = {
  decision: "pass",
  rule: null,
  offending: "",
  excerpt: "The email cites only the stalled-trial evidence and offers an opt-out."
};

async function analyzed() {
  const db = live();
  const outcome = await analyzeWorkspace(db, { workspaceId: WS, now: NOW, llm: new FakeLlm([{ json: proposal }]) });
  if (!outcome.ok) throw new Error(outcome.error.message);
  const draft = db.prepare("SELECT id FROM draft").get() as { id: string };
  return { db, draftId: draft.id };
}

describe("Critic review", () => {
  it("creates a bound approval only when the independent review passes", async () => {
    const { db, draftId } = await analyzed();
    const outcome = await reviewDraft(db, {
      workspaceId: WS,
      draftId,
      now: NOW,
      llm: new FakeLlm([{ json: passVerdict }])
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.verdict.decision).toBe("pass");
    expect(outcome.approvalId).not.toBeNull();

    const approval = db
      .prepare("SELECT state, issued_at, expires_at, reminder_at FROM approval WHERE id = ?")
      .get(outcome.approvalId!) as { state: string; issued_at: string; expires_at: string; reminder_at: string };
    expect(approval.state).toBe("queued");
    expect(approval.issued_at).toBe(NOW);
    expect(approval.expires_at).toBe(new Date(Date.parse(NOW) + 48 * 3600_000).toISOString());
    expect(approval.reminder_at).toBe(new Date(Date.parse(NOW) + 24 * 3600_000).toISOString());

    // The binding hash is the one the approve command re-checks.
    const envelope = readApprovalEnvelope(db, outcome.approvalId!, WS);
    expect(envelope?.bindingValid).toBe(true);

    const again = await reviewDraft(db, {
      workspaceId: WS,
      draftId,
      now: NOW,
      llm: new FakeLlm([{ json: passVerdict }])
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("E_STATE");
  });

  it("creates no approval for a revise verdict", async () => {
    const { db, draftId } = await analyzed();
    const outcome = await reviewDraft(db, {
      workspaceId: WS,
      draftId,
      now: NOW,
      llm: new FakeLlm([
        {
          json: {
            decision: "revise",
            rule: "style.hype",
            offending: "Here is a two-minute guide",
            excerpt: "The guide sentence is fine but the claim needs a source."
          }
        }
      ])
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.approvalId).toBeNull();
    const approvals = db.prepare("SELECT COUNT(*) AS n FROM approval").get() as { n: number };
    expect(Number(approvals.n)).toBe(0);
    const draft = db.prepare("SELECT verdict_decision FROM draft WHERE id = ?").get(draftId) as {
      verdict_decision: string;
    };
    expect(draft.verdict_decision).toBe("revise");
  });

  it("blocks a pass verdict when the opt-out line is missing", async () => {
    const { db, draftId } = await analyzed();
    db.prepare("UPDATE draft SET body = 'Your trial has no first project.', footer = 'Fleqi' WHERE id = ?").run(draftId);
    const outcome = await reviewDraft(db, {
      workspaceId: WS,
      draftId,
      now: NOW,
      llm: new FakeLlm([{ json: passVerdict }])
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.verdict.decision).toBe("block");
    expect(outcome.approvalId).toBeNull();
  });

  it("leaves the draft unreviewed when the verdict is invalid", async () => {
    const { db, draftId } = await analyzed();
    const outcome = await reviewDraft(db, {
      workspaceId: WS,
      draftId,
      now: NOW,
      llm: new FakeLlm([{ json: { decision: "maybe" } }])
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_VALIDATION");
    const approvals = db.prepare("SELECT COUNT(*) AS n FROM approval").get() as { n: number };
    expect(Number(approvals.n)).toBe(0);
  });

  it("refuses a non-pass verdict with no rule or offending text", async () => {
    const { db, draftId } = await analyzed();
    const outcome = await reviewDraft(db, {
      workspaceId: WS,
      draftId,
      now: NOW,
      llm: new FakeLlm([{ json: { decision: "revise", rule: null, offending: "", excerpt: "Needs work." } }])
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.code).toBe("E_VALIDATION");
  });
});
