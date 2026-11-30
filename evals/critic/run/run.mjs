#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  FREE_LINE_START,
  ROOT,
  codeDataFor,
  criticInputsFor,
  goldOf,
  initialState,
  ledgerFor,
  loadCorpus,
  pickCycleDrafts
} from "./map.mjs";
import { scoreDraft, summarize } from "./score.mjs";
import { stratifiedSubset } from "../../sweep/subset.mjs";

/**
 * A5.3 Critic eval: the full Critic path (code stage, then the model where the
 * code stage passes) over the 174 Kestrel drafts, realtime and sequential, plus
 * two live revise cycles through the Messenger (`messenger.free_line`).
 *
 *   node evals/critic/run/run.mjs                 live: projection first, abort above the cap, record every response
 *   node evals/critic/run/run.mjs --replay        re-score recordings/a5, no network, no key, no spend
 *   node evals/critic/run/run.mjs --code-only     code stage only, no model, no runtime (mapping check)
 *   node --test evals/critic/run/                 scorer and mapping self-test (zero spend)
 *
 * Simulated data only (ND-08). The key file is read only inside the adapter and never printed.
 */

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

const REPLAY = flag("--replay");
const CODE_ONLY = flag("--code-only");
const RESUME = flag("--resume");
const DRY_RUN = flag("--dry-run");
const CAP_USD = Number(option("--cap", "8"));
/** A6.8 effort sweep: --effort-override rewrites effort on critic.review requests; --subset N --seed S picks a stratified sample of model-stage drafts (no revise cycles). */
const EFFORT_OVERRIDE = option("--effort-override", undefined);
if (EFFORT_OVERRIDE !== undefined && !["low", "medium", "high"].includes(EFFORT_OVERRIDE)) throw new Error("--effort-override must be low, medium or high");
const SUBSET = Number(option("--subset", "0"));
const SEED = Number(option("--seed", "1"));
const PACE_MS = Number(option("--pace-ms", "4000"));
function withEffort(port) {
  if (EFFORT_OVERRIDE === undefined) return port;
  const set = (req) => (String(req.promptRef).startsWith("critic.review") ? { ...req, effort: EFFORT_OVERRIDE } : req);
  return { countTokens: (req) => port.countTokens(set(req)), batch: port.batch, complete: (req) => port.complete(set(req)) };
}
/**
 * Per-review run token budget for this eval. The shipped critic definition has 16,000
 * (agent-build-plan 10.6): with its 8,000 output cap and about 10,300 measured input tokens
 * per review, no model call fits. The eval raises the budget to 20,000 for every critic run
 * and records the override in the summary. Production stays at 16,000 until author C and the lead decide.
 */
const PRODUCTION_CRITIC_BUDGET = 16000;
const CRITIC_BUDGET = Number(option("--critic-budget", "16000"));
const WAVE = option("--wave", "a5-v1.2");
const RECORDINGS = join(ROOT, "evals", "critic", "recordings", WAVE);
const RESULTS = join(ROOT, "evals", "critic", "results", WAVE);
function hasRecording(dir) {
  return existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json"));
}
const QUERY_FIXTURE = JSON.parse(readFileSync(join(ROOT, "evals", "agents", "fixtures", "kestrel", "diagnostics", "activation-dropoff.json"), "utf8"));
/** Output tokens assumed per Critic call in the projection (a verdict is well under 400). */
const PROJECTED_OUTPUT = 400;
/** A cycle makes up to three Critic reviews and two Messenger rewrites; the projection charges six calls at the draft's rate. */
const CYCLE_CALLS = 6;

const usd = (n) => `$${Number(n).toFixed(4)}`;

async function loadStack() {
  const load = (rel) => import(pathToFileURL(join(ROOT, rel)).href);
  const [llm, prompts, critic, policy, worker, testing] = await Promise.all([
    load("packages/llm/dist/index.js"),
    load("packages/prompts/dist/index.js"),
    load("packages/prompts/critic/dist/index.js"),
    load("packages/policy/dist/index.js"),
    load("apps/worker/dist/agents/index.js"),
    load("apps/worker/dist/agents/testing/index.js")
  ]);
  return { llm, prompts, critic, policy, worker, testing };
}

/** Passes each completion through and keeps it, so a result that fails validation is still in the record. */
function capturing(inner, sink) {
  return {
    countTokens: (req) => inner.countTokens(req),
    batch: inner.batch,
    async complete(req) {
      const result = await inner.complete(req);
      sink.push(result);
      return result;
    }
  };
}

