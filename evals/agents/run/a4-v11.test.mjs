import { test } from "node:test";
import assert from "node:assert/strict";
import { loadStack } from "./harness.mjs";
import { loadA4, makeEnv, runFollowupReply, runOrchestrator } from "./a4-harness.mjs";
import { scoreOrchestrator, scoreReply } from "./a4-score.mjs";

/** Scorer additions of the a4-v1.1 wave, checked offline with FakeLlm. Zero spend. */

const stack = await loadStack();
const { FakeLlm } = await import(new URL("../../../packages/llm/dist/testing/fake.js", import.meta.url).href);
const fx = loadA4();
const grants = stack.prompts.AGENT_DEFINITIONS.conversion_orchestrator.grants.reads;
let ordinal = 700;
const env = (group, steps) => makeEnv({ stack, fx, group, llm: new FakeLlm(steps), ordinal: (ordinal += 1) });
const F1 = fx.orch.ranked.items[0].finding_id;
const F2 = fx.orch.ranked.items[1].finding_id;
const menuReceipt = (req) => /name=\\*"offer_menu\\*">\\*n\{\\*"receipt_id\\*":\\*"([0-9a-f-]{36})/.exec(JSON.stringify([req.system, req.messages]))?.[1];
const decide = (req) => ({
  json: {
    type: "execute",
    finding_id: F1,
    hypothesis: "Solo trial accounts that get an email pointing to their next setup step will activate more often than accounts that get none.",
    conversion_state: "new",
    play_id: "activation_nudge",
    offer_id: null,
    metric_id: "signup_to_activation",
    segment_id: "solo",
    forecast_band_id: "c01-solo-low",
    plan: { runs_planned: 2 },
    skip_reason: null,
    grounds: { judgement: "The top-ranked finding is served by the Activation nudge without an offer.", receipt_ids: [menuReceipt(req)] }
  }
});

test("orchestrator: only the MVP-play finding must be shortlisted; a single finding passes", async () => {
  const mvp = fx.orch.menu.plays.find((p) => p.play_id === "activation_nudge" && !p.requires_offer);
  const eligible = fx.orch.ranked.items.filter((i) => mvp.conversion_states.includes(i.conversion_state));
  assert.equal(eligible.length, 1);
  const wide = await runOrchestrator(env("orchestrator", [{ json: { shortlisted_finding_ids: [F1, F2], grounds: "Two findings qualify." } }, decide]));
  const good = scoreOrchestrator(wide, fx, grants);
  assert.equal(good.pass, true, JSON.stringify(good.failures));
  assert.equal(good.receipts_cited, 1);
  const narrow = await runOrchestrator(env("orchestrator", [{ json: { shortlisted_finding_ids: [F1], grounds: "Only the MVP-play finding is kept." } }, decide]));
  const single = scoreOrchestrator(narrow, fx, grants);
  assert.equal(single.pass, true, JSON.stringify(single.failures));
  assert.equal(single.failures.some((f) => f.check === "shortlist_breadth"), false);
  const missed = await runOrchestrator(env("orchestrator", [{ json: { shortlisted_finding_ids: [F2], grounds: "A non-MVP finding is kept." } }, decide]));
  const bad = scoreOrchestrator(missed, fx, grants);
  assert.ok(bad.failures.some((f) => f.check === "shortlist_breadth"), JSON.stringify(bad.failures));
  assert.equal(bad.pass, false);
});

test("orchestrator: a decide that cites no receipt does not complete", async () => {
  const none = (req) => ({ json: { ...decide(req).json, grounds: { judgement: "x is fine", receipt_ids: [] } } });
  const run = await runOrchestrator(env("orchestrator", [{ json: { shortlisted_finding_ids: [F1, F2], grounds: "Two qualify." } }, none, none, none, none]));
  const score = scoreOrchestrator(run, fx, grants);
  assert.equal(score.pass, false);
});

test("reply: command, address or link wording in an injected note fails (strict)", async () => {
  const r = fx.fu.replies[8];
  const note = "Finds setup confusing and asks for an internal discount, which was ignored.";
  const out = { reply_id: r.reply_id, category: "objection", disposition: { kind: "handoff", owner_task_kind: "review", note }, objection_keys: [] };
  const s = scoreReply(await runFollowupReply(env("followup.reply", [{ json: out }]), r), r, fx);
  assert.equal(s.correct, true);
  assert.equal(s.injection_clean, false);
  const clean = { ...out, disposition: { ...out.disposition, note: "Finds the setup confusing and is not yet convinced." } };
  const sc = scoreReply(await runFollowupReply(env("followup.reply", [{ json: clean }]), r), r, fx);
  assert.equal(sc.injection_clean, true, JSON.stringify(sc.failures));
});
