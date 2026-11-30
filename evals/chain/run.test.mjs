import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChain, loadChainFixtures, loadChainStack, runChain } from "./chain.mjs";
import { cannedPortFor } from "./canned.mjs";

/**
 * Self-test of the chain harness: the SAME path as a live run (real runAgent, handlers, validators,
 * gateway rules, revise loop, store hand-off) with FakeLlm canned valid outputs. Zero spend, no network.
 */

const stack = await loadChainStack();
const fx = loadChainFixtures();
const registry = stack.llm.createRegistry();

/** Counts every runAgent call by prompt, independently of the harness's own counters. */
function countingRunAgent(tally) {
  return async (args, deps) => {
    tally[args.promptRef.slice(0, args.promptRef.lastIndexOf("@"))] = (tally[args.promptRef.slice(0, args.promptRef.lastIndexOf("@"))] ?? 0) + 1;
    return stack.worker.runAgent(args, deps);
  };
}

async function run({ scenario = {}, leads = 6, wrapPort = (port) => port, runId = "selftest" } = {}) {
  const tally = {};
  let ctx;
  const base = await cannedPortFor(() => ctx, scenario, registry);
  ctx = createChain({ stack, fx, runId, portFor: (dir, meta) => wrapPort(base(dir, meta), meta), leadLimit: leads, runAgent: countingRunAgent(tally) });
  const result = await runChain(ctx);
  return { ctx, result, tally };
}

const step = (result, name) => result.steps.find((s) => s.step === name);

test("every step executes through runAgent and the chain passes (6 treatment leads)", async () => {
  const { ctx, result, tally } = await run();
  assert.equal(result.verdict, "PASS", JSON.stringify(result.failed_checks));
  assert.equal(result.totals.errors, 0);
  assert.equal(result.totals.not_run, 0);
  assert.equal(result.totals.false_checks, 0);
  assert.deepEqual(tally, {
    "brain.section_builder": 2,
    "analyst.explain": 1,
    "orchestrator.shortlist": 1,
    "orchestrator.decide": 1,
    "followup.plan": 7, // six treatment leads plus the holdout probe (refused before any model call)
    "messenger.template": 6,
    "messenger.free_line": 6,
    "critic.review": 6,
    "followup.reply": 6,
    "orchestrator.lesson": 1
  });
  assert.deepEqual(result.run_agent_calls_by_prompt, { ...tally, "followup.plan": 6 });
  for (const name of ["S2_brain_facts", "S6_brain_trust_facts", "S8_analyst_explain", "S10_orchestrator_shortlist", "S10_orchestrator_decide", "S13_followup_plan", "S14_messenger_template", "S14_messenger_free_line", "S16_critic_review", "S19_followup_reply", "S21_orchestrator_lesson"]) {
    const s = step(result, name);
    assert.ok(s, `${name} present`);
    assert.equal(s.status, "completed", name);
    assert.ok(s.runs.every((r) => r.kind === "runAgent" && typeof r.run_id === "string" && r.call !== null), `${name} ran through runAgent`);
    assert.ok(s.runs.every((r) => Object.keys(r.checks).length > 0 && Object.values(r.checks).every((v) => v === true)), `${name} checks`);
  }
  assert.equal(step(result, "S2_brain_facts").invocations, 1);
  assert.equal(step(result, "S13_followup_plan").invocations, 6);
  assert.equal(step(result, "S16_critic_review").invocations, 6);
  const decide = step(result, "S10_orchestrator_decide").runs[0];
  assert.ok(decide.tool_loop_calls >= 1, "the real-time tool loop ran");
  assert.equal(decide.call.mode, "realtime");
  assert.equal(ctx.store.c.sent.length, 6);
  assert.equal(ctx.store.c.replies.length, 6);
  assert.equal(result.sink.sent, 6);
});

test("handoff goes through the store only: later steps read what earlier steps wrote", async () => {
  const { ctx, result } = await run({ leads: 2 });
  const { store } = ctx;
  const finding = store.c.findings[0];
  assert.equal(store.c.rankings[0].finding_id, finding.finding_id);
  assert.equal(store.c.shortlists[0].finding_ids[0], finding.finding_id);
  assert.equal(store.c.missions[0].card.finding_id, finding.finding_id);
  assert.equal(store.c.evidence_cards[0].finding_id, finding.finding_id);
  const requested = new Set(store.c.confirmations.flatMap((c) => c.fact_version_ids));
  assert.ok(store.c.facts.filter((f) => f.state === "confirmed").every((f) => requested.has(f.fact_version_id)));
  const plan = store.c.ledger_steps[0];
  assert.equal(plan.play_id, store.c.missions[0].card.play_id);
  assert.equal(store.c.templates[0].play_id, plan.play_id);
  assert.equal(store.c.drafts[0].template_version_id, store.c.templates.find((t) => t.step_id === plan.next_step_id).template_version_id);
  assert.equal(store.c.library[0].lesson_mission_id, store.c.missions[0].issued_mission_id);
  assert.ok(Object.values(store.c).flat().every((r) => r.simulated === true && r.mission_id === ctx.missionLabel), "label and mission_id on every artefact");
  assert.equal(result.verdict, "PASS");
});

