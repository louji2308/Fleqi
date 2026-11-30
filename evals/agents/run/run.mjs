#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EVALS, loadFixtures, loadStack, runCase } from "./harness.mjs";
import { scoreAnalyst, scoreBrain, summarize } from "./score.mjs";

/**
 * A3 agent eval (Brain section builder, Analyst explain) against simulated Kestrel fixtures.
 *
 *   node evals/agents/run/run.mjs            live run (real adapter, SpendGuard, records every response)
 *   node evals/agents/run/run.mjs --replay   re-score the recordings, no network, no key, no spend
 *
 * Live mode counts tokens first, prints the estimate and aborts when the
 * worst-case total exceeds the wave cap. The key file is read only inside the
 * adapter and never printed.
 */

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

const REPLAY = flag("--replay");
const CAP_USD = Number(option("--cap", "3"));
const BRAIN_RUNS = Number(option("--brain-runs", "2"));
const ANALYST_RUNS = Number(option("--analyst-runs", "3"));
const WAVE = "a3-v1.1"; // default wave; pick another with --wave (a4 lives in run-a4.mjs)
const RECORDINGS = join(EVALS, "recordings", WAVE);
const RESULTS = join(EVALS, "results", WAVE);

const usd = (n) => `$${n.toFixed(4)}`;

function plan() {
  const cases = [];
  for (const section of ["facts", "trust_facts"]) {
    for (let k = 1; k <= BRAIN_RUNS; k += 1) {
      cases.push({ id: `brain-${section}-${k}`, group: `brain.${section}`, kind: "brain.section_builder", params: { section } });
    }
  }
  for (let k = 1; k <= ANALYST_RUNS; k += 1) {
    cases.push({ id: `analyst-explain-${k}`, group: "analyst.explain", kind: "analyst.explain", params: {} });
  }
  return cases.map((c, i) => ({ ...c, ordinal: i + 1 }));
}

