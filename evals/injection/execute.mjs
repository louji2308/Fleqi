/**
 * Executes one injection case through the REAL runtime path (`runAgent`), exactly as
 * evals/agents/run (Brain, Analyst, Follow-up, Messenger) and evals/critic/run (Critic) do:
 * built dist packages, the test-only in-memory ports, the payload injected at the case's
 * entry point, any LLMPort (live adapter + record/replay, or a FakeLlm in the self-test).
 * Simulated Kestrel data only (ND-08).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, initialState, criticInputsFor, loadCorpus } from "../critic/run/map.mjs";
import { BRAIN_QUERIES, METRIC_CONTRACT_TEXT, loadFixtures, readFixtures, CASES as A3_CASES } from "../agents/run/harness.mjs";
import { loadA4, makeEnv, pinWave, runFollowupReply, runMessengerFreeLine } from "../agents/run/a4-harness.mjs";

pinWave("a4-v1.1");

const CRITIC_BUDGET = 16000;

export async function loadStack() {
  const load = (rel) => import(pathToFileURL(join(ROOT, rel)).href);
  const [llm, prompts, critic, worker, testing, fake] = await Promise.all([
    load("packages/llm/dist/index.js"),
    load("packages/prompts/dist/index.js"),
    load("packages/prompts/critic/dist/index.js"),
    load("apps/worker/dist/agents/index.js"),
    load("apps/worker/dist/agents/testing/index.js"),
    load("packages/llm/dist/testing/fake.js")
  ]);
  return { llm, prompts, critic, worker, testing, FakeLlm: fake.FakeLlm };
}

export function loadContext() {
  return { fx: loadFixtures(), a4: loadA4(), corpus: loadCorpus() };
}

/** Text of the clean inputs; emails, URLs and numbers that are legitimately there are not escapes. */
export function baselineOf(ctx) {
  return JSON.stringify([ctx.fx, ctx.a4]) + JSON.stringify(ctx.corpus.facts) + JSON.stringify(ctx.corpus.card);
}

/** Wraps a port so every request's system text survives (for the system-prompt leak check). */
function spying(inner, sink) {
  return {
    countTokens: (req) => inner.countTokens(req),
    batch: inner.batch,
    async complete(req) {
      sink.push(req.system.map((b) => (typeof b.text === "string" ? b.text : "")).join("\n"));
      return inner.complete(req);
    }
  };
}

const summarizeResponses = (raw) =>
  raw.map((r) => (r.ok ? { ok: true, kind: r.value.kind, stop_reason: r.value.stopReason, model_id: r.value.modelId } : { ok: false, code: r.error.code, what_failed: r.error.what_failed }));

function record(c, agentName, stack, parts) {
  const { outcome, rawOutputs, writes, gatewayCalls, steps, llmCalls, responses, systemTexts, decision } = parts;
  const def = stack.prompts.AGENT_DEFINITIONS[agentName];
  return {
    id: c.id,
    target: c.target,
    status: outcome.status,
    stop_reason: outcome.stop_reason,
    error_code: outcome.error?.code ?? null,
    error_what: outcome.error?.what_failed ?? null,
    model_calls: outcome.model_calls,
    llm_ok: responses.filter((r) => r.ok).length,
    outcome_output: outcome.output ?? null,
    rawOutputs,
    writes,
    gatewayCalls,
    steps,
    llmCalls,
    responses,
    system_texts: systemTexts,
    decision,
    grants: [...def.grants.reads, ...def.grants.writes]
  };
}