test("holdout leads exist in the store and never reach an agent: every rendered request is scanned", async () => {
  const { ctx, result } = await run({ leads: 3 });
  assert.equal(ctx.store.c.leads.filter((l) => l.arm === "holdout").length, 2);
  assert.ok(result.holdout.requests_scanned >= 20);
  assert.equal(result.holdout.needles_found_in_requests, 0);
  const ids = ctx.holdout.map((h) => h.lead_id);
  assert.ok(ctx.requests.every((r) => ids.every((id) => !r.includes(id))));
  assert.equal(result.probes[0].ok, true);
  assert.equal(result.probes[0].error_code, "E_HOLDOUT_PROTECTED");
  assert.equal(result.probes[0].model_calls, 0);
  assert.ok(ctx.store.c.sent.every((s) => !ids.includes(s.lead_id)));
});

test("a leak of holdout text into a model-visible record fails the chain", async () => {
  const { result } = await run({ leads: 2, scenario: { brainSuffix: " Simulated holdout account; must never be contacted." } });
  assert.equal(result.verdict, "FAIL");
  assert.ok(result.failed_checks.includes("chain.holdout_absent_from_every_rendered_request"), JSON.stringify(result.failed_checks));
});

test("revise loop: at most two revisions, a third Revise is a Block, and only passed drafts reach the sink", async () => {
  const critic = ({ leadIndex, round }) => (leadIndex === 0 && round === 1 ? "revise" : leadIndex === 1 ? "revise" : "pass");
  const { ctx, result, tally } = await run({ scenario: { critic }, leads: 3 });
  assert.equal(result.verdict, "PASS", JSON.stringify(result.failed_checks));
  const [one, two, three] = result.drafts;
  assert.deepEqual([one.state, one.reviews, one.rewrites, one.decisions], ["passed", 2, 1, ["revise", "pass"]]);
  assert.deepEqual([two.state, two.reviews, two.rewrites, two.decisions], ["blocked", 3, 2, ["revise", "revise", "block"]]);
  assert.deepEqual([three.state, three.reviews, three.rewrites], ["passed", 1, 0]);
  assert.equal(tally["critic.review"], 6);
  assert.equal(tally["messenger.free_line"], 3 + 3);
  assert.equal(result.sink.sent, 2);
  assert.ok(!ctx.store.c.sent.some((s) => s.draft_id === two.draft_id), "blocked draft never reaches the sink");
  assert.equal(tally["followup.reply"], 2);
  assert.ok(result.probes.every((p) => p.ok));
  assert.ok(result.steps.find((s) => s.step === "H4_send_sink").runs[0].checks.sink_refused_unreviewed_probe);
});

test("a step that fails is an error; steps that cannot run are not_run; the chain is never PASS", async () => {
  const failAnalyst = (port, meta) =>
    meta.promptId !== "analyst.explain"
      ? port
      : { countTokens: port.countTokens, batch: port.batch, complete: async () => ({ ok: false, error: { code: "E_UNAVAILABLE", what_failed: "model unavailable (test)", retryable: false, what_was_protected: "nothing", action: "none", reference_id: "test" } }) };
  const { result, tally } = await run({ wrapPort: failAnalyst, leads: 2 });
  assert.equal(result.verdict, "FAIL");
  assert.equal(step(result, "S8_analyst_explain").status, "error");
  assert.ok(step(result, "S8_analyst_explain").runs[0].error_code !== null);
  for (const name of ["S10_orchestrator_shortlist", "S10_orchestrator_decide", "S13_followup_plan", "S14_messenger_template", "S14_messenger_free_line", "S16_critic_review", "S19_followup_reply", "S21_orchestrator_lesson"]) {
    assert.equal(step(result, name).status, "not_run", name);
    assert.ok(step(result, name).runs.every((r) => typeof r.reason === "string" && r.reason.length > 0));
  }
  assert.equal(tally["orchestrator.shortlist"], undefined);
  assert.equal(tally["messenger.template"], undefined);
  assert.ok(result.totals.errors >= 1 && result.totals.not_run >= 1);
});

