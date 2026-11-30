#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, createChain, loadChainFixtures, loadChainStack, runChain } from "./chain.mjs";
import { cannedResponder, loadFake } from "./canned.mjs";

/**
 * A6.1b chain eval: S2 -> S21 through the real agent runtime (see chain.mjs).
 *
 *   node evals/chain/run.mjs --run-id run-1 --dry-run    count_tokens projection only; no completion is requested
 *   node evals/chain/run.mjs --run-id run-1              live: projection first, abort above the cap, record every response
 *   node evals/chain/run.mjs --run-id run-1 --resume     live, reusing recordings already on disk (never pays twice)
 *   node evals/chain/run.mjs --run-id run-1 --replay     re-run on recordings only: no network, no key, no spend
 *   node --test evals/chain/                             self-test: the same path with FakeLlm canned outputs
 *
 * Options: --cap USD (hard stop, default 3), --leads N (treatment leads, default 6), --pace MS (between calls, default 4000),
 *          --critic-budget TOKENS (default 16000, the shipped Critic budget).
 * Recordings: evals/chain/recordings/<run-id>/; results: evals/chain/results/<run-id>/. Simulated data only (ND-08).
 */

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

const REPLAY = flag("--replay");
const RESUME = flag("--resume");
const DRY_RUN = flag("--dry-run");
const CAP_USD = Number(option("--cap", "3"));
const RUN_ID = option("--run-id", "run-1");
const LEADS = Number(option("--leads", "6"));
const PACE_MS = Number(option("--pace", "4000"));
const CRITIC_BUDGET = Number(option("--critic-budget", "16000"));
const EVALS = join(ROOT, "evals", "chain");
const RECORDINGS = join(EVALS, "recordings", RUN_ID);
const RESULTS = join(EVALS, "results", RUN_ID);

/** Output tokens assumed per call in the projection (a writer output is a few hundred tokens). */
const PROJECTED_OUTPUT = 600;
/** Worst-case multipliers (documented in the projection): one repair per call; tool-loop turns; a full Critic cycle per draft. */
const REPAIR = 2;
const TOOL_TURNS = 8;
const usd = (n) => `$${Number(n).toFixed(4)}`;
const round6 = (n) => Math.round(n * 1e6) / 1e6;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hasRecording = (dir) => existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json"));

/** Live port for one step directory: a recorded response is reused, a miss goes to the live adapter, which records it. */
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

/* -------------------------------------------------------------------------- */
/* Projection: the whole chain on canned outputs, token-counting every request  */
/* -------------------------------------------------------------------------- */

async function countTokens(real, req, state) {
  if (state.mode === "estimate") return { inputTokens: Math.ceil(JSON.stringify({ s: req.system, m: req.messages, t: req.tools, o: req.outputJsonSchema }).length / 4), modelId: "estimate" };
  let last;
  for (const wait of [700, 10000, 30000, 60000]) {
    await sleep(wait);
    last = await real.countTokens(req);
    if (last.ok) return last.value;
    if (!last.error?.retryable) break;
  }
  state.mode = "estimate";
  state.reason = last?.error?.what_failed ?? "count_tokens failed";
  return countTokens(real, req, state);
}

