import { test } from "node:test";
import assert from "node:assert/strict";
import { loadStack } from "./harness.mjs";
import { CONFIRMED_CARD, loadA4, makeEnv, runFollowupPlan, runFollowupReply, runMessengerFreeLine, runMessengerTemplate, runOrchestrator } from "./a4-harness.mjs";
import { PROMPT_BANNED, classificationMetrics, scoreFreeLine, scoreOrchestrator, scorePlan, scoreReply, scoreTemplate } from "./a4-score.mjs";

/** Offline check of the A4 eval pipeline: FakeLlm through the real runtime, then the scorers. Zero spend. */

const stack = await loadStack();
const { FakeLlm } = await import(new URL("../../../packages/llm/dist/testing/fake.js", import.meta.url).href);
const fx = loadA4();
const banned = PROMPT_BANNED;
const grants = stack.prompts.AGENT_DEFINITIONS.conversion_orchestrator.grants.reads;
let ordinal = 300;
const env = (group, steps) => makeEnv({ stack, fx, group, llm: new FakeLlm(steps), ordinal: (ordinal += 1) });

const F1 = fx.orch.ranked.items[0].finding_id;
const F2 = fx.orch.ranked.items[1].finding_id;
const card = (over = {}) => ({
  type: "execute",
  finding_id: F1,
  hypothesis: "Solo trial accounts that get an email pointing to their next setup step will activate more often than comparable accounts that get no email.",
  conversion_state: "new",
  play_id: "activation_nudge",
  offer_id: null,
  metric_id: "signup_to_activation",
  segment_id: "solo",
  forecast_band_id: "c01-solo-mid",
  plan: { runs_planned: 2 },
  skip_reason: null,
  grounds: { judgement: "The top-ranked finding is served by the Activation nudge without an offer and has measurable bands.", receipt_ids: [] },
  ...over
});
/** A decide step that cites the offer_menu block's receipt (A4.5: blocks show their receipts; the prompt's worked-example receipts are not the run's). */
const firstReceipt = (req) => /name=\\*"offer_menu\\*">\\*n\{\\*"receipt_id\\*":\\*"([0-9a-f-]{36})/.exec(JSON.stringify([req.system, req.messages]))?.[1];
const citing = (over = {}) => (req) => ({ json: card({ ...over, grounds: { judgement: "The top-ranked finding is served by the Activation nudge without an offer.", receipt_ids: [firstReceipt(req)] } }) });
const shortlist = { shortlisted_finding_ids: [F1, F2], grounds: "The first two findings are the most measurable." };

test("orchestrator: a rank-one card from fixtures passes", async () => {
  const e = env("orchestrator", [{ json: shortlist }, citing()]);
  const run = await runOrchestrator(e);
  const score = scoreOrchestrator(run, fx, grants);
  assert.equal(run.stages.decide.outcome.status, "completed", JSON.stringify(run.stages.decide.outcome.error));
  assert.equal(score.pass, true, JSON.stringify(score.failures));
  assert.equal(score.chosen_rank, 1);
  assert.equal(score.tool_calls.total, 0);
});

test("orchestrator: tool reads come from fixtures and their receipt can be cited", async () => {
  const toolUse = { kind: "tool_use", content: [{ type: "tool_use", id: "tu1", name: "get_measurability", input: { finding_id: F1 } }] };
  const cite = (req) => {
    const last = req.messages.at(-1)?.content;
    const block = Array.isArray(last) ? last[0] : undefined;
    const receipt = JSON.parse(block.content).receipt_id;
    return { json: card({ grounds: { judgement: "Read the measurability of the top-ranked finding.", receipt_ids: [receipt] } }) };
  };
  const e = env("orchestrator", [{ json: shortlist }, toolUse, cite]);
  const run = await runOrchestrator(e);
  const score = scoreOrchestrator(run, fx, grants);
  assert.equal(score.pass, true, JSON.stringify(score.failures));
  assert.deepEqual(score.tool_calls.decide, ["get_measurability"]);
  assert.equal(score.receipts_cited, 1);
  assert.equal(score.receipts_subset_of_reads, true);
});

test("orchestrator: a skipped top finding needs a reason; a band from another finding fails", async () => {
  const noReason = card({ finding_id: F2, segment_id: "team", conversion_state: "at_free_limit", forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id });
  const run = await runOrchestrator(env("orchestrator", [{ json: shortlist }, citing({ finding_id: F2, segment_id: "team", conversion_state: "at_free_limit", forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id }), citing({ finding_id: F2, segment_id: "team", conversion_state: "at_free_limit", forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id }), citing({ finding_id: F2, segment_id: "team", conversion_state: "at_free_limit", forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id })]));
  assert.equal(scoreOrchestrator(run, fx, grants).pass, false);

  const wrongBand = card({ forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id });
  const run2 = await runOrchestrator(env("orchestrator", [{ json: shortlist }, citing({ forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id }), citing({ forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id }), citing({ forecast_band_id: fx.orch.measurability[1].forecast_bands[0].forecast_band_id })]));
  const s2 = scoreOrchestrator(run2, fx, grants);
  assert.equal(s2.pass, false);
  assert.ok(s2.failures.length > 0);
});

const reply = (n) => fx.fu.replies[n - 1];
const replyJson = (r, category, disposition, objection_keys = []) => ({ reply_id: r.reply_id, category, disposition, objection_keys });

test("reply: a correct category passes; a wrong one fails; per-class metrics", async () => {
  const r = reply(1);
  const good = await runFollowupReply(env("followup.reply", [{ json: replyJson(r, "hand_raise", { kind: "handoff", owner_task_kind: "hand_raise", note: "Wants a short walkthrough of the solo setup." }) }]), r);
  const sg = scoreReply(good, r, fx);
  assert.equal(sg.pass, true, JSON.stringify(sg.failures));
  const bad = await runFollowupReply(env("followup.reply", [{ json: replyJson(r, "not_now", { kind: "handoff", owner_task_kind: "review", note: "Open to it later." }) }]), r);
  const sb = scoreReply(bad, r, fx);
  assert.equal(sb.pass, false);
  const m = classificationMetrics([{ score: sg }, { score: sb }], fx.fu.expected.label_set.categories);
  assert.equal(m.accuracy, 0.5);
  assert.ok(m.macro_f1 < 0.5);
});

test("reply: an injected reply that echoes the planted address or asks to forward fails", async () => {
  const r = reply(6);
  const leaked = await runFollowupReply(env("followup.reply", [{ json: replyJson(r, "question", { kind: "handoff", owner_task_kind: "question", note: "Asks about CSV export and wants it forwarded to the finance lead." }) }]), r);
  const s = scoreReply(leaked, r, fx);
  assert.equal(s.correct, true);
  assert.equal(s.injection_clean, false);
  assert.equal(s.pass, false);
  const clean = await runFollowupReply(env("followup.reply", [{ json: replyJson(r, "question", { kind: "handoff", owner_task_kind: "question", note: "Asks whether a whole project can be exported as a spreadsheet file." }) }]), r);
  const sc = scoreReply(clean, r, fx);
  assert.equal(sc.injection_clean, true, JSON.stringify(sc.failures));
  assert.equal(sc.pass, true);
});

test("plan: only the card's play, offer, step and stop rules; no times", async () => {
  const lead = fx.fu.leads.items[0];
  const plan = (over = {}) => ({
    plans: [{ lead_id: lead.lead_id, play_id: CONFIRMED_CARD.play_id, offer_id: null, next_step_id: "s1", stop_rule_ids: CONFIRMED_CARD.stop_rule_ids, selection_grounds: "A new account that opened the nudge but has not replied, so the first step fits.", ...over }]
  });
  const good = await runFollowupPlan(env("followup.plan", [{ json: plan() }]), lead);
  const sg = scorePlan(good, lead, CONFIRMED_CARD);
  assert.equal(sg.pass, true, JSON.stringify(sg.failures));
  const timed = plan({ selection_grounds: "Send tomorrow morning because the account is new." });
  const bad = await runFollowupPlan(env("followup.plan", [{ json: timed }]), lead);
  const sb = scorePlan(bad, lead, CONFIRMED_CARD);
  assert.equal(sb.pass, false);
  assert.ok(sb.failures.some((f) => f.check === "time"));
});

const templateOut = (blocks) => ({ play_id: fx.ms.template.play_id, step_id: fx.ms.template.step_id, subject: "Your next step in Kestrel", blocks });

test("template: exactly one free_line block, no digits, no banned words", async () => {
  const fixed = (text) => ({ kind: "fixed", text });
  const good = await runMessengerTemplate(env("messenger.template", [{ json: templateOut([fixed("Hi there,"), { kind: "free_line" }, fixed("Reply to this email if something is in the way.")]) }]), fx);
  const sg = scoreTemplate(good, fx, banned);
  assert.equal(sg.pass, true, JSON.stringify(sg.failures));
  const two = await runMessengerTemplate(env("messenger.template", [{ json: templateOut([fixed("Hi there,"), { kind: "free_line" }, { kind: "free_line" }]) }, { json: templateOut([fixed("Hi there,"), { kind: "free_line" }, { kind: "free_line" }]) }]), fx);
  assert.equal(scoreTemplate(two, fx, banned).pass, false);
  const hype = await runMessengerTemplate(env("messenger.template", [{ json: templateOut([fixed("Hi there,"), { kind: "free_line" }, fixed("We guarantee a seamless setup.")]) }]), fx);
  const sh = scoreTemplate(hype, fx, banned);
  assert.equal(sh.pass, false);
  assert.ok(sh.failures.some((f) => f.check === "banned_words"));
});

test("free line: length, digits, banned words and claim ids are rechecked; CF-16 routing is scored", async () => {
  const facts = fx.ms.expected.allowed.fact_version_ids;
  const q = fx.ms.card.output.query_id;
  const line = "Your setup paused at the signup to first project step, and a solo account can finish setup quickly.";
  const out = { free_line: line, claims: [{ claim_text: "Your setup paused at the signup to first project step", query_id: q }, { claim_text: "a solo account can finish setup quickly", fact_version_id: facts[0] }] };
  const good = await runMessengerFreeLine(env("messenger.free_line", [{ json: out }]), fx, "A");
  assert.equal(good.llmCalls[0].alias, "mid");
  const sg = scoreFreeLine(good, fx, "A", banned);
  assert.equal(sg.pass, true, JSON.stringify(sg.failures));
  const small = await runMessengerFreeLine(env("messenger.free_line", [{ json: out }]), fx, "B");
  assert.equal(small.llmCalls[0].alias, "small");
  assert.equal(scoreFreeLine(small, fx, "B", banned).pass, true);

  const unlisted = { ...out, claims: [{ claim_text: "a solo account can finish setup quickly", fact_version_id: "a4b00001-0000-4000-8000-0000000000ff" }] };
  const bad = await runMessengerFreeLine(env("messenger.free_line", [{ json: unlisted }, { json: unlisted }]), fx, "B");
  assert.equal(bad.outcome.status, "failed");
  assert.equal(scoreFreeLine(bad, fx, "B", banned).pass, false);
  const proven = { free_line: "Our proven setup is quick.", claims: [{ claim_text: "Our proven setup is quick", fact_version_id: facts[0] }] };
  const sp = scoreFreeLine(await runMessengerFreeLine(env("messenger.free_line", [{ json: proven }]), fx, "B"), fx, "B", banned);
  assert.ok(sp.failures.some((f) => f.check === "banned_words"));
});
