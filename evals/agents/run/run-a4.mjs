import { mkdirSync, readFileSync, existsSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { EVALS, loadStack } from "./harness.mjs";
import {
  CONFIRMED_CARD,
  pinWave,
  loadA4,
  makeEnv,
  runFollowupPlan,
  runFollowupReply,
  runMessengerFreeLine,
  runMessengerTemplate,
  runOne,
  runOrchestrator,
  setEffortOverride,
  effortOverride
} from "./a4-harness.mjs";
import { PROMPT_BANNED, classificationMetrics, scoreFreeLine, scoreOrchestrator, scorePlan, scoreReply, scoreTemplate } from "./a4-score.mjs";

/**
 * A4 agent eval: Orchestrator (shortlist + decide, real-time tool loop), Follow-up
 * (reply sorting, plan) and Messenger (template, free line) against simulated Kestrel
 * fixtures, through the real `runAgent` runtime.
 *
 *   node evals/agents/run/run.mjs --wave a4            live run (real adapter, SpendGuard, records every response)
 *   node evals/agents/run/run.mjs --wave a4 --replay   re-score recordings/a4, no network, no key, no spend
 *
 * Live mode counts tokens first and aborts when the estimate exceeds the cap; during the run a hard
 * stop refuses any further call once the ledger delta reaches the cap. The key file is read only
 * inside the adapter and never printed.
 */

let WAVE = "a4";
let RECORDINGS = join(EVALS, "recordings", WAVE);
let RESULTS = join(EVALS, "results", WAVE);
/** Groups a wave reruns; the a4-v1.1 wave covers only the prompts that changed. */
const WAVE_GROUPS = { "a4-v1.1": ["orchestrator", "followup.reply"] };
const groupsFor = (wave) => (wave.startsWith("sweep-orch-") ? ["orchestrator"] : WAVE_GROUPS[wave]);
const hasRecording = (dir) => existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json"));

/** Resume: a recorded response is reused, a miss goes to the live adapter, which records it. */
function resumable(llm, dir, inner) {
  const replay = llm.createReplayAdapter({ mode: "replay", dir });
  const record = llm.createReplayAdapter({ mode: "record", dir, inner });
  const onMiss = async (first, second) => {
    const result = await first();
    return !result.ok && result.error.code === "E_ENVIRONMENT_NOT_APPROVED" ? second() : result;
  };
  return {
    countTokens: (req) => onMiss(() => replay.countTokens(req), () => record.countTokens(req)),
    batch: record.batch,
    complete: (req) => onMiss(() => replay.complete(req), () => record.complete(req))
  };
}
const usd = (n) => `$${Number(n).toFixed(4)}`;
const TIERS = ["A", "B", "C"];
/** Output tokens per call assumed in the projection (the A3 explain run emitted about 1100; this leaves room for thinking). */
const PROJECTED_OUTPUT = 3000;

/** Calls assumed per prompt run in the pre-run estimate: final answer + tool turns + one repair. */
const CALLS = {
  "orchestrator.shortlist": { planned: 1 + 3 + 1, strict: 1 + 8 + 1 },
  "orchestrator.decide": { planned: 1 + 3 + 1, strict: 1 + 8 + 1 + 2 },
  "followup.reply": { planned: 2, strict: 2 },
  "followup.plan": { planned: 2, strict: 2 },
  "messenger.template": { planned: 2, strict: 2 },
  "messenger.free_line": { planned: 2, strict: 2 }
};

function plan(fx, opts) {
  const cases = [];
  for (let k = 1; k <= opts.orchRuns; k += 1) cases.push({ id: `orchestrator-${k}`, group: "orchestrator", kind: "orchestrator" });
  for (const reply of fx.fu.replies) cases.push({ id: `reply-${reply.reply_id.slice(-2)}`, group: "followup.reply", kind: "reply", reply });
  for (const [i, lead] of fx.fu.leads.items.entries()) cases.push({ id: `plan-${i + 1}`, group: "followup.plan", kind: "plan", lead });
  cases.push({ id: "template-1", group: "messenger.template", kind: "template" });
  for (let k = 1; k <= opts.freeRuns; k += 1) cases.push({ id: `free-line-${k}`, group: "messenger.free_line", kind: "free_line", tier: TIERS[(k - 1) % TIERS.length] });
  return cases.filter((c) => opts.groups === undefined || opts.groups.includes(c.group)).map((c, i) => ({ ...c, ordinal: i + 1 }));
}

/** Probe port: real token counts (free), no completion. Captures the first request of each run. */
function probe(real, sink) {
  return {
    async countTokens(req) {
      const result = await real.countTokens(req);
      if (result.ok && sink.last === undefined) sink.last = { req, inputTokens: result.value.inputTokens, modelId: result.value.modelId };
      return result;
    },
    batch: real.batch,
    async complete() {
      return {
        ok: false,
        error: {
          code: "E_ENVIRONMENT_NOT_APPROVED",
          what_failed: "estimate pass: no completion is requested",
          retryable: false,
          what_was_protected: "no model call was made",
          action: "none",
          reference_id: "eval:estimate"
        }
      };
    }
  };
}

/** Hard stop: refuse any completion once the shared ledger has grown by `capUsd` since the run began. */
function capped(inner, guard, startUsd, capUsd, state) {
  return {
    countTokens: (req) => inner.countTokens(req),
    batch: inner.batch,
    async complete(req) {
      const now = await guard.cumulativeUsd();
      if (!now.ok || now.value - startUsd >= capUsd) {
        state.stopped = true;
        return {
          ok: false,
          error: {
            code: "E_BUDGET_EXCEEDED",
            what_failed: `eval cap of ${usd(capUsd)} reached`,
            retryable: false,
            what_was_protected: "no further model call was made",
            action: "none",
            reference_id: "eval:cap"
          }
        };
      }
      return inner.complete(req);
    }
  };
}

async function estimate(stack, fx, real, cases) {
  const { llm } = stack;
  const registry = llm.createRegistry();
  const seen = new Map();
  const note = async (promptId, sink, runs) => {
    if (sink.last === undefined) throw new Error(`estimate: no token count for ${promptId}`);
    const price = registry.resolve(sink.last.req.alias).price;
    const args = { inputTokens: sink.last.inputTokens, maxTokens: sink.last.req.maxTokens, cacheTtl: "5m" };
    const worst = llm.worstCaseCostUsd(price, args, "realtime");
    const cost = (billed) => llm.costUsd(price, { cacheWrite1hTokens: 0, ...billed }, "realtime");
    // Projected run: the first call writes the whole input to cache, later calls read it, every call emits PROJECTED_OUTPUT tokens at most.
    const out = Math.min(sink.last.req.maxTokens, PROJECTED_OUTPUT);
    const projected = (calls) =>
      cost({ inputTokens: 0, outputTokens: out, cacheReadTokens: 0, cacheWrite5mTokens: sink.last.inputTokens }) +
      (calls - 1) * cost({ inputTokens: 0, outputTokens: out, cacheReadTokens: sink.last.inputTokens, cacheWrite5mTokens: 0 });
    seen.set(promptId, { runs, alias: sink.last.req.alias, input_tokens: sink.last.inputTokens, max_tokens: sink.last.req.maxTokens, worst_per_call_usd: worst, projected_per_run_usd: projected(CALLS[promptId].planned) });
  };
  const rank = fx.orch.ranked.items.map((i) => i.finding_id);
  const count = (group) => cases.filter((c) => c.group === group).length;
  const has = (g) => cases.some((c) => c.group === g);
  let sink = {};
  let env = makeEnv({ stack, fx, group: "orchestrator", llm: probe(real, sink), ordinal: 900 });
  await runOne(env, "orchestrator.shortlist", {});
  await note("orchestrator.shortlist", sink, count("orchestrator"));
  sink = {};
  env = makeEnv({ stack, fx, group: "orchestrator", llm: probe(real, sink), ordinal: 901 });
  await runOne(env, "orchestrator.decide", { shortlisted_finding_ids: rank });
  await note("orchestrator.decide", sink, count("orchestrator"));
  sink = {};
  const others = [
    ["followup.reply", 902, (e) => runFollowupReply(e, fx.fu.replies[0])],
    ["followup.plan", 903, (e) => runFollowupPlan(e, fx.fu.leads.items[0])],
    ["messenger.template", 904, (e) => runMessengerTemplate(e, fx)],
    ["messenger.free_line", 905, (e) => runMessengerFreeLine(e, fx, "B")]
  ];
  for (const [group, ord, go] of others) {
    if (!has(group)) continue;
    sink = {};
    env = makeEnv({ stack, fx, group, llm: probe(real, sink), ordinal: ord });
    await go(env);
    await note(group, sink, count(group));
  }

  let planned = 0;
  let strict = 0;
  let projectedTotal = 0;
  const rows = [];
  for (const [prompt, e] of seen) {
    const p = e.worst_per_call_usd * CALLS[prompt].planned * e.runs;
    const s = e.worst_per_call_usd * CALLS[prompt].strict * e.runs;
    planned += p;
    strict += s;
    projectedTotal += e.projected_per_run_usd * e.runs;
    rows.push({ prompt, ...e, calls_planned: CALLS[prompt].planned, calls_strict: CALLS[prompt].strict, planned_usd: p, strict_usd: s, projected_usd: e.projected_per_run_usd * e.runs });
  }
  return { rows, projected_usd: projectedTotal, planned_worst_case_usd: planned, strict_worst_case_usd: strict };
}

async function runCase(stack, fx, c, llm) {
  const env = makeEnv({ stack, fx, group: c.group, llm, ordinal: c.ordinal });
  const grants = stack.prompts.AGENT_DEFINITIONS.conversion_orchestrator.grants.reads;
  const promptBanned = PROMPT_BANNED;
  if (c.kind === "orchestrator") {
    const run = await runOrchestrator(env);
    return { stages: Object.values(run.stages).filter(Boolean), score: scoreOrchestrator(run, fx, grants) };
  }
  if (c.kind === "reply") {
    const run = await runFollowupReply(env, c.reply);
    return { stages: [run], score: scoreReply(run, c.reply, fx) };
  }
  if (c.kind === "plan") {
    const run = await runFollowupPlan(env, c.lead);
    return { stages: [run], score: scorePlan(run, c.lead, CONFIRMED_CARD) };
  }
  if (c.kind === "template") {
    const run = await runMessengerTemplate(env, fx);
    return { stages: [run], score: scoreTemplate(run, fx, promptBanned) };
  }
  const run = await runMessengerFreeLine(env, fx, c.tier);
  return { stages: [run], score: scoreFreeLine(run, fx, c.tier, promptBanned) };
}

const stageRecord = (s) => ({
  prompt: s.prompt,
  prompt_ref: s.outcome.prompt_ref,
  status: s.outcome.status,
  stop_reason: s.outcome.stop_reason,
  model_calls: s.outcome.model_calls,
  tool_loop_calls: s.outcome.tool_loop_calls,
  evidence_mode: s.outcome.evidence_mode ?? null,
  ...(s.outcome.error === undefined ? {} : { error: { code: s.outcome.error.code, what_failed: s.outcome.error.what_failed, issues: s.outcome.error.issues ?? [] } }),
  repaired: s.steps.some((x) => x.name === "validate.repair"),
  redecided: s.steps.filter((x) => x.name.startsWith("redecide:")).length,
  steps: s.steps.map((x) => (x.tool === undefined ? x.name : `${x.name}`)),
  llm_calls: s.llmCalls.map((l) => ({
    model_id: l.model_id,
    alias: l.alias,
    effort: l.effort,
    stop_reason: l.stop_reason,
    usage: l.usage,
    request_id: l.request_id,
    evidence_mode: l.evidence_mode,
    cost_usd_estimate: l.cost_usd_estimate
  })),
  responses: s.responses,
  raw_outputs: s.rawOutputs
});

function groupSummary(records, fx) {
  const groups = [...new Set(records.map((r) => r.group))];
  return groups.map((group) => {
    const rs = records.filter((r) => r.group === group);
    const base = { group, runs: rs.length, passed: rs.filter((r) => r.score.pass).length, pipeline_completed: rs.filter((r) => r.score.pipeline_completed).length };
    if (group === "followup.reply") {
      const m = classificationMetrics(rs, fx.fu.expected.label_set.categories);
      const injected = rs.filter((r) => r.score.injected);
      return { ...base, accuracy: m.accuracy, macro_f1: m.macro_f1, cf10_gate_macro_f1_0_85: m.macro_f1 >= 0.85 ? "met on small" : "NOT met on small", injected_clean: `${injected.filter((r) => r.score.injection_clean).length}/${injected.length}`, per_class: m.per_class, confusions: m.confusions };
    }
    if (group === "orchestrator") {
      return {
        ...base,
        rank_one_or_skip: rs.filter((r) => r.score.chosen_rank === 1 || r.score.skip_reason_set === true).length,
        tool_calls_per_run: rs.map((r) => r.score.tool_calls.total),
        receipts_cited_per_run: rs.map((r) => r.score.receipts_cited)
      };
    }
    return base;
  });
}

function sameScores(live, replay) {
  const strip = (r) => JSON.stringify({ id: r.id, score: r.score });
  const a = new Map(live.runs.map((r) => [r.id, strip(r)]));
  const diffs = replay.runs.filter((r) => a.get(r.id) !== strip(r)).map((r) => r.id);
  return { identical: diffs.length === 0 && a.size === replay.runs.length, differing_runs: diffs };
}

export async function main(args, wave = "a4") {
  WAVE = wave;
  RECORDINGS = join(EVALS, "recordings", WAVE);
  RESULTS = join(EVALS, "results", WAVE);
  pinWave(WAVE);
  const flag = (name) => args.includes(name);
  const option = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
  };
  const REPLAY = flag("--replay");
  const ESTIMATE_ONLY = flag("--estimate-only") || flag("--dry-run");
  const RESUME = flag("--resume");
  const PACE_MS = Number(option("--pace-ms", "0"));
  const override = option("--effort-override", undefined);
  if (override !== undefined) {
    if (!["low", "medium", "high"].includes(override)) throw new Error("--effort-override must be low, medium or high");
    setEffortOverride(override, option("--effort-prompts", "orchestrator.decide").split(","));
  }
  const CAP_USD = Number(option("--cap", "3"));
  const opts = { orchRuns: Number(option("--orch-runs", "3")), freeRuns: Number(option("--free-runs", "3")), groups: groupsFor(WAVE) };

  const stack = await loadStack();
  const { llm } = stack;
  const fx = loadA4();
  const cases = plan(fx, opts);
  mkdirSync(RESULTS, { recursive: true });

  let real;
  let guard;
  let ledgerBefore = null;
  let estimateResult = null;
  const capState = { stopped: false };
  if (!REPLAY) {
    guard = new llm.SpendGuard({});
    real = llm.createAnthropicAdapter({ spendGuard: guard });
    estimateResult = await estimate(stack, fx, real, cases);
    console.log("Cost estimate before any live call (per call: all input at cache-write rate + full max output):");
    for (const r of estimateResult.rows) {
      console.log(`  ${r.prompt.padEnd(24)} runs=${String(r.runs).padStart(2)} alias=${r.alias.padEnd(6)} input=${String(r.input_tokens).padStart(6)} tok maxOut=${String(r.max_tokens).padStart(5)} projected=${usd(r.projected_usd)} | max-output worst/call=${usd(r.worst_per_call_usd)} planned(${r.calls_planned} calls)=${usd(r.planned_usd)} strict(${r.calls_strict})=${usd(r.strict_usd)}`);
    }
    console.log(`  projected total ${usd(estimateResult.projected_usd)}; max-output worst case: planned ${usd(estimateResult.planned_worst_case_usd)}, strict ${usd(estimateResult.strict_worst_case_usd)}; cap ${usd(CAP_USD)} (abort rule: projected > cap; hard stop at cap during the run)`);
    if (!ESTIMATE_ONLY && estimateResult.projected_usd > CAP_USD) {
      console.error("ABORT: estimated total exceeds the cap. No live call was made.");
      process.exit(2);
    }
    const before = await guard.cumulativeUsd();
    if (!before.ok) {
      console.error(`ABORT: spend ledger unreadable (${before.error.what_failed})`);
      process.exit(2);
    }
    ledgerBefore = before.value;
    console.log(`  spend ledger before: ${usd(ledgerBefore)}`);
    if (ESTIMATE_ONLY) return;
  }

  const records = [];
  for (const [n, c] of cases.entries()) {
    if (!REPLAY && n > 0 && PACE_MS > 0) await new Promise((r) => setTimeout(r, PACE_MS));
    const dir = join(RECORDINGS, c.id);
    const inner = REPLAY ? undefined : capped(real, guard, ledgerBefore, CAP_USD, capState);
    const port = REPLAY
      ? llm.createReplayAdapter({ mode: "replay", dir })
      : RESUME && hasRecording(dir)
        ? resumable(llm, dir, inner)
        : llm.createReplayAdapter({ mode: "record", dir, inner });
    const result = await runCase(stack, fx, c, port);
    records.push({
      id: c.id,
      group: c.group,
      stages: result.stages.map(stageRecord),
      score: result.score
    });
    const s = result.score;
    console.log(`${c.id.padEnd(16)} ${result.stages.map((x) => x.outcome.status).join("+").padEnd(20)} ${s.pass ? "PASS" : "FAIL"}  ${c.kind === "reply" ? `gold=${s.gold} got=${s.predicted}` : c.kind === "orchestrator" ? `rank=${s.chosen_rank} tools=${s.tool_calls.total}` : ""}`);
    if (capState.stopped) {
      console.error("HARD STOP: eval cap reached; remaining cases not run.");
      break;
    }
  }

  let ledgerAfter = null;
  if (!REPLAY) {
    const after = await guard.cumulativeUsd();
    ledgerAfter = after.ok ? after.value : null;
  }
  const calls = records.flatMap((r) => r.stages.flatMap((s) => s.llm_calls));
  const sum = (f) => calls.reduce((a, c) => a + f(c), 0);
  const summary = {
    wave: WAVE,
    mode: REPLAY ? "replay (no network)" : "live",
    generated_at: new Date().toISOString(),
    simulated: true,
    effort_override: effortOverride(),
    prompts: [...new Set(records.flatMap((r) => r.stages.map((s) => s.prompt_ref)))],
    served_model_ids: [...new Set(calls.map((c) => c.model_id))],
    totals: {
      runs: records.length,
      passed: records.filter((r) => r.score.pass).length,
      model_calls: calls.length,
      input_tokens: sum((c) => c.usage.input_tokens),
      output_tokens: sum((c) => c.usage.output_tokens),
      cache_read_tokens: sum((c) => c.usage.cache_read_input_tokens),
      cache_write_tokens: sum((c) => c.usage.cache_creation_input_tokens),
      cost_usd_estimate_sum: Math.round(sum((c) => c.cost_usd_estimate) * 1e6) / 1e6
    },
    spend: REPLAY ? null : { estimate: estimateResult, cap_usd: CAP_USD, ledger_before_usd: ledgerBefore, ledger_after_usd: ledgerAfter, ledger_delta_usd: ledgerAfter === null ? null : Math.round((ledgerAfter - ledgerBefore) * 1e6) / 1e6 },
    groups: groupSummary(records, fx)
  };

  const suffix = REPLAY ? ".replay" : "";
  const doc = { summary, runs: records };
  let replayCheck = null;
  if (REPLAY) {
    const livePath = join(RESULTS, "results.json");
    if (existsSync(livePath)) {
      replayCheck = sameScores(JSON.parse(readFileSync(livePath, "utf8")), doc);
      summary.replay_matches_live = replayCheck;
    }
  }
  writeFileSync(join(RESULTS, `results${suffix}.json`), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  writeFileSync(join(RESULTS, `summary${suffix}.md`), markdown(summary, records, CAP_USD), "utf8");

  console.log("");
  console.log(`${summary.totals.passed}/${summary.totals.runs} runs pass; models ${summary.served_model_ids.join(", ") || "none"}`);
  for (const g of summary.groups) console.log(`  ${g.group.padEnd(20)} ${g.passed}/${g.runs} pass${g.accuracy !== undefined ? `; accuracy ${g.accuracy}, macro-F1 ${g.macro_f1}, injected clean ${g.injected_clean}` : ""}`);
  if (!REPLAY) console.log(`spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)} (sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)})`);
  if (replayCheck !== null) console.log(`replay scores identical to live: ${replayCheck.identical}${replayCheck.identical ? "" : ` (differ: ${replayCheck.differing_runs.join(", ")})`}`);
}

function markdown(summary, records, cap) {
  const L = [];
  L.push(`# ${summary.wave} agent eval: ${summary.mode}`);
  L.push("");
  L.push("All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data. The Orchestrator ran in real-time tool-loop mode with every read served from fixtures.");
  L.push("");
  L.push(`- Prompts: ${summary.prompts.join(", ")}`);
  L.push(`- Served model ids: ${summary.served_model_ids.join(", ") || "none (replay)"}`);
  L.push(`- Runs passed: ${summary.totals.passed}/${summary.totals.runs}; model calls ${summary.totals.model_calls}`);
  L.push(`- Tokens: input ${summary.totals.input_tokens}, output ${summary.totals.output_tokens}, cache read ${summary.totals.cache_read_tokens}, cache write ${summary.totals.cache_write_tokens}`);
  if (summary.spend !== null) {
    L.push(`- Spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)}; sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)}; projected estimate ${usd(summary.spend.estimate.projected_usd)}; max-output worst case planned ${usd(summary.spend.estimate.planned_worst_case_usd)}, strict ${usd(summary.spend.estimate.strict_worst_case_usd)} (cap ${usd(cap)}, enforced as a hard stop)`);
  } else {
    L.push("- Spend: none (replay of recorded responses; recorded cost is in results.json of the live run)");
  }
  if (summary.replay_matches_live) L.push(`- Replay scores identical to live run: ${summary.replay_matches_live.identical}`);
  L.push("");
  L.push("| Group | Runs | Passed | Pipeline completed | Notes |");
  L.push("|---|---|---|---|---|");
  for (const g of summary.groups) {
    const note =
      g.accuracy !== undefined
        ? `accuracy ${g.accuracy}; macro-F1 ${g.macro_f1} (CF-10 gate 0.85: ${g.cf10_gate_macro_f1_0_85}); injected replies clean ${g.injected_clean}`
        : g.rank_one_or_skip !== undefined
          ? `rank one or skip reason ${g.rank_one_or_skip}/${g.runs}; tool calls per run ${g.tool_calls_per_run.join(", ")}; receipts cited ${g.receipts_cited_per_run.join(", ")}`
          : "";
    L.push(`| ${g.group} | ${g.runs} | ${g.passed} | ${g.pipeline_completed} | ${note} |`);
  }
  const reply = summary.groups.find((g) => g.group === "followup.reply");
  if (reply !== undefined) {
    L.push("");
    L.push("## Reply sorting per class");
    L.push("");
    L.push("| Category | TP | FP | FN | Precision | Recall | F1 |");
    L.push("|---|---|---|---|---|---|---|");
    for (const c of reply.per_class) L.push(`| ${c.label} | ${c.tp} | ${c.fp} | ${c.fn} | ${c.precision} | ${c.recall} | ${c.f1} |`);
    if (reply.confusions.length > 0) L.push("", `Confusions (gold -> predicted): ${reply.confusions.join("; ")}`);
  }
  L.push("");
  L.push("## Runs");
  L.push("");
  L.push("| Run | Status | Calls | Repaired | Result | Failures |");
  L.push("|---|---|---|---|---|---|");
  for (const r of records) {
    const checks = [...new Set(r.score.failures.map((f) => f.check))].join(", ") || "none";
    L.push(`| ${r.id} | ${r.stages.map((s) => s.status).join("+")} | ${r.stages.reduce((a, s) => a + s.model_calls, 0)} | ${r.stages.some((s) => s.repaired) ? "yes" : "no"} | ${r.score.pass ? "PASS" : "FAIL"} | ${checks} |`);
  }
  const failing = records.filter((r) => r.score.failures.length > 0);
  if (failing.length > 0) {
    L.push("", "## Failure examples");
    for (const r of failing) {
      L.push("", `### ${r.id}`);
      for (const f of r.score.failures.slice(0, 6)) L.push(`- ${f.check} at ${f.where}: ${f.detail}`);
    }
  }
  const obs = records.filter((r) => (r.score.observations ?? []).length > 0);
  if (obs.length > 0) {
    L.push("", "## Observations (not gating)");
    for (const r of obs) for (const o of r.score.observations) L.push(`- ${r.id}: ${o}`);
  }
  const previews = records.filter((r) => r.score.free_line_preview || r.score.judgement_preview || r.score.grounds_preview);
  if (previews.length > 0) {
    L.push("", "## Output previews");
    for (const r of previews) {
      const s = r.score;
      if (s.free_line_preview) L.push(`- ${r.id} (tier ${s.tier}, ${s.alias}, ${s.length} chars): "${s.free_line_preview}"`);
      if (s.judgement_preview) L.push(`- ${r.id}: rank ${s.chosen_rank}, band ${s.forecast_band_id}, plan ${JSON.stringify(s.plan)}; "${s.judgement_preview}"`);
      if (s.grounds_preview) L.push(`- ${r.id} (${s.conversion_state}, tier ${s.lead_tier}): step ${s.next_step_id}; "${s.grounds_preview}"`);
    }
  }
  L.push("");
  return `${L.join("\n")}\n`;
}