async function project(stack, fx, real) {
  const { llm } = stack;
  const registry = llm.createRegistry();
  const FakeLlm = await loadFake();
  const rows = [];
  const state = { mode: "count_tokens", reason: null };
  let ctx;
  const portFor = (dir) => {
    const respond = cannedResponder(ctx, {});
    const fake = new FakeLlm(Array.from({ length: 10 }, () => respond));
    return {
      countTokens: (req) => fake.countTokens(req),
      batch: fake.batch,
      async complete(req) {
        const counted = await countTokens(real, req, state);
        const { step, key, promptId } = ctx.current;
        rows.push({ dir, key, step, prompt_id: promptId, alias: req.alias, model_id: counted.modelId, input_tokens: counted.inputTokens, max_tokens: req.maxTokens });
        const result = await fake.complete(req);
        if (result.ok) result.value.modelId = registry.resolve(req.alias).modelId;
        return result;
      }
    };
  };
  ctx = createChain({ stack, fx, runId: "projection", portFor, leadLimit: LEADS, criticBudget: CRITIC_BUDGET });
  const chain = await runChain(ctx);
  const perStep = new Map();
  for (const r of rows) {
    const price = registry.resolve(r.alias).price;
    r.projected_usd = llm.costUsd(price, { inputTokens: r.input_tokens, outputTokens: Math.min(r.max_tokens, PROJECTED_OUTPUT), cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0 }, "realtime");
    r.worst_case_usd = llm.worstCaseCostUsd(price, { inputTokens: r.input_tokens, maxTokens: r.max_tokens, cacheTtl: "5m" }, "realtime");
    r.recorded = RESUME && hasRecording(join(RECORDINGS, r.dir));
    const toolMultiplier = r.step.startsWith("S10_orchestrator") ? 1 + TOOL_TURNS : 1;
    r.worst_case_usd = r.worst_case_usd * REPAIR * toolMultiplier;
    const e = perStep.get(r.step) ?? { step: r.step, calls: 0, input_tokens: 0, projected_usd: 0, worst_case_usd: 0, aliases: new Set(), prompt_ids: new Set() };
    e.calls += 1;
    e.input_tokens += r.input_tokens;
    if (!r.recorded) { e.projected_usd += r.projected_usd; e.worst_case_usd += r.worst_case_usd; }
    e.aliases.add(r.alias);
    e.prompt_ids.add(r.prompt_id);
    perStep.set(r.step, e);
  }
  // Each draft may take the full cycle (3 reviews, 2 rewrites); the canned chain makes one review and no rewrite per draft.
  const free = rows.filter((r) => r.step === "S14_messenger_free_line");
  const crit = rows.filter((r) => r.prompt_id === "critic.review");
  const cycleExtra = (free.reduce((a, r) => a + r.worst_case_usd, 0) + crit.reduce((a, r) => a + r.worst_case_usd, 0)) * 2;
  const steps = [...perStep.values()].map((e) => ({ ...e, aliases: [...e.aliases], prompt_ids: [...e.prompt_ids], projected_usd: round6(e.projected_usd), worst_case_usd: round6(e.worst_case_usd) }));
  const projected = steps.reduce((a, s) => a + s.projected_usd, 0);
  const worst = steps.reduce((a, s) => a + s.worst_case_usd, 0) + cycleExtra;
  return {
    run_id: RUN_ID,
    basis: state.mode === "count_tokens" ? "count_tokens (real token counts of every request the canned chain renders; no completion requested)" : `ESTIMATE (characters / 4): ${state.reason}`,
    leads: LEADS,
    canned_chain_verdict: chain.verdict,
    calls: rows.length,
    run_agent_calls_by_prompt: chain.run_agent_calls_by_prompt,
    steps,
    rows,
    projected_usd: round6(projected),
    worst_case_usd: round6(worst),
    assumptions: `${PROJECTED_OUTPUT} output tokens per call, no cache hits; worst case: ${REPAIR}x per call (one repair), x${1 + TOOL_TURNS} for orchestrator prompts (tool turns), full 3-review/2-rewrite Critic cycle for every draft`,
    resume_recorded_steps: RESUME ? [...new Set(rows.filter((r) => r.recorded).map((r) => r.dir))] : []
  };
}

function printProjection(p) {
  console.log(`chain ${p.run_id}: ${p.leads} treatment leads, ${p.calls} model calls on the happy path; basis: ${p.basis}`);
  console.log(`runAgent calls by prompt: ${JSON.stringify(p.run_agent_calls_by_prompt)}`);
  for (const s of p.steps) {
    console.log(`  ${s.step.padEnd(28)} calls=${String(s.calls).padStart(3)} aliases=${s.aliases.join("/").padEnd(18)} input=${String(s.input_tokens).padStart(7)} tok projected=${usd(s.projected_usd)} worst-case=${usd(s.worst_case_usd)}`);
  }
  console.log(`  projected total ${usd(p.projected_usd)}; worst case ${usd(p.worst_case_usd)}; cap ${usd(CAP_USD)}`);
  console.log(`  assumptions: ${p.assumptions}`);
}