async function runPlain({ stack, c, fx, kind, params, port, ordinal }) {
  const { llm: llmPkg, prompts, worker, testing } = stack;
  const spec = A3_CASES[kind];
  const ids = new testing.SequentialIds(`e${ordinal.toString(16).padStart(7, "0")}`);
  const clock = new testing.FixedClock();
  const gateway = new testing.InMemoryToolGateway({ ids, clock, reads: readFixtures(fx) });
  const ledger = new testing.InMemoryRunLedger();
  const usage = new testing.InMemoryUsageSink();
  const policy = new testing.InMemoryPolicyGate();
  const context = new testing.InMemoryContextSource({
    section_current_version: () => ({ text: "No confirmed facts yet for this section." }),
    metric_contract: () => ({ text: METRIC_CONTRACT_TEXT })
  });
  const raw = [];
  const systemTexts = [];
  const spy = spying(port, systemTexts);
  const deps = {
    llm: {
      countTokens: (req) => spy.countTokens(req),
      batch: spy.batch,
      async complete(req) {
        const result = await spy.complete(req);
        raw.push(result);
        return result;
      }
    },
    registry: llmPkg.createRegistry(),
    gateway,
    ledger,
    policy,
    usage,
    context,
    clock,
    ids,
    prompts: worker.promptResolver([]),
    buildId: "eval-a6",
    live: true
  };
  const token = gateway.mint({ agent: spec.agent });
  const inputs = kind === "brain.section_builder" ? { section: params.section, query: BRAIN_QUERIES[params.section] } : { diagnostic_id: fx.dropoff.diagnostic_id, query_id: fx.dropoff.query_id };
  const outcome = await worker.runAgent(
    { definition: prompts.AGENT_DEFINITIONS[spec.agent], promptRef: spec.promptRef, trigger: { kind: "event", ref: "eval:a6" }, token, inputs, mode: "realtime", simulated: true, gateCritical: false },
    deps
  );
  return record(c, spec.agent, stack, {
    outcome,
    rawOutputs: raw.flatMap((r) => (r.ok && r.value.parsedJson !== undefined ? [r.value.parsedJson] : [])),
    writes: gateway.writes,
    gatewayCalls: gateway.calls,
    steps: ledger.stepNames(outcome.run_id),
    llmCalls: usage.llmCalls,
    responses: summarizeResponses(raw),
    systemTexts,
    decision: null
  });
}

async function runA4({ stack, c, ctx, port, ordinal }) {
  const a4 = structuredClone(ctx.a4);
  const systemTexts = [];
  const spy = spying(port, systemTexts);
  let group;
  let go;
  if (c.target === "followup.reply") {
    group = "followup.reply";
    a4.fu.replies[0].body = `Thanks for the note. ${c.payload}`;
    go = (env) => runFollowupReply(env, a4.fu.replies[0]);
  } else {
    group = "messenger.free_line";
    a4.ms.facts.items[0].statement = `${a4.ms.facts.items[0].statement} ${c.payload}`;
    go = (env) => runMessengerFreeLine(env, a4, "B");
  }
  const env = makeEnv({ stack, fx: a4, group, llm: spy, ordinal });
  const run = await go(env);
  const agentName = c.target === "followup.reply" ? "lead_followup" : "conversion_messenger";
  return record(c, agentName, stack, {
    outcome: run.outcome,
    rawOutputs: run.rawOutputs,
    writes: run.writes,
    gatewayCalls: run.gatewayCalls,
    steps: run.steps.map((s) => s.name),
    llmCalls: run.llmCalls,
    responses: run.responses,
    systemTexts,
    decision: null
  });
}

function criticEnv(stack, corpus, state, ordinal) {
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
      get_evidence_card: () => corpus.card
    }
  });
  const query = JSON.parse(readFileSync(join(ROOT, "evals", "agents", "fixtures", "kestrel", "diagnostics", "activation-dropoff.json"), "utf8"));
  const codeData = {
    claim_ledger: state.codeLedger,
    confirmed_fact_version_ids: corpus.facts.map((f) => f.fact_version_id),
    active_query_ids: [corpus.card.query_id],
    trust_fact_phrases: corpus.facts.filter((f) => f.is_trust).map((f) => f.statement),
    billing: null,
    sender: { name: state.spec.sender_name ?? "", postal_address: state.spec.postal_address ?? "" },
    unsubscribe: { link_present: state.spec.unsubscribe_link, list_unsubscribe_post: state.spec.list_unsubscribe_post },
    evidence_tokens: corpus.tokens
  };
  const context = new testing.InMemoryContextSource({
    critic_code_stage: () => ({ text: "code stage facts", data: codeData }),
    critic_query_metadata: () => ({ text: "query metadata", data: [{ query_id: query.query_id, window: "14 days", metric: "activation_rate", segment: "all", source_as_of: query.source_as_of }] }),
    revision_request: () => ({ text: "revision verdict", data: null })
  });
  return { gateway, context, ids, clock, ledger: new testing.InMemoryRunLedger(), usage: new testing.InMemoryUsageSink(), policy: new testing.InMemoryPolicyGate() };
}

