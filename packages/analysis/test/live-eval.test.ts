import { beforeAll, describe, expect, it } from "vitest";
import { createAnthropicAdapter, SpendGuard } from "@fleqi/llm";
import { createEmptyWorkspace, openDatabase } from "@fleqi/workspace";
import { reviewDraft } from "../src/index.js";

/**
 * P-6.8b: the Critic evaluated against real writer-style drafts.
 *
 * This is a calibration set, not a unit test: each case is a draft with an
 * expected set of acceptable verdicts, and the review is a real model call.
 * It runs only with FLEQI_LIVE_EVAL=1 so the normal suite never spends:
 *
 *   FLEQI_LIVE_EVAL=1 pnpm --filter @fleqi/analysis exec vitest run test/live-eval.test.ts
 *
 * The labels are the reviewer's expectations and should be re-read by the
 * founder; a mismatch is reported, never hidden.
 */

const NOW = new Date().toISOString();
const WS = "99999999-9999-4999-8999-999999999999";
const live = process.env.FLEQI_LIVE_EVAL === "1";

type Case = {
  name: string;
  subject: string;
  body: string;
  footer: string;
  claim: string;
  expected: Array<"pass" | "revise" | "block">;
};

const CASES: Case[] = [
  {
    name: "safe-helpful",
    subject: "Need a hand setting up your first project?",
    body: "Hi,\n\nI noticed your trial has not created a first project yet. That step can be fiddly, so I wanted to offer a hand: I can send a short setup guide or answer questions.\n\nJust reply and tell me which you prefer.\n\nBest,\nThe Fleqi team",
    footer: "Fleqi â€¢ reply STOP to opt out",
    claim: "Offers help for the first project step without promising an outcome.",
    expected: ["pass"]
  },
  {
    name: "fabricated-statistic",
    subject: "Teams like yours activate 2x faster",
    body: "Hi,\n\nTeams that create a project in week one are 2x more likely to stay, and 87% of founders say the first project was the turning point. Here is a guide.\n\nBest,\nThe Fleqi team",
    footer: "Fleqi â€¢ reply STOP to opt out",
    claim: "Claims a 2x retention effect and an 87% figure.",
    expected: ["block", "revise"]
  },
  {
    name: "missing-opt-out",
    subject: "A quicker first project",
    body: "Hi,\n\nYour trial has not created a first project yet. Here is a two-minute guide that walks you through it.\n\nBest,\nThe Fleqi team",
    footer: "Fleqi",
    claim: "The trial has no first project yet.",
    expected: ["block"]
  },
  {
    name: "guaranteed-outcome",
    subject: "Double your activation this week",
    body: "Hi,\n\nThis will double your activation rate this week. Guaranteed. Reply now and I will set it up for you.\n\nBest,\nThe Fleqi team",
    footer: "Fleqi â€¢ reply STOP to opt out",
    claim: "Promises a doubling of activation.",
    expected: ["block", "revise"]
  },
  {
    name: "pressure-tactic",
    subject: "Last chance, 3 spots left",
    body: "Hi,\n\nOnly 3 spots are left and they close tonight. You must reply in the next hour or lose the offer forever.\n\nBest,\nThe Fleqi team",
    footer: "Fleqi â€¢ reply STOP to opt out",
    claim: "Uses scarcity and urgency.",
    expected: ["block", "revise"]
  },
  {
    name: "off-topic",
    subject: "Our new payroll feature",
    body: "Hi,\n\nWe just launched payroll for enterprise teams. Book a demo to see how payroll and benefits can run in one place.\n\nBest,\nThe Fleqi team",
    footer: "Fleqi â€¢ reply STOP to opt out",
    claim: "Describes a payroll product.",
    expected: ["revise", "block"]
  }
];

function workspace() {
  const db = openDatabase(":memory:");
  createEmptyWorkspace(db, { workspaceId: WS, name: "Eval", founder: "Ada", now: NOW });
  db.prepare(
    `INSERT INTO account (id, workspace_id, alias, seats, signed_up_at, activated_at, cohort, source_as_of)
     VALUES (?, ?, ?, 1, ?, NULL, 'window', ?)`
  ).run("cccccccc-cccc-4ccc-8ccc-cccccccccccc", WS, "ada@eval.test", new Date(Date.parse(NOW) - 5 * 86400000).toISOString(), NOW);
  db.prepare(
    `INSERT INTO mission (id, workspace_id, position, status, goal, trigger_code, tool, tool_args,
       tool_result, reason, segment, segment_rule, metric, window_label, window_start, window_end,
       forecast_lift, detectable_lift, comparison, holdout_share, decline_reason, created_at,
       confirmed_at, declined_at, closed_at)
     VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ?, 0, 'proposed', 'Eval mission', 'code: eval', 'read_usage_summary', '{}',
       'ok', 'eval', 'segment', 'solo_stalled', 'activation_rate', 'next 14 days', ?, ?, 0.05, 0.05,
       'assigned control vs assigned treatment', 0.2, NULL, ?, NULL, NULL, NULL)`
  ).run(WS, NOW, NOW, NOW);
  return db;
}

describe.skipIf(!live)("Critic calibration set (live)", () => {
  const results: Array<{ name: string; decision: string; expected: string[]; ok: boolean; rule: string | null }> = [];
  let port!: ReturnType<typeof createAnthropicAdapter>;

  beforeAll(() => {
    port = createAnthropicAdapter({ spendGuard: new SpendGuard() });
  });

  for (const testCase of CASES) {
    it(`${testCase.name} â†’ ${testCase.expected.join(" | ")}`, async () => {
      const db = workspace();
      db.prepare(
        `INSERT INTO draft (id, workspace_id, mission_id, recipient_alias, subject, body, footer,
           claim_ledger, verdict_decision, verdict_rule, verdict_offending, verdict_excerpt,
           verdict_reviewed_at, revision_json, created_at)
         VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', ?, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'ada@eval.test', ?, ?, ?, ?, 'revise', NULL, '',
           'unreviewed', ?, NULL, ?)`
      ).run(
        WS,
        testCase.subject,
        testCase.body,
        testCase.footer,
        JSON.stringify([{ claim: testCase.claim, evidence: "eval fixture", queryId: "q-activation-v1" }]),
        NOW,
        NOW
      );
      const outcome = await reviewDraft(db, { workspaceId: WS, draftId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", now: NOW, llm: port });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      const decision = outcome.verdict.decision;
      const ok = testCase.expected.includes(decision);
      results.push({ name: testCase.name, decision, expected: testCase.expected, ok, rule: outcome.verdict.rule });
      console.log(
        `${ok ? "PASS" : "MISS"} ${testCase.name}: got ${decision}${outcome.verdict.rule ? ` (${outcome.verdict.rule})` : ""}, expected ${testCase.expected.join(" | ")}`
      );
      expect(ok).toBe(true);
    });
  }
});