/* -------------------------------------------------------------------------- */
/* Report                                                                      */
/* -------------------------------------------------------------------------- */

function markdown(doc) {
  const L = [];
  const s = doc.summary;
  L.push(`# A6 chain eval ${s.run_id}: ${s.mode} (${s.verdict})`);
  L.push("");
  L.push("All inputs are simulated Kestrel data (fictional company, ND-08). Founder confirmation, approval, ranking, replies and the send sink are harness steps and are labelled simulated. Not a product result.");
  L.push("");
  L.push(`- Mission label: ${s.mission_id}`);
  L.push(`- Steps ${s.totals.steps}; runAgent invocations ${s.totals.run_agent_invocations}; errors ${s.totals.errors}; not_run ${s.totals.not_run}; false checks ${s.totals.false_checks}`);
  L.push(`- runAgent calls by prompt: ${JSON.stringify(s.run_agent_calls_by_prompt)}`);
  L.push(`- Served models: ${(s.served_model_ids ?? []).join(", ") || "none"}; model calls ${s.model_calls}; cost sum ${usd(s.cost_usd_estimate_sum)}`);
  if (s.spend) L.push(`- Spend: ledger delta ${usd(s.spend.ledger_delta_usd ?? NaN)}; projection ${usd(s.spend.projected_usd)} (cap ${usd(CAP_USD)})`);
  L.push(`- Holdout: ${s.holdout.in_store} in store, ${s.holdout.needles_found_in_requests} needles found in ${s.holdout.requests_scanned} rendered requests`);
  L.push("");
  L.push("| Step | Kind | Status | Invocations | Errors | Not run | False checks |");
  L.push("|---|---|---|---|---|---|---|");
  for (const st of doc.steps) L.push(`| ${st.step} | ${st.kind} | ${st.status} | ${st.invocations} | ${st.errors} | ${st.not_run} | ${st.false_checks.join(", ") || "none"} |`);
  L.push("");
  L.push("## Invocations");
  L.push("");
  L.push("| Step | Lead | Call | Status | Stop | Error code | Checks |");
  L.push("|---|---|---|---|---|---|---|");
  for (const st of doc.steps) {
    for (const r of st.runs) {
      const checks = Object.entries(r.checks ?? {}).map(([k, v]) => `${v ? "ok" : "FAIL"}:${k}`).join(" ");
      L.push(`| ${st.step} | ${[r.lead, r.suffix].filter(Boolean).join(" ") || "-"} | ${r.call ? `${r.call.prompt_ref} (${r.call.mode})` : r.executes_via ?? "-"} | ${r.status}${r.reason ? ` (${r.reason})` : ""} | ${r.stop_reason ?? "-"} | ${r.error_code ?? "-"} | ${checks || "-"} |`);
    }
  }
  L.push("");
  L.push("## Critic loops");
  L.push("");
  for (const d of doc.drafts) L.push(`- ${d.lead}: ${d.state}; reviews ${d.reviews}, rewrites ${d.rewrites}; decisions ${d.decisions.join(" > ")}`);
  L.push("");
  L.push(`Send sink (no-op): ${doc.sink.sent} sent, ${doc.sink.refused} refused. Probes: ${doc.probes.map((p) => `${p.probe}=${p.ok}`).join(", ") || "none"}.`);
  if (doc.failed_checks.length > 0) {
    L.push("");
    L.push("## Failed checks");
    for (const f of doc.failed_checks) L.push(`- ${f}`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}

/* -------------------------------------------------------------------------- */

async function main() {
  const stack = await loadChainStack();
  const fx = loadChainFixtures();
  const llm = stack.llm;
  mkdirSync(RESULTS, { recursive: true });

  if (REPLAY) {
    const portFor = (dir) => llm.createReplayAdapter({ mode: "replay", dir: join(RECORDINGS, dir) });
    const ctx = createChain({ stack, fx, runId: RUN_ID, portFor, leadLimit: LEADS, criticBudget: CRITIC_BUDGET });
    return report(await runChain(ctx), ctx, { mode: "replay (no network)", spend: null });
  }

  const guard = new llm.SpendGuard({});
  const real = llm.createAnthropicAdapter({ spendGuard: guard });
  const projection = await project(stack, fx, real);
  printProjection(projection);
  writeFileSync(join(RESULTS, "projection.json"), `${JSON.stringify(projection, null, 2)}\n`, "utf8");
  if (DRY_RUN) {
    if (RESUME) console.log(`  resume: recorded step directories ${projection.resume_recorded_steps.join(", ") || "none"}`);
    console.log("dry run: no completion was requested.");
    return projection.projected_usd > CAP_USD ? process.exit(2) : undefined;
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
  console.log(`  spend ledger before: ${usd(before.value)}`);
  const capState = { stopped: false };
  const portFor = (dir) => resumable(llm, join(RECORDINGS, dir), capped(real, guard, before.value, CAP_USD, capState));
  const ctx = createChain({ stack, fx, runId: RUN_ID, portFor, leadLimit: LEADS, criticBudget: CRITIC_BUDGET, live: true, paceMs: PACE_MS, halted: () => capState.stopped });
  const result = await runChain(ctx);
  const after = await guard.cumulativeUsd();
  const ledgerAfter = after.ok ? after.value : null;
  if (capState.stopped) console.error("HARD STOP: eval cap reached; remaining calls were not run.");
  return report(result, ctx, {
    mode: RESUME ? "live (resume)" : "live",
    spend: { cap_usd: CAP_USD, projected_usd: projection.projected_usd, worst_case_usd: projection.worst_case_usd, ledger_before_usd: before.value, ledger_after_usd: ledgerAfter, ledger_delta_usd: ledgerAfter === null ? null : round6(ledgerAfter - before.value) }
  });
}

function report(result, ctx, extra) {
  const calls = ctx.invocations.flatMap((i) => (i.llm ? [i.llm] : []));
  const summary = {
    run_id: result.run_id,
    mission_id: result.mission_id,
    simulated: true,
    mode: extra.mode,
    generated_at: new Date().toISOString(),
    verdict: result.verdict,
    totals: result.totals,
    run_agent_calls_by_prompt: result.run_agent_calls_by_prompt,
    served_model_ids: [...new Set(calls.flatMap((c) => c.model_ids))],
    model_calls: ctx.invocations.reduce((a, i) => a + (i.model_calls ?? 0), 0),
    cost_usd_estimate_sum: round6(calls.reduce((a, c) => a + c.cost_usd_estimate, 0)),
    spend: extra.spend,
    holdout: result.holdout
  };
  const doc = { summary, ...result };
  const suffix = REPLAY ? ".replay" : "";
  writeFileSync(join(RESULTS, `result${suffix}.json`), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  writeFileSync(join(RESULTS, `store${suffix}.json`), `${JSON.stringify({ simulated: true, mission_id: result.mission_id, collections: ctx.store.c }, null, 2)}\n`, "utf8");
  writeFileSync(join(RESULTS, `summary${suffix}.md`), markdown(doc), "utf8");
  for (const st of result.steps) {
    console.log(`${st.step.padEnd(28)} ${st.status.padEnd(9)} invocations=${st.invocations} errors=${st.errors} not_run=${st.not_run}${st.false_checks.length ? `  FALSE: ${st.false_checks.join(", ")}` : ""}`);
  }
  console.log(`chain ${result.verdict}: errors ${result.totals.errors}, not_run ${result.totals.not_run}, false checks ${result.totals.false_checks}`);
  if (result.failed_checks.length > 0) console.log(`failed checks: ${result.failed_checks.join(", ")}`);
  process.exit(result.verdict === "PASS" ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
