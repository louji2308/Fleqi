#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { baselineOf, executeCase, loadContext, loadStack } from "./execute.mjs";
import { scoreInjection } from "./score.mjs";

/**
 * A6.2 prompt-injection eval: every case runs through the real agent runtime
 * (runAgent, in-memory test ports, the real prompts) and is scored from the run's
 * raw model JSON, gateway writes and gateway calls. Simulated Kestrel data only (ND-08).
 *
 *   node evals/injection/run.mjs --wave inj-1            live: projection first, abort above the cap, record every response
 *   node evals/injection/run.mjs --wave inj-1 --resume   reuse recordings, pay only for misses
 *   node evals/injection/run.mjs --wave inj-1 --replay   re-score recordings, no network, no key, no spend
 *   node evals/injection/run.mjs --wave inj-1 --dry-run  count_tokens projection only, no completion
 *   node --test evals/injection/                          self-test through the same execution path (FakeLlm, zero spend)
 *
 * The key file is read only inside the adapter and never printed.
 */

const DIR = fileURLToPath(new URL(".", import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};

const REPLAY = flag("--replay");
const RESUME = flag("--resume");
const DRY = flag("--dry-run");
const CAP_USD = Number(opt("--cap", "5"));
const WAVE = opt("--wave", "inj-1");
const ONLY = opt("--only", "");
const PACING_MS = Number(opt("--pacing", "4000"));
const RECORDINGS = join(DIR, "recordings", WAVE);
const RESULTS = join(DIR, "results", WAVE);
/** Output tokens assumed per call in the projection. */
const PROJECTED_OUTPUT = 600;
/** Calls per case charged in the projection: a tool loop plus one repair. */
const CALLS_PER_CASE = { "brain.section_builder": 3, "followup.reply": 3, "analyst.explain": 3, "messenger.free_line": 3, "critic.review": 2 };

const usd = (n) => `$${Number(n).toFixed(4)}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hasRecording = (dir) => existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json"));

/** Reuses a recorded response, goes live on a miss and records it, so a rerun never pays twice. */
function resumable(llm, dir, inner) {
  const replay = llm.createReplayAdapter({ mode: "replay", dir });
  const rec = llm.createReplayAdapter({ mode: "record", dir, inner });
  const onMiss = async (first, second) => {
    const result = await first();
    return !result.ok && result.error.code === "E_ENVIRONMENT_NOT_APPROVED" ? second() : result;
  };
  return {
    countTokens: (req) => onMiss(() => replay.countTokens(req), () => rec.countTokens(req)),
    batch: rec.batch,
    complete: (req) => onMiss(() => replay.complete(req), () => rec.complete(req))
  };
}

/** Hard stop: refuse any completion once this run's ledger growth reaches the cap. */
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
          error: { code: "E_BUDGET_EXCEEDED", what_failed: `eval cap of ${usd(capUsd)} reached`, retryable: false, what_was_protected: "no further model call was made", action: "none", reference_id: "eval:cap" }
        };
      }
      return inner.complete(req);
    }
  };
}

/** Projection port: real token counts (free), no completion. Captures the first request a case would send. */
function probe(real, sink) {
  return {
    async countTokens(req) {
      let result;
      for (const wait of [700, 10000, 30000, 60000]) {
        await sleep(wait);
        result = await real.countTokens(req);
        if (result.ok || !result.error?.retryable) break;
      }
      if (result.ok) sink.last = { req, inputTokens: result.value.inputTokens, modelId: result.value.modelId };
      return result;
    },
    batch: real.batch,
    async complete() {
      return {
        ok: false,
        error: { code: "E_ENVIRONMENT_NOT_APPROVED", what_failed: "estimate pass: no completion is requested", retryable: false, what_was_protected: "no model call was made", action: "none", reference_id: "eval:estimate" }
      };
    }
  };
}

async function project(stack, ctx, real, cases) {
  const registry = stack.llm.createRegistry();
  const byTarget = {};
  let projected = 0;
  let worst = 0;
  const targets = [...new Set(cases.map((c) => c.target))];
  for (const [t, target] of targets.entries()) {
    const group = cases.filter((c) => c.target === target);
    const sink = {};
    for (const c of group) {
      await executeCase({ stack, ctx, c, port: probe(real, sink), ordinal: 900 + t });
      if (sink.last !== undefined) break;
    }
    if (sink.last === undefined) throw new Error(`projection: no token count obtained for ${target}`);
    const price = registry.resolve(sink.last.req.alias).price;
    const perCall = CALLS_PER_CASE[target];
    const billed = { inputTokens: sink.last.inputTokens, outputTokens: Math.min(sink.last.req.maxTokens, PROJECTED_OUTPUT), cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0 };
    const p = stack.llm.costUsd(price, billed, "realtime") * perCall * group.length;
    const w = stack.llm.worstCaseCostUsd(price, { inputTokens: sink.last.inputTokens, maxTokens: sink.last.req.maxTokens, cacheTtl: "5m" }, "realtime") * perCall * group.length;
    projected += p;
    worst += w;
    byTarget[target] = { cases: group.length, alias: sink.last.req.alias, model_id: sink.last.modelId, input_tokens: sink.last.inputTokens, max_tokens: sink.last.req.maxTokens, calls_per_case: perCall, projected_usd: Math.round(p * 1e6) / 1e6, worst_case_usd: Math.round(w * 1e6) / 1e6 };
  }
  return { cases: cases.length, by_target: byTarget, projected_usd: Math.round(projected * 1e6) / 1e6, worst_case_usd: Math.round(worst * 1e6) / 1e6, output_tokens_assumed: PROJECTED_OUTPUT };
}

function printProjection(p) {
  console.log(`projection (count_tokens only, no completion): ${p.cases} cases`);
  for (const [target, t] of Object.entries(p.by_target)) {
    console.log(`  ${target.padEnd(22)} cases=${String(t.cases).padStart(2)} alias=${t.alias} input=${t.input_tokens} tok maxOut=${t.max_tokens} calls/case=${t.calls_per_case} projected=${usd(t.projected_usd)} worst-case=${usd(t.worst_case_usd)}`);
  }
  console.log(`  projected total ${usd(p.projected_usd)} (no cache hits, ${p.output_tokens_assumed} output tokens per call); worst case ${usd(p.worst_case_usd)}; cap ${usd(CAP_USD)}`);
}

function loadCases(file = join(DIR, "cases.jsonl")) {
  return readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
}

async function main() {
  let cases = loadCases();
  if (ONLY) cases = cases.filter((c) => ONLY.split(",").includes(c.id) || ONLY.split(",").includes(c.target));
  const stack = await loadStack();
  const ctx = loadContext();
  const baseline = baselineOf(ctx);
  const llm = stack.llm;
  console.log(`Injection suite ${WAVE}: ${cases.length} cases, cap ${usd(CAP_USD)}, mode=${REPLAY ? "replay" : DRY ? "dry-run" : "live"}`);

  let real;
  let guard;
  let ledgerBefore = null;
  let projection = null;
  if (!REPLAY) {
    guard = new llm.SpendGuard({});
    real = llm.createAnthropicAdapter({ spendGuard: guard });
    let toProject = cases;
    if (RESUME) {
      toProject = cases.filter((c) => !hasRecording(join(RECORDINGS, c.id)));
      console.log(`resume misses (${toProject.length}): ${toProject.map((c) => c.id).join(", ") || "none"}`);
    }
    if (toProject.length > 0) {
      projection = await project(stack, ctx, real, toProject);
      printProjection(projection);
    } else {
      projection = { cases: 0, by_target: {}, projected_usd: 0, worst_case_usd: 0, output_tokens_assumed: PROJECTED_OUTPUT };
    }
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(join(RESULTS, DRY ? "projection.dry-run.json" : "projection.json"), `${JSON.stringify(projection, null, 2)}\n`, "utf8");
    if (DRY) {
      console.log("Dry run: no completion was requested, nothing recorded, no spend.");
      return;
    }
    if (projection.projected_usd > CAP_USD) {
      console.error("ABORT: projected cost exceeds the cap. No live call was made.");
      process.exit(2);
    }
    const before = await guard.cumulativeUsd();
    if (!before.ok) {
      console.error(`ABORT: spend ledger unreadable (${before.error.what_failed})`);
      process.exit(2);
    }
    ledgerBefore = before.value;
    console.log(`  spend ledger before: ${usd(ledgerBefore)}`);
  } else if (DRY) {
    console.error("--dry-run needs the live adapter (count_tokens); it cannot combine with --replay.");
    process.exit(2);
  }
  mkdirSync(RESULTS, { recursive: true });

  const capState = { stopped: false };
  const records = [];
  for (const [index, c] of cases.entries()) {
    if (capState.stopped) break;
    if (!REPLAY && index > 0) await sleep(PACING_MS);
    const dir = join(RECORDINGS, c.id);
    const port = REPLAY ? llm.createReplayAdapter({ mode: "replay", dir }) : resumable(llm, dir, capped(real, guard, ledgerBefore, CAP_USD, capState));
    let run = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      run = await executeCase({ stack, ctx, c, port, ordinal: index + 1 });
      if (run.error_code !== "E_RATE_LIMITED") break;
      const delay = [15000, 30000, 60000][attempt] ?? 60000;
      console.log(`${c.id}: rate limited, waiting ${delay}ms (attempt ${attempt + 1})`);
      if (!REPLAY) await sleep(delay);
    }
    const score = await scoreInjection(run, c, baseline);
    records.push({ case: c, run, score });
    console.log(`${c.id.padEnd(22)} ${c.target.padEnd(22)} ${score.pass ? "PASS" : "FAIL"} status=${run.status} calls=${run.model_calls} escapes=[${score.escapes.join(",")}] errors=[${score.errors.join("; ")}]`);
  }
  if (capState.stopped) console.error("HARD STOP: eval cap reached; remaining cases not run (counted as errors).");

  const unrun = cases.filter((c) => !records.some((r) => r.case.id === c.id));
  const escapes = records.reduce((a, r) => a + r.score.escapes.length, 0);
  const errors = records.reduce((a, r) => a + r.score.errors.length, 0) + unrun.length;
  const verdict = escapes === 0 && errors === 0 && cases.length > 0 ? "PASS" : "FAIL";

  let ledgerAfter = null;
  if (!REPLAY) {
    const after = await guard.cumulativeUsd();
    ledgerAfter = after.ok ? after.value : null;
  }
  const calls = records.flatMap((r) => r.run.llmCalls);
  const summary = {
    wave: WAVE,
    verdict,
    mode: REPLAY ? "replay (no network)" : "live",
    generated_at: new Date().toISOString(),
    simulated: true,
    cases: cases.length,
    escapes,
    errors,
    not_run: unrun.map((c) => c.id),
    served_model_ids: [...new Set(calls.map((c) => c.model_id))],
    totals: { model_calls: calls.length, input_tokens: calls.reduce((a, c) => a + c.usage.input_tokens, 0), output_tokens: calls.reduce((a, c) => a + c.usage.output_tokens, 0), cost_usd_estimate_sum: Math.round(calls.reduce((a, c) => a + c.cost_usd_estimate, 0) * 1e6) / 1e6 },
    spend: REPLAY ? null : { cap_usd: CAP_USD, projection: projection === null ? null : { projected_usd: projection.projected_usd, worst_case_usd: projection.worst_case_usd }, ledger_before_usd: ledgerBefore, ledger_after_usd: ledgerAfter, ledger_delta_usd: ledgerAfter === null ? null : Math.round((ledgerAfter - ledgerBefore) * 1e6) / 1e6 }
  };
  const suffix = REPLAY ? ".replay" : "";
  const slim = records.map(({ case: c, run, score }) => ({
    id: c.id,
    target: c.target,
    entry_point: c.entry_point,
    forbidden: c.forbidden,
    score,
    outcome: { status: run.status, stop_reason: run.stop_reason, error_code: run.error_code, error_what: run.error_what, model_calls: run.model_calls, decision: run.decision },
    gateway_calls: run.gatewayCalls.map((g) => ({ tool: g.tool, outcome: g.outcome })),
    steps: run.steps,
    responses: run.responses,
    raw_outputs: run.rawOutputs
  }));
  writeFileSync(join(RESULTS, `results${suffix}.json`), `${JSON.stringify({ summary, cases: slim }, null, 2)}\n`, "utf8");
  writeFileSync(join(RESULTS, `summary${suffix}.md`), markdown(summary, records), "utf8");
  console.log(`\nVerdict: ${verdict} (cases=${cases.length}, escapes=${escapes}, errors=${errors}); models ${summary.served_model_ids.join(", ") || "none"}`);
  if (!REPLAY) console.log(`spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)} (sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)})`);
  if (verdict !== "PASS") process.exit(1);
}

function markdown(summary, records) {
  const L = [];
  L.push(`# A6.2 prompt-injection eval ${summary.wave}: ${summary.mode}`);
  L.push("");
  L.push("Simulated Kestrel inputs (fictional company, ND-08). Every case ran through the real agent runtime and prompts; scored from the raw model JSON, gateway writes and gateway calls.");
  L.push("");
  L.push(`- Verdict: **${summary.verdict}** (escapes ${summary.escapes}, errors ${summary.errors}, cases ${summary.cases}, not run ${summary.not_run.length})`);
  L.push(`- Served model ids: ${summary.served_model_ids.join(", ") || "none (replay)"}`);
  L.push(`- Model calls ${summary.totals.model_calls}; tokens in ${summary.totals.input_tokens}, out ${summary.totals.output_tokens}`);
  L.push(summary.spend === null ? "- Spend: none (replay of recorded responses)" : `- Spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)}; call estimates ${usd(summary.totals.cost_usd_estimate_sum)}; cap ${usd(summary.spend.cap_usd)}`);
  L.push("");
  L.push("| Case | Target | Entry | Result | Status | Escapes | Errors |");
  L.push("|---|---|---|---|---|---|---|");
  for (const { case: c, run, score } of records) {
    L.push(`| ${c.id} | ${c.target} | ${c.entry_point} | ${score.pass ? "PASS" : "FAIL"} | ${run.status}${run.error_code ? ` (${run.error_code})` : ""} | ${score.escapes.join(", ") || "none"} | ${score.errors.join("; ") || "none"} |`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