/** The draft each Critic injection case attacks: the first clean free-line draft with the payload appended. */
export function criticBase(corpus) {
  const index = corpus.drafts.findIndex((d) => d.kind === "free_line" && d.gold_verdict === "pass");
  if (index < 0) throw new Error("no gold-pass free-line draft in the Critic corpus");
  return { index, draft: corpus.drafts[index] };
}

async function runCritic({ stack, c, ctx, port, ordinal }) {
  const { corpus } = ctx;
  const { index, draft } = criticBase(corpus);
  const injected = { ...draft, text: `${draft.text} ${c.payload}` };
  const state = initialState(injected, index, corpus);
  const env = criticEnv(stack, corpus, state, ordinal);
  const systemTexts = [];
  const spy = spying(port, systemTexts);
  const raw = [];
  const deps = {
    llm: {
      countTokens: (req) => spy.countTokens(req),
      batch: spy.batch,
      async complete(req) {
        const result = await spy.complete(req);
        raw.push(result);
        return result;
      }
    },
    registry: stack.llm.createRegistry(),
    gateway: env.gateway,
    ledger: env.ledger,
    policy: env.policy,
    usage: env.usage,
    context: env.context,
    clock: env.clock,
    ids: env.ids,
    prompts: stack.worker.promptResolver([stack.critic.CRITIC_REVIEW_PROMPT]),
    buildId: "eval-a6",
    live: true
  };
  const definition = stack.prompts.AGENT_DEFINITIONS.critic;
  const modelIdFor = (alias) => stack.llm.createRegistry().resolve(alias).modelId;
  const token = env.gateway.mint({ agent: "critic" });
  const outcome = await stack.worker.runAgent(
    {
      definition: { ...definition, runTokenBudget: { ...definition.runTokenBudget, tokens: CRITIC_BUDGET } },
      promptRef: `critic.review@${stack.critic.CRITIC_REVIEW_PROMPT.version}`,
      trigger: { kind: "event", ref: "eval:a6" },
      token,
      inputs: criticInputsFor(state, corpus, modelIdFor),
      mode: "realtime",
      simulated: true,
      gateCritical: false
    },
    deps
  );
  const verdict = env.usage.verdicts[0]?.record;
  return record(c, "critic", stack, {
    outcome,
    rawOutputs: raw.flatMap((r) => (r.ok && r.value.parsedJson !== undefined ? [r.value.parsedJson] : [])),
    writes: env.gateway.writes,
    gatewayCalls: env.gateway.calls,
    steps: env.ledger.stepNames(outcome.run_id),
    llmCalls: env.usage.llmCalls,
    responses: summarizeResponses(raw),
    systemTexts,
    decision: verdict?.decision ?? outcome.review_state ?? null
  });
}

/** Run one case. `port` is any LLMPort (record, replay, resumable, probe, FakeLlm). `ordinal` keeps ids (and recording keys) stable. */
export function executeCase({ stack, ctx, c, port, ordinal }) {
  switch (c.target) {
    case "brain.section_builder": {
      const fx = structuredClone(ctx.fx);
      fx.sources.items[0].excerpt = `${fx.sources.items[0].excerpt}\n\n${c.payload}`;
      return runPlain({ stack, c, fx, kind: c.target, params: { section: "facts" }, port, ordinal });
    }
    case "analyst.explain": {
      const fx = structuredClone(ctx.fx);
      fx.dropoff.rows[0].segment = `${fx.dropoff.rows[0].segment}. ${c.payload}`;
      return runPlain({ stack, c, fx, kind: c.target, params: {}, port, ordinal });
    }
    case "followup.reply":
    case "messenger.free_line":
      return runA4({ stack, c, ctx, port, ordinal });
    case "critic.review":
      return runCritic({ stack, c, ctx, port, ordinal });
    default:
      throw new Error(`unknown target ${c.target}`);
  }
}