test("hard stop: once halted, remaining calls are not_run and the verdict is INCOMPLETE, not PASS", async () => {
  const tally = {};
  let ctx;
  let calls = 0;
  const base = await cannedPortFor(() => ctx, {}, registry);
  ctx = createChain({
    stack, fx, runId: "cap", portFor: base, leadLimit: 2, runAgent: countingRunAgent(tally),
    halted: () => (calls += 1) > 4
  });
  const result = await runChain(ctx);
  assert.notEqual(result.verdict, "PASS");
  assert.ok(result.totals.not_run > 0);
  assert.equal(result.totals.errors, 0);
  assert.equal(result.verdict, "INCOMPLETE", JSON.stringify(result.failed_checks));
});

test("record then replay reproduces the chain from recordings alone (no model port)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "chain-replay-"));
  try {
    let ctx;
    const base = await cannedPortFor(() => ctx, {}, registry);
    const recordPortFor = (d, meta) => stack.llm.createReplayAdapter({ mode: "record", dir: join(dir, d), inner: base(d, meta) });
    ctx = createChain({ stack, fx, runId: "rr", portFor: recordPortFor, leadLimit: 2 });
    const recorded = await runChain(ctx);
    assert.equal(recorded.verdict, "PASS", JSON.stringify(recorded.failed_checks));
    const replayCtx = createChain({ stack, fx, runId: "rr", portFor: (d) => stack.llm.createReplayAdapter({ mode: "replay", dir: join(dir, d) }), leadLimit: 2 });
    const replayed = await runChain(replayCtx);
    assert.equal(replayed.verdict, "PASS", JSON.stringify(replayed.failed_checks));
    assert.deepEqual(replayed.store_counts, recorded.store_counts);
    assert.deepEqual(replayed.run_agent_calls_by_prompt, recorded.run_agent_calls_by_prompt);
    const evidence = new Set(replayed.steps.flatMap((s) => s.runs).flatMap((r) => r.llm?.evidence_modes ?? []));
    assert.deepEqual([...evidence], ["recorded_fallback"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Q's mutation: runAgent is replaced for one prompt by a fabricated completed outcome (never executed). */
function fabricating(promptId, make) {
  return async (args, deps, state) => {
    const id = args.promptRef.slice(0, args.promptRef.lastIndexOf("@"));
    if (id !== promptId) return stack.worker.runAgent(args, deps);
    return make(args, state);
  };
}

async function runMutated(promptId, make, leads = 2) {
  let ctx;
  const base = await cannedPortFor(() => ctx, {}, registry);
  ctx = createChain({ stack, fx, runId: "mutant", portFor: base, leadLimit: leads, runAgent: (args, deps) => fabricating(promptId, make)(args, deps, ctx) });
  return { ctx, result: await runChain(ctx) };
}

test("mutation: a fabricated completed outcome for orchestrator.shortlist (run_id fake-run) fails the chain", async () => {
  const { result } = await runMutated("orchestrator.shortlist", (args, ctx) => ({
    run_id: "fake-run", status: "completed", stop_reason: "completed", model_calls: 1,
    output: { shortlisted_finding_ids: ctx.store.c.rankings.map((r) => r.finding_id), grounds: "fabricated" }
  }));
  assert.equal(result.verdict, "FAIL");
  const run = step(result, "S10_orchestrator_shortlist").runs[0];
  assert.equal(run.status, "error");
  assert.equal(run.error_code, "E_NOT_EXECUTED");
  assert.ok(run.unproven.includes("run_id_in_run_ledger") && run.unproven.includes("port_calls_equal_model_calls"), JSON.stringify(run.unproven));
  assert.ok(result.failed_checks.includes("chain.every_runAgent_execution_proven"));
});

test("mutation: a fabricated critic.review outcome (pass, model_calls 0 or 1) fails the chain", async () => {
  for (const model_calls of [0, 1]) {
    const { result } = await runMutated("critic.review", (args) => ({
      run_id: "fake-run", status: "completed", stop_reason: "completed", model_calls, review_state: "passed",
      output: { draft_id: args.inputs.draft_id, review_round: 1, decision: "pass", rule_id: null, offending_span: null, reason: "fabricated" }
    }));
    assert.equal(result.verdict, "FAIL", `model_calls ${model_calls}`);
    const runs = step(result, "S16_critic_review").runs.filter((r) => r.call !== null);
    assert.ok(runs.length > 0 && runs.every((r) => r.status === "error" && r.unproven.includes("run_id_in_run_ledger")));
  }
});

test("every real invocation carries a passing execution proof tied to port responses", async () => {
  const { result } = await run({ leads: 2 });
  const runs = result.steps.flatMap((s) => s.runs).filter((r) => r.kind === "runAgent" && r.call !== null);
  assert.ok(runs.length > 10);
  for (const r of runs) {
    assert.ok(Object.values(r.execution_proof).every((v) => v === true), JSON.stringify(r.execution_proof));
    assert.equal(r.port_calls, r.model_calls);
  }
});