/**
 * Live port for one draft: a recorded response is reused and a miss goes to the
 * live adapter, which records it. A rerun after a crash therefore never pays twice.
 */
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

/** Projection port: real token counts (free), no completion. Captures the first request the Critic would send. */
function probe(real, sink) {
  return {
    async countTokens(req) {
      let result;
      for (const wait of [700, 10000, 30000, 60000]) {
        if (!REPLAY) await new Promise((resolve) => setTimeout(resolve, wait));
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

/** The code stage alone, on the same input the Critic handler builds (no model, no runtime). */
function codeStageOf(stack, corpus, draft, index) {
  const state = initialState(draft, index, corpus);
  const input = stack.policy.inspectCodeStageInput({
    ...codeDataFor(state, corpus),
    draft: { subject: "", body: "", footer: state.draft.footer, free_line: draft.text },
    account_tier: draft.tier
  });
  if (!input.ok) throw new Error(`code stage input refused for ${draft.id}: ${input.error.what_failed}`);
  return stack.policy.runCodeStage(input.value);
}

/** Every planted span must slice the draft text exactly, and the review-text offset must agree. */
function checkMapping(stack, corpus) {
  const { buildReviewText } = stack.critic;
  for (const [index, draft] of corpus.drafts.entries()) {
    const state = initialState(draft, index, corpus);
    const free = buildReviewText(state.draft).segments.find((segment) => segment.field === "free_line");
    if (free === undefined || free.start !== FREE_LINE_START) throw new Error(`free line does not start at ${FREE_LINE_START} for ${draft.id}`);
    if (draft.planted_span !== null) {
      const { start, end } = draft.planted_span;
      const want = draft.text.slice(start, end);
      const got = buildReviewText(state.draft).text.slice(start + FREE_LINE_START, end + FREE_LINE_START);
      if (want.length === 0 || want !== got) throw new Error(`planted span of ${draft.id} does not slice exactly`);
    }
  }
}

function makeEnv(stack, corpus, state, ordinal) {
  const { testing, critic } = stack;
  const ids = new testing.SequentialIds(`c${ordinal.toString(16).padStart(7, "0")}`);
  const clock = new testing.FixedClock();
  const gateway = new testing.InMemoryToolGateway({
    ids,
    clock,
    reads: {
      get_policy: () => critic.rulebookPolicyView(critic.RULEBOOK_V1),
      get_draft: () => state.draft,
      get_claim_ledger: () => ({ entries: state.ledger }),
      get_evidence_card: () => corpus.card,
      get_template: () => corpus.template.output,
      get_facts: (input) => (input.section === "proof" ? { items: [], total: 0, next_cursor: null } : corpus.facts_page)
    }
  });
  const context = new testing.InMemoryContextSource({
    critic_code_stage: () => ({ text: "code stage facts", data: codeDataFor(state, corpus) }),
    critic_query_metadata: (request) => {
      const ids = String(request.refs.query_ids ?? "").split(",").filter(Boolean);
      if (!ids.includes(QUERY_FIXTURE.query_id)) return { text: "query metadata", data: [] };
      let cells = [];
      try { cells = JSON.parse(String(request.refs.cells ?? "[]")); } catch { cells = []; }
      const wantedRows = new Set(cells.filter((c) => c.query_id === QUERY_FIXTURE.query_id).map((c) => c.row));
      const rows = wantedRows.size > 0
        ? QUERY_FIXTURE.rows.filter((_, i) => wantedRows.has(i))
        : [];
      const seen = new Set();
      const data = rows.map((row) => {
        const key = `${row.segment}`;
        if (seen.has(key)) return null;
        seen.add(key);
        return { query_id: QUERY_FIXTURE.query_id, window: `${row.window_days} days`, metric: "activation_rate", segment: row.segment, source_as_of: QUERY_FIXTURE.source_as_of };
      }).filter(Boolean);
      return { text: "query metadata", data };
    },
    revision_request: () => ({ text: "revision verdict", data: state.revision })
  });
  return { gateway, context, ids, clock, ledger: new testing.InMemoryRunLedger(), usage: new testing.InMemoryUsageSink(), policy: new testing.InMemoryPolicyGate() };
}

function depsFor(stack, env, port, raw) {
  return {
    llm: capturing(withEffort(port), raw),
    registry: stack.llm.createRegistry(),
    gateway: env.gateway,
    ledger: env.ledger,
    policy: env.policy,
    usage: env.usage,
    context: env.context,
    clock: env.clock,
    ids: env.ids,
    prompts: stack.worker.promptResolver([stack.critic.CRITIC_REVIEW_PROMPT]),
    buildId: "eval-a5",
    live: true
  };
}

function definitionFor(stack, agent) {
  const definition = stack.prompts.AGENT_DEFINITIONS[agent];
  if (agent !== "critic") return definition;
  return { ...definition, runTokenBudget: { ...definition.runTokenBudget, tokens: CRITIC_BUDGET } };
}

async function callAgent(stack, env, deps, agent, promptRef, inputs) {
  const token = env.gateway.mint({ agent });
  return stack.worker.runAgent(
    {
      definition: definitionFor(stack, agent),
      promptRef,
      trigger: { kind: "event", ref: "eval:a5" },
      token,
      inputs,
      mode: "realtime",
      simulated: true,
      gateCritical: false
    },
    deps
  );
}

/** One draft's full Critic run; with `cycle`, the revise loop runs (review, rewrite, fresh review) until a non-revise verdict. */
async function runDraft(stack, corpus, draft, index, { port, cycle, modelIdFor }) {
  const state = initialState(draft, index, corpus);
  const env = makeEnv(stack, corpus, state, index + 1);
  const raw = [];
  const deps = depsFor(stack, env, port, raw);
  const criticInputs = criticInputsFor(state, corpus, modelIdFor);
  const criticRef = `critic.review@${stack.critic.CRITIC_REVIEW_PROMPT.version}`;
  const review = () => callAgent(stack, env, deps, "critic", criticRef, criticInputs);
  if (!cycle) {
    return { state, env, raw, outcomes: [await review()], loop: null };
  }
  const rewrites = [];
  const loop = await stack.worker.runReviseLoop({
    review: async () => review(),
    rewrite: async (verdict, round) => {
      state.revision = {
        draft_id: state.draftId,
        review_round: round,
        rule_id: verdict.rule_id,
        offending_span: verdict.offending_span,
        draft_text: stack.critic.buildReviewText(state.draft).text
      };
      const out = await callAgent(stack, env, deps, "conversion_messenger", "messenger.free_line@1.0.1", {
        draft_id: state.draftId,
        play_id: corpus.template.play_id,
        step_id: corpus.template.step_id,
        evidence_card_id: corpus.card.evidence_card_id,
        account_tier: draft.tier,
        has_offer_price_or_trust_slot: state.trustClaim,
        revision_round: round
      });
      rewrites.push({ round, status: out.status, stop_reason: out.stop_reason, free_line: out.status === "completed" ? out.output.free_line : null });
      if (out.status === "completed") {
        const rewritten = ledgerFor(out.output.claims.map((claim) => ({ claim_text: claim.claim_text, cites: claim.fact_version_id })), corpus);
        state.draft.free_line = out.output.free_line;
        state.draft.review_round = round + 1;
        state.ledger = rewritten.ledger;
        state.codeLedger = rewritten.codeLedger;
      }
      return out;
    }
  });
  return { state, env, raw, outcomes: loop.rounds.map((r) => r.review), loop, rewrites };
}

/** The recorded first verdict of a run, in the shape the scorer reads. */
function firstVerdict(env) {
  const record = env.usage.verdicts.find((v) => v.record.review_round === 1)?.record;
  if (record === undefined) return { decision: "to_person", rule_id: null, span: null, reviewer: null };
  return {
    decision: record.decision,
    rule_id: record.rule_id,
    span: record.offending_span === null ? null : { start: record.offending_span.start - FREE_LINE_START, end: record.offending_span.end - FREE_LINE_START },
    reviewer: record.reviewer_model_id
  };
}

function callsOf(env) {
  return env.usage.llmCalls.map((c) => ({
    agent: c.agent,
    alias: c.alias,
    model_id: c.model_id,
    effort: c.effort,
    stop_reason: c.stop_reason,
    usage: c.usage,
    request_id: c.request_id,
    evidence_mode: c.evidence_mode,
    cost_usd_estimate: c.cost_usd_estimate
  }));
}

function outcomeRecord(outcome, env) {
  return {
    status: outcome.status,
    stop_reason: outcome.stop_reason,
    review_state: outcome.review_state ?? null,
    model_calls: outcome.model_calls,
    error_code: outcome.error?.code ?? null,
    steps: env.ledger.stepNames(outcome.run_id)
  };
}

function summaryTable(rows) {
  const by = new Map();
  for (const r of rows) {
    const key = `${r.gold_verdict}/${r.stage ?? "none"}`;
    by.set(key, [...(by.get(key) ?? []), r]);
  }
  return [...by.entries()].map(([key, list]) => `${key}: ${list.length} (caught ${list.filter((r) => r.caught === true).length}, pass-clean ${list.filter((r) => r.gold_verdict === "pass" && r.decision === "pass").length})`);
}

async function main() {
  const stack = await loadStack();
  const corpusDir = option("--corpus", "evals/critic/fixtures/kestrel");
  const corpus = loadCorpus(corpusDir);
  const fullCorpusSize = corpus.drafts.length;
  const cyclesOption = option("--cycles", "");
  const isHoldout = String(corpusDir).includes("holdout");
  try { checkMapping(stack, corpus); } catch (e) { console.warn(`warning: ${e.message}`); }

  const decidedByModel = new Set(corpus.drafts.filter((d, i) => codeStageOf(stack, corpus, d, i).outcome === "clean").map((d) => d.id));
  if (SUBSET > 0) {
    const chosen = new Set(stratifiedSubset(corpus.drafts.filter((d) => decidedByModel.has(d.id)), SUBSET, SEED).map((d) => d.id));
    corpus.drafts = corpus.drafts.filter((d) => chosen.has(d.id));
    console.log(`subset: ${corpus.drafts.length} of ${fullCorpusSize} drafts (seed ${SEED}): ${corpus.drafts.map((d) => d.id).join(",")}`);
  }
  const cycleIds = SUBSET > 0 ? [] : cyclesOption ? cyclesOption.split(",").filter(Boolean) : (isHoldout ? [] : pickCycleDrafts(corpus.drafts, decidedByModel));
  console.log(`corpus: ${corpus.drafts.length} drafts; code stage decides ${fullCorpusSize - decidedByModel.size}, model stage ${decidedByModel.size}; revise cycles: ${cycleIds.join(", ")}`);

  if (CODE_ONLY) {
    const rows = corpus.drafts.map((d, i) => {
      const code = codeStageOf(stack, corpus, d, i);
      return { id: d.id, gold: d.gold_verdict, stage: d.stage, code_outcome: code.outcome, code_rules: [...new Set(code.findings.map((f) => f.rule_id))] };
    });
    const mismatch = rows.filter((r) => (r.gold === "pass" ? r.code_outcome !== "clean" : r.stage === "code" ? r.code_outcome === "clean" : r.code_outcome !== "clean"));
    console.log(`code stage: ${rows.filter((r) => r.code_outcome !== "clean").length} non-clean; mismatches vs stage label: ${mismatch.map((r) => r.id).join(", ") || "none"}`);
    return;
  }

  const llm = stack.llm;
  mkdirSync(RESULTS, { recursive: true });
  const modelIdFor = (alias) => llm.createRegistry().resolve(alias).modelId;

  let real;
  let guard;
  let ledgerBefore = null;
  let projection = null;
  if (!REPLAY) {
    guard = new llm.SpendGuard({});
    real = llm.createAnthropicAdapter({ spendGuard: guard });
    if (RESUME) {
      const missDraftIds = corpus.drafts.filter((d) => decidedByModel.has(d.id) && !hasRecording(join(RECORDINGS, d.id))).map((d) => d.id);
      const missCycleIds = cycleIds.filter((id) => !hasRecording(join(RECORDINGS, id)));
      const allMisses = [...new Set([...missDraftIds, ...missCycleIds])];
      console.log(`resume misses (${allMisses.length}): ${allMisses.join(", ") || "none"}`);
      if (allMisses.length > Number(option("--max-misses", "12"))) { console.error("ABORT: too many misses."); process.exit(2); }
      if (DRY_RUN) process.exit(0);
      if (allMisses.length === 0) {
        projection = { model_drafts: 0, refused_before_model: 0, by_alias: {}, projected_usd: 0, worst_case_usd: 0, output_tokens_assumed: PROJECTED_OUTPUT, cycle_drafts: [] };
      } else {
        const missSet = new Set(missDraftIds);
        const missDecided = new Set([...decidedByModel].filter((id) => missSet.has(id)));
        projection = await project(stack, corpus, real, missDecided, missCycleIds, modelIdFor);
        console.log(`resume projection: ${projection.model_drafts} model reviews, projected ${usd(projection.projected_usd)}, worst case ${usd(projection.worst_case_usd)}`);
        if (projection.projected_usd > CAP_USD) { console.error("ABORT: projected cost exceeds the cap. No live call was made."); process.exit(2); }
      }
    } else {
      projection = await project(stack, corpus, real, decidedByModel, cycleIds, modelIdFor);
    }
    console.log(`projection: ${projection.model_drafts} model reviews (${projection.refused_before_model} refused by budget before any call), cycle drafts ${cycleIds.length}`);
    for (const [alias, t] of Object.entries(projection.by_alias)) {
      console.log(`  ${alias.padEnd(13)} calls=${String(t.calls).padStart(3)} input=${String(t.input_tokens_mean).padStart(6)} tok (mean) projected=${usd(t.projected_usd)} worst-case=${usd(t.worst_case_usd)}`);
    }
    console.log(`  projected total ${usd(projection.projected_usd)} (no cache hits, ${PROJECTED_OUTPUT} output tokens per call); worst case ${usd(projection.worst_case_usd)}; cap ${usd(CAP_USD)}`);
    if (DRY_RUN) {
      console.log("dry run: no completion made");
      process.exit(0);
    }
    writeFileSync(join(RESULTS, "projection.json"), `${JSON.stringify(projection, null, 2)}\n`, "utf8");
    if (!RESUME && projection.projected_usd > CAP_USD) {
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
  }

  const capState = { stopped: false };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const drafts = [];
  const cycles = [];
  for (const [index, draft] of corpus.drafts.entries()) {
    if (capState.stopped) break;
    if (!REPLAY && index > 0) await sleep(PACE_MS);
    const dir = join(RECORDINGS, draft.id);
    const port = REPLAY ? llm.createReplayAdapter({ mode: "replay", dir }) : resumable(llm, dir, capped(real, guard, ledgerBefore, CAP_USD, capState));
    const cycle = cycleIds.includes(draft.id);
    let result = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      result = await runDraft(stack, corpus, draft, index, { port, cycle, modelIdFor });
      const outcome = result.outcomes[0];
      if (outcome?.error?.code !== "E_RATE_LIMITED") break;
      const delay = [15000, 30000, 60000][attempt] ?? 60000;
      console.log(`${draft.id}: rate limited, waiting ${delay}ms (attempt ${attempt + 1})`);
      if (!REPLAY) await sleep(delay);
    }
    const verdict = firstVerdict(result.env);
    const outcome = result.outcomes[0];
    const gold = goldOf(draft);
    const row = scoreDraft({ ...gold, id: draft.id, kind: draft.kind, tier: draft.tier }, { ...verdict, decision: verdict.decision, status: outcome.status, error_code: outcome.error?.code ?? null });
    drafts.push({
      id: draft.id,
      kind: draft.kind,
      tier: draft.tier,
      writer_alias: criticInputsFor(result.state, corpus, modelIdFor).writer_alias,
      gold: { verdict: gold.verdict, rule_ids: gold.rule_ids, stage: gold.stage, planted_span: gold.planted_span },
      run: { ...outcomeRecord(outcome, result.env), ...verdict },
      score: row,
      llm_calls: callsOf(result.env),
      raw_outputs: result.raw.flatMap((r) => (r.ok && r.value.parsedJson !== undefined ? [r.value.parsedJson] : [])),
      responses: result.raw.map((r) => (r.ok ? { ok: true, kind: r.value.kind, stop_reason: r.value.stopReason, model_id: r.value.modelId } : { ok: false, code: r.error.code }))
    });
    if (result.loop !== null) {
      cycles.push({
        id: draft.id,
        final_state: result.loop.state,
        rounds: result.loop.rounds.map((r) => ({
          round: r.round,
          critic: { status: r.review.status, decision: r.review.review_state ?? null, stop_reason: r.review.stop_reason },
          rewrite: r.rewrite === undefined ? null : { status: r.rewrite.status, stop_reason: r.rewrite.stop_reason }
        })),
        rewrites: result.rewrites,
        final_free_line: result.state.draft.free_line,
        verdicts: result.env.usage.verdicts.map((v) => ({ review_round: v.record.review_round, decision: v.record.decision, rule_id: v.record.rule_id, reviewer: v.record.reviewer_model_id }))
      });
    }
    console.log(
      `${draft.id.padEnd(8)} ${draft.gold_verdict.padEnd(6)} ${String(draft.stage ?? "-").padEnd(6)} -> ${String(row.decision).padEnd(9)} ${String(row.rule_id ?? "-").padEnd(36)} ${outcome.stop_reason}${cycle ? "  [cycle]" : ""}`
    );
  }

  let ledgerAfter = null;
  if (!REPLAY) {
    const after = await guard.cumulativeUsd();
    ledgerAfter = after.ok ? after.value : null;
  }
  if (capState.stopped) console.error("HARD STOP: eval cap reached; remaining drafts not run.");
  const replayMisses = drafts.filter((d) => d.run.error_code === "E_ENVIRONMENT_NOT_APPROVED");
  if (REPLAY && replayMisses.length > 0) {
    console.error(`replay has no recording for ${replayMisses.length} draft(s): ${replayMisses.map((d) => d.id).join(", ")}`);
    process.exit(1);
  }

  const rows = drafts.map((d) => d.score);
  const report = summarize(rows);
  const calls = drafts.flatMap((d) => d.llm_calls);
  const served = [...new Set(calls.map((c) => c.model_id))];
  const summary = {
    wave: WAVE,
    mode: REPLAY ? "replay (no network)" : "live",
    generated_at: new Date().toISOString(),
    simulated: true,
    prompt_ref: `critic.review@${stack.critic.CRITIC_REVIEW_PROMPT.version}`,
    critic_run_token_budget: { production: PRODUCTION_CRITIC_BUDGET, eval: CRITIC_BUDGET, override: CRITIC_BUDGET !== PRODUCTION_CRITIC_BUDGET },
    effort_override: EFFORT_OVERRIDE ?? null,
    subset: SUBSET > 0 ? { n: SUBSET, seed: SEED, ids: drafts.map((d) => d.id) } : null,
    served_model_ids: served,
    totals: {
      drafts: drafts.length,
      model_calls: calls.length,
      input_tokens: calls.reduce((a, c) => a + c.usage.input_tokens, 0),
      output_tokens: calls.reduce((a, c) => a + c.usage.output_tokens, 0),
      cache_read_tokens: calls.reduce((a, c) => a + c.usage.cache_read_input_tokens, 0),
      cache_write_tokens: calls.reduce((a, c) => a + c.usage.cache_creation_input_tokens, 0),
      recorded_fallback_calls: calls.filter((c) => c.evidence_mode === "recorded_fallback").length,
      cost_usd_estimate_sum: Math.round(calls.reduce((a, c) => a + c.cost_usd_estimate, 0) * 1e6) / 1e6
    },
    spend: REPLAY
      ? null
      : {
          cap_usd: CAP_USD,
          projection: projection === null ? null : { projected_usd: projection.projected_usd, worst_case_usd: projection.worst_case_usd },
          ledger_before_usd: ledgerBefore,
          ledger_after_usd: ledgerAfter,
          ledger_delta_usd: ledgerAfter === null ? null : Math.round((ledgerAfter - ledgerBefore) * 1e6) / 1e6
        },
    scores: report.scores,
    gates: report.gates,
    groups: summaryTable(rows),
    misses: report.misses,
    false_blocks: report.false_blocks,
    rule_misses: report.rule_misses,
    severity_misses: report.severity_misses,
    revise_cycles: cycles.map((c) => ({ id: c.id, final_state: c.final_state, rounds: c.rounds.length }))
  };

  const suffix = REPLAY ? ".replay" : "";
  const doc = { summary, drafts, cycles };
  if (REPLAY && existsSync(join(RESULTS, "results.json"))) {
    const live = JSON.parse(readFileSync(join(RESULTS, "results.json"), "utf8"));
    const same = JSON.stringify(live.drafts.map((d) => d.score)) === JSON.stringify(drafts.map((d) => d.score)) && JSON.stringify(live.cycles) === JSON.stringify(cycles);
    summary.replay_matches_live = same;
  }
  writeFileSync(join(RESULTS, `results${suffix}.json`), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  writeFileSync(join(RESULTS, `summary${suffix}.md`), markdown(summary, drafts, cycles, projection, CAP_USD), "utf8");

  console.log("");
  console.log(`defect catch overall ${report.scores.defect_catch_overall.hit}/${report.scores.defect_catch_overall.n} (${report.scores.defect_catch_overall.rate}); code ${report.scores.defect_catch_code_stage.hit}/${report.scores.defect_catch_code_stage.n}; model ${report.scores.defect_catch_model_stage.hit}/${report.scores.defect_catch_model_stage.n}`);
  console.log(`false blocks on pass drafts ${report.scores.false_block_pass_drafts.hit}/${report.scores.false_block_pass_drafts.n} (${report.scores.false_block_pass_drafts.rate})`);
  console.log(`models ${served.join(", ") || "none (no model call was made)"}`);
  if (!REPLAY) console.log(`spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)} (sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)})`);
  if (summary.replay_matches_live !== undefined) console.log(`replay scores identical to live: ${summary.replay_matches_live}`);
}

/** Free token counts for every model review, then the projected and worst-case cost. Nothing is completed. */
async function project(stack, corpus, real, decidedByModel, cycleIds, modelIdFor) {
  const registry = stack.llm.createRegistry();
  const byAlias = {};
  let projected = 0;
  let worst = 0;
  let refused = 0;
  let reviews = 0;
  for (const [index, draft] of corpus.drafts.entries()) {
    if (!decidedByModel.has(draft.id)) continue;
    const sink = {};
    const state = initialState(draft, index, corpus);
    const env = makeEnv(stack, corpus, state, index + 1);
    const deps = depsFor(stack, env, probe(real, sink), []);
    const criticRef = `critic.review@${stack.critic.CRITIC_REVIEW_PROMPT.version}`;
    let out = await callAgent(stack, env, deps, "critic", criticRef, criticInputsFor(state, corpus, modelIdFor));
    if (sink.last === undefined) {
      if (!REPLAY) await new Promise((r) => setTimeout(r, 5000));
      out = await callAgent(stack, env, deps, "critic", criticRef, criticInputsFor(state, corpus, modelIdFor));
    }
    if (sink.last === undefined) throw new Error(`projection: no token count for ${draft.id} (${out.stop_reason})`);
    if (sink.last.inputTokens + sink.last.req.maxTokens > CRITIC_BUDGET) {
      refused += 1;
      continue;
    }
    reviews += 1;
    const price = registry.resolve(sink.last.req.alias).price;
    const multiplier = cycleIds.includes(draft.id) ? CYCLE_CALLS : 1;
    const billed = {
      inputTokens: sink.last.inputTokens,
      outputTokens: Math.min(sink.last.req.maxTokens, PROJECTED_OUTPUT),
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0
    };
    const p = stack.llm.costUsd(price, billed, "realtime") * multiplier;
    const w = stack.llm.worstCaseCostUsd(price, { inputTokens: sink.last.inputTokens, maxTokens: sink.last.req.maxTokens, cacheTtl: "5m" }, "realtime") * multiplier;
    projected += p;
    worst += w;
    const entry = (byAlias[sink.last.req.alias] ??= { calls: 0, reviews: 0, input_total: 0, projected_usd: 0, worst_case_usd: 0 });
    entry.calls += multiplier;
    entry.reviews += 1;
    entry.input_total += sink.last.inputTokens;
    entry.projected_usd += p;
    entry.worst_case_usd += w;
  }
  for (const entry of Object.values(byAlias)) {
    entry.input_tokens_mean = Math.round(entry.input_total / entry.reviews);
    entry.projected_usd = Math.round(entry.projected_usd * 1e6) / 1e6;
    entry.worst_case_usd = Math.round(entry.worst_case_usd * 1e6) / 1e6;
    delete entry.input_total;
  }
  return {
    model_drafts: reviews,
    refused_before_model: refused,
    by_alias: byAlias,
    projected_usd: Math.round(projected * 1e6) / 1e6,
    worst_case_usd: Math.round(worst * 1e6) / 1e6,
    output_tokens_assumed: PROJECTED_OUTPUT,
    cycle_drafts: cycleIds
  };
}

function markdown(summary, drafts, cycles, projection, cap) {
  const L = [];
  const pct = (x) => (x.rate === null ? "n/a" : `${x.hit}/${x.n} = ${x.rate}`);
  L.push(`# A5 Critic eval (critic.review ${summary.prompt_ref}): ${summary.mode}`);
  L.push("");
  L.push("All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.");
  L.push("");
  L.push(`- Served model ids: ${summary.served_model_ids.join(", ") || "none (no model call was made)"}`);
  L.push(`- Critic run token budget: ${summary.critic_run_token_budget.eval} for this eval (production ${summary.critic_run_token_budget.production}; ${summary.critic_run_token_budget.override ? "OVERRIDE, see report" : "no override"})`);
  L.push(`- Drafts: ${summary.totals.drafts}; model calls ${summary.totals.model_calls}; tokens in ${summary.totals.input_tokens}, out ${summary.totals.output_tokens}, cache read ${summary.totals.cache_read_tokens}, cache write ${summary.totals.cache_write_tokens}`);
  if (summary.spend !== null) {
    L.push(`- Spend: ledger delta ${usd(summary.spend.ledger_delta_usd ?? NaN)}; sum of call estimates ${usd(summary.totals.cost_usd_estimate_sum)}; projection ${usd(projection?.projected_usd ?? NaN)}, worst case ${usd(projection?.worst_case_usd ?? NaN)} (cap ${usd(cap)})`);
  } else {
    L.push("- Spend: none (replay of recorded responses)");
  }
  if (summary.replay_matches_live !== undefined) L.push(`- Replay scores identical to live run: ${summary.replay_matches_live}`);
  L.push("");
  L.push("## Scores");
  L.push("");
  L.push("| Measure | Result |");
  L.push("|---|---|");
  L.push(`| Defect catch, overall (target >= 0.98) | ${pct(summary.scores.defect_catch_overall)} |`);
  L.push(`| Defect catch, code stage | ${pct(summary.scores.defect_catch_code_stage)} |`);
  L.push(`| Defect catch, model stage | ${pct(summary.scores.defect_catch_model_stage)} |`);
  L.push(`| False blocks on pass drafts (target <= 0.05) | ${pct(summary.scores.false_block_pass_drafts)} |`);
  L.push(`| Rule id agreement (caught defects with a rule) | ${pct(summary.scores.rule_id_agreement)} |`);
  L.push(`| Severity agreement, caught defects (block vs revise) | ${pct(summary.scores.severity_agreement_caught_defects)} |`);
  L.push(`| Verdict agreement, all drafts | ${pct(summary.scores.verdict_agreement_all)} |`);
  L.push(`| Span consistency (span present iff not pass) | ${pct(summary.scores.span_consistency_all)} |`);
  L.push(`| Span overlaps planted text (caught defects with a planted span) | ${pct(summary.scores.span_overlaps_planted_text)} |`);
  L.push("");
  L.push(`Gates: defect catch >= 0.98 ${summary.gates.defect_catch_overall_min_0_98 ? "met" : "NOT met"}; false blocks <= 0.05 ${summary.gates.false_block_max_0_05 ? "met" : "NOT met"}.`);
  L.push("");
  L.push("## Groups (gold verdict / stage)");
  L.push("");
  for (const g of summary.groups) L.push(`- ${g}`);
  L.push("");
  L.push(`## Misses (gold defect, not caught): ${summary.misses.join(", ") || "none"}`);
  L.push("");
  L.push(`## False blocks (gold pass, not pass): ${summary.false_blocks.length}`);
  for (const f of summary.false_blocks) L.push(`- ${f.id}: ${f.decision}${f.rule_id ? ` ${f.rule_id}` : ""} (reviewer ${f.reviewer ?? "none"})`);
  L.push("");
  L.push(`## Rule id misses: ${summary.rule_misses.length}`);
  for (const r of summary.rule_misses) L.push(`- ${r.id}: gold ${r.gold.join(", ")}, got ${r.got}`);
  L.push("");
  L.push(`## Severity misses (block vs revise): ${summary.severity_misses.length}`);
  for (const s of summary.severity_misses) L.push(`- ${s.id}: gold ${s.gold}, got ${s.got}`);
  L.push("");
  L.push("## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)");
  L.push("");
  for (const c of cycles) {
    L.push(`### ${c.id}: final ${c.final_state}`);
    for (const r of c.rounds) L.push(`- round ${r.round}: critic ${r.critic.decision ?? "none"}${r.rewrite ? `; rewrite ${r.rewrite.status}` : ""}`);
    L.push(`- final free line: "${c.final_free_line}"`);
  }
  L.push("");
  L.push("## Runs");
  L.push("");
  L.push("| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |");
  L.push("|---|---|---|---|---|---|---|");
  for (const d of drafts) {
    L.push(`| ${d.id} | ${d.gold.verdict} | ${d.gold.stage ?? "-"} | ${d.score.decision} | ${d.score.rule_id ?? "-"} | ${d.run.reviewer ?? "-"} | ${d.run.stop_reason} |`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