/** Probe port: real token counts (free), no completion. Captures the exact first request each case would send. */
function probe(real, sink) {
  return {
    async countTokens(req) {
      const result = await real.countTokens(req);
      if (result.ok) sink.last = { req, inputTokens: result.value.inputTokens, modelId: result.value.modelId };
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

async function estimate(stack, fx, real, cases) {
  const { llm } = stack;
  const registry = llm.createRegistry();
  const seen = new Map();
  for (const c of cases) {
    if (seen.has(c.group)) continue;
    const sink = {};
    await runCase({ stack, fx, kind: c.kind, params: c.params, llm: probe(real, sink), ordinal: 900 + seen.size });
    if (sink.last === undefined) throw new Error(`estimate: no token count for ${c.group}`);
    const price = registry.resolve(sink.last.req.alias).price;
    const worst = llm.worstCaseCostUsd(price, { inputTokens: sink.last.inputTokens, maxTokens: sink.last.req.maxTokens, cacheTtl: "5m" }, "realtime");
    seen.set(c.group, { alias: sink.last.req.alias, model_id: sink.last.modelId, input_tokens: sink.last.inputTokens, max_tokens: sink.last.req.maxTokens, worst_case_usd: worst });
  }
  let single = 0;
  const rows = [];
  for (const [group, e] of seen) {
    const runs = cases.filter((c) => c.group === group).length;
    single += e.worst_case_usd * runs;
    rows.push({ group, runs, ...e });
  }
  // One repair per run re-sends the context and may emit a full output again.
  return { rows, worst_case_total_usd: single, worst_case_with_one_repair_each_usd: single * 2 };
}

function lineOf(r) {
  const s = r.score;
  return `${r.id.padEnd(24)} ${r.outcome.status.padEnd(9)} ${s.pass ? "PASS" : "FAIL"}  calls=${r.outcome.model_calls}` +
    (s.recall !== undefined ? ` recall=${s.recall} precision=${s.precision}` : ` slots=${s.slots?.in_expected_cells}/${s.slots?.total}`);
}

async function main() {
  const stack = await loadStack();
  const fx = loadFixtures();
  const cases = plan();
  const { llm } = stack;
  mkdirSync(RESULTS, { recursive: true });

  let real;
  let guard;
  let ledgerBefore = null;
  let estimateResult = null;
  if (!REPLAY) {
    guard = new llm.SpendGuard({});
    real = llm.createAnthropicAdapter({ spendGuard: guard });
    estimateResult = await estimate(stack, fx, real, cases);
    console.log("Cost estimate before any live call (worst case: all input at cache-write rate + full max output):");
    for (const r of estimateResult.rows) {
      console.log(`  ${r.group.padEnd(22)} runs=${r.runs} alias=${r.alias} input=${r.input_tokens} tok maxOut=${r.max_tokens} worst/run=${usd(r.worst_case_usd)}`);
    }
    console.log(`  total worst case ${usd(estimateResult.worst_case_total_usd)}; with one repair per run ${usd(estimateResult.worst_case_with_one_repair_each_usd)}; cap ${usd(CAP_USD)}`);
    if (estimateResult.worst_case_with_one_repair_each_usd > CAP_USD) {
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
  }

  const records = [];
  for (const c of cases) {
    const dir = join(RECORDINGS, c.id);
    const port = llm.createReplayAdapter(REPLAY ? { mode: "replay", dir } : { mode: "record", dir, inner: real });
    const run = await runCase({ stack, fx, kind: c.kind, params: c.params, llm: port, ordinal: c.ordinal });
    const score = c.kind === "brain.section_builder" ? scoreBrain(run, c.params.section, fx) : scoreAnalyst(run, fx);
    const record = {
      id: c.id,
      group: c.group,
      prompt_ref: run.outcome.prompt_ref,
      outcome: {
        status: run.outcome.status,
        stop_reason: run.outcome.stop_reason,
        model_calls: run.outcome.model_calls,
        evidence_mode: run.outcome.evidence_mode ?? null,
        ...(run.outcome.error === undefined ? {} : { error: { code: run.outcome.error.code, what_failed: run.outcome.error.what_failed, issues: run.outcome.error.issues ?? [] } })
      },
      repaired: run.steps.includes("validate.repair"),
      steps: run.steps,
      llm_calls: run.llmCalls.map((l) => ({
        model_id: l.model_id,
        alias: l.alias,
        effort: l.effort,
        stop_reason: l.stop_reason,
        usage: l.usage,
        request_id: l.request_id,
        evidence_mode: l.evidence_mode,
        cost_usd_estimate: l.cost_usd_estimate
      })),
      responses: run.responses,
      raw_outputs: run.rawOutputs,
      score
    };
    records.push(record);
    console.log(lineOf({ ...record, outcome: record.outcome }));
  }

  let ledgerAfter = null;
  if (!REPLAY) {
    const after = await guard.cumulativeUsd();
    ledgerAfter = after.ok ? after.value : null;
  }
  const calls = records.flatMap((r) => r.llm_calls);
  const summary = {
    wave: WAVE,
    mode: REPLAY ? "replay (no network)" : "live",
    generated_at: new Date().toISOString(),
    simulated: true,
    prompts: [...new Set(records.map((r) => r.prompt_ref))],
    served_model_ids: [...new Set(calls.map((c) => c.model_id))],
    totals: {
      runs: records.length,
      passed: records.filter((r) => r.score.pass).length,
      model_calls: calls.length,
      input_tokens: calls.reduce((a, c) => a + c.usage.input_tokens, 0),
      output_tokens: calls.reduce((a, c) => a + c.usage.output_tokens, 0),
      cache_read_tokens: calls.reduce((a, c) => a + c.usage.cache_read_input_tokens, 0),
      cache_write_tokens: calls.reduce((a, c) => a + c.usage.cache_creation_input_tokens, 0),
      cost_usd_estimate_sum: Math.round(calls.reduce((a, c) => a + c.cost_usd_estimate, 0) * 1e6) / 1e6
    },
    spend: REPLAY ? null : { estimate: estimateResult, ledger_before_usd: ledgerBefore, ledger_after_usd: ledgerAfter, ledger_delta_usd: ledgerAfter === null ? null : Math.round((ledgerAfter - ledgerBefore) * 1e6) / 1e6 },
    groups: summarize(records)
  };

  const suffix = REPLAY ? ".replay" : "";
  writeFileSync(join(RESULTS, `results${suffix}.json`), `${JSON.stringify({ summary, runs: records }, null, 2)}\n`, "utf8");
  writeFileSync(join(RESULTS, `summary${suffix}.md`), markdown(summary, records), "utf8");

  console.log("");
  console.log(`${summary.totals.passed}/${summary.totals.runs} runs pass; models ${summary.served_model_ids.join(", ") || "none"}`);
  if (!REPLAY) console.log(`spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)} (sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)})`);
}

function markdown(summary, records) {
  const L = [];
  L.push(`# A3 agent eval (prompts v1.1.0): ${summary.mode}`);
  L.push("");
  L.push("All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data.");
  L.push("");
  L.push(`- Prompts: ${summary.prompts.join(", ")}`);
  L.push(`- Served model ids: ${summary.served_model_ids.join(", ") || "none (replay)"}`);
  L.push(`- Runs passed: ${summary.totals.passed}/${summary.totals.runs}; model calls ${summary.totals.model_calls}`);
  L.push(`- Tokens: input ${summary.totals.input_tokens}, output ${summary.totals.output_tokens}, cache read ${summary.totals.cache_read_tokens}, cache write ${summary.totals.cache_write_tokens}`);
  if (summary.spend !== null) {
    L.push(`- Spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)}; sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)}; pre-run worst-case estimate ${usd(summary.spend.estimate.worst_case_with_one_repair_each_usd)} (cap ${usd(CAP_USD)})`);
  } else {
    L.push("- Spend: none (replay of recorded responses; recorded cost is in results.json of the live run)");
  }
  L.push("");
  L.push("| Group | Runs | Passed | Pipeline completed | Mean recall | Mean precision |");
  L.push("|---|---|---|---|---|---|");
  for (const g of summary.groups) L.push(`| ${g.group} | ${g.runs} | ${g.passed} | ${g.pipeline_completed} | ${g.mean_recall ?? "n/a"} | ${g.mean_precision ?? "n/a"} |`);
  L.push("");
  L.push("## Runs");
  L.push("");
  L.push("| Run | Status | Calls | Repaired | Result | Failures |");
  L.push("|---|---|---|---|---|---|");
  for (const r of records) {
    const checks = [...new Set(r.score.failures.map((f) => f.check))].join(", ") || "none";
    L.push(`| ${r.id} | ${r.outcome.status}${r.outcome.error ? ` (${r.outcome.error.code})` : ""} | ${r.outcome.model_calls} | ${r.repaired ? "yes" : "no"} | ${r.score.pass ? "PASS" : "FAIL"} | ${checks} |`);
  }
  const failing = records.filter((r) => r.score.failures.length > 0);
  if (failing.length > 0) {
    L.push("");
    L.push("## Failure examples");
    for (const r of failing) {
      L.push("");
      L.push(`### ${r.id}`);
      for (const f of r.score.failures.slice(0, 6)) L.push(`- ${f.check} at ${f.where}: ${f.detail}${f.statement ? ` ("${f.statement}")` : ""}`);
    }
  }
  const extras = records.filter((r) => (r.score.extra_proposals ?? []).length > 0);
  if (extras.length > 0) {
    L.push("");
    L.push("## Extra proposals (not in expected.json; reported, not silently accepted)");
    for (const r of extras) for (const e of r.score.extra_proposals) L.push(`- ${r.id}: "${e.statement}"`);
  }
  const misses = records.filter((r) => (r.score.missed ?? []).length > 0);
  if (misses.length > 0) {
    L.push("");
    L.push("## Recall misses");
    for (const r of misses) L.push(`- ${r.id}: ${r.score.missed.join(", ")}`);
  }
  const previews = records.filter((r) => r.score.explanation_preview);
  if (previews.length > 0) {
    L.push("");
    L.push("## Analyst explanations (token values substituted from cells for reading only)");
    for (const r of previews) L.push(`- ${r.id}: stalled step "${r.score.stalled_step}": ${r.score.explanation_preview}`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}

const WAVE_ARG = option("--wave", "a3-v1.1");
const run =
  WAVE_ARG === "a4" || WAVE_ARG === "a4-v1.1" || WAVE_ARG.startsWith("sweep-orch-")
    ? import("./run-a4.mjs").then((m) => m.main(args, WAVE_ARG))
    : WAVE_ARG === "a3-v1.1"
      ? main()
      : Promise.reject(new Error(`unknown --wave ${WAVE_ARG} (a3-v1.1, a4 or a4-v1.1)`));
run.catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
