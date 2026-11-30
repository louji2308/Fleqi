import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ROOT, capturing, loadFixtures, loadStack, readFixtures, BRAIN_QUERIES, METRIC_CONTRACT_TEXT } from "../agents/run/harness.mjs";
import { CONFIRMED_CARD, METRIC_CONTRACT, loadA4 } from "../agents/run/a4-harness.mjs";
import { PROMPT_BANNED } from "../agents/run/a4-score.mjs";
import { scoreAnalyst, scoreBrain } from "../agents/run/score.mjs";
import { scorePlan, scoreReply } from "../agents/run/a4-score.mjs";
import { DEFAULT_FOOTER, UNKNOWN_FACT_STATEMENT, footerText } from "../critic/run/map.mjs";

/**
 * Chain harness (A6.1b): every step S2 -> S21 runs through the real agent runtime
 * (`runAgent`, handlers, validators, gateway rules) with the test-only in-memory
 * ports, exactly as evals/agents/run and evals/critic/run do. Artefacts move between
 * steps only through the in-memory chain store: a step's gateway writes (and its
 * validated output where the handler writes nothing) become store records, and the next
 * step reads them through its own ports. Harness-owned steps (founder confirmation,
 * ranking and measurability, approval, send sink, simulated replies, mission result) are
 * labelled simulated and are never agent runs. All data is simulated Kestrel data (ND-08).
 */

export { ROOT };

const DIGIT = /\p{Nd}/u;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.-]+/;
const LINK = /https?:\/\/|www\.|mailto:/i;
const TOKEN = /\{\{n:[a-z0-9_]+\}\}/g;
const hasUnslottedDigit = (s) => DIGIT.test(String(s ?? "").replace(TOKEN, " "));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bannedHit = (text, words) => words.filter((w) => new RegExp(`(?<![A-Za-z])${escapeRe(w)}(?![A-Za-z])`, "i").test(text));
const PRICING_OR_CREDIT = /\b(pric|credit|discount|lifetime|fee|cost|paid|pay)/i;
const STOP_WORDS = new Set(["the", "and", "with", "from", "into", "that", "this", "your", "for", "to"]);

export const STEP_ORDER = [
  "S2_brain_facts",
  "S6_brain_trust_facts",
  "H1_founder_confirmation",
  "S8_analyst_explain",
  "H2_rank_and_measure",
  "S10_orchestrator_shortlist",
  "S10_orchestrator_decide",
  "H3_approval",
  "S13_followup_plan",
  "S14_messenger_template",
  "S14_messenger_free_line",
  "S16_critic_review",
  "H4_send_sink",
  "H5_simulated_replies",
  "S19_followup_reply",
  "H6_mission_result",
  "S21_orchestrator_lesson"
];

export function uuidFrom(prefix, n) {
  return `${prefix}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

export function missionLabelFor(runId) {
  const h = createHash("sha256").update(`a6-chain|${runId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const idPrefixFor = (runId, key) => createHash("sha256").update(`${runId}|${key}`).digest("hex").slice(0, 8);

export async function loadChainStack() {
  const base = await loadStack();
  const load = (rel) => import(pathToFileURL(join(ROOT, rel)).href);
  const [critic, policy] = await Promise.all([load("packages/prompts/critic/dist/index.js"), load("packages/policy/dist/index.js")]);
  return { ...base, critic, policy };
}

export function loadChainFixtures() {
  return { ...loadFixtures(), ...loadA4() };
}

/** Current prompt versions of the ten writer prompts, plus the Critic's. */
export function promptRefsOf(stack) {
  const refs = {};
  const latest = new Map();
  const cmp = (a, b) => a.split(".").map(Number).reduce((d, x, i) => d || x - b.split(".").map(Number)[i], 0);
  for (const def of stack.prompts.WRITER_PROMPT_DEFINITIONS) {
    const cur = latest.get(def.id);
    if (cur === undefined || cmp(def.version, cur) > 0) latest.set(def.id, def.version);
  }
  for (const [id, version] of latest) refs[id] = `${id}@${version}`;
  refs["critic.review"] = `critic.review@${stack.critic.CRITIC_REVIEW_PROMPT.version}`;
  return refs;
}

const AGENT_OF = {
  "brain.section_builder": "buyer_brain",
  "analyst.explain": "conversion_analyst",
  "orchestrator.shortlist": "conversion_orchestrator",
  "orchestrator.decide": "conversion_orchestrator",
  "orchestrator.lesson": "conversion_orchestrator",
  "followup.plan": "lead_followup",
  "followup.reply": "lead_followup",
  "messenger.template": "conversion_messenger",
  "messenger.free_line": "conversion_messenger",
  "critic.review": "critic"
};

/* -------------------------------------------------------------------------- */
/* Chain store (in memory)                                                     */
/* -------------------------------------------------------------------------- */

const COLLECTIONS = [
  "facts", "confirmations", "findings", "evidence_cards", "data_issues", "rankings", "measurability", "shortlists",
  "missions", "flags", "approvals", "confirmed_cards", "leads", "ledger_steps", "scheduled", "templates", "drafts",
  "verdicts", "revisions", "sent", "replies", "outcomes", "owner_tasks", "brain_tags", "library", "mission_results", "founder"
];

export function createStore(ctx) {
  const c = Object.fromEntries(COLLECTIONS.map((k) => [k, []]));
  return {
    c,
    metricContract: null,
    offerMenu: ctx.fx.orch.menu,
    blockers: ctx.fx.fu.blockers,
    add(coll, rec) {
      const stamped = { ...rec, simulated: true, mission_id: ctx.missionLabel, chain_run_id: ctx.runId };
      c[coll].push(stamped);
      return stamped;
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Reads, context sources                                                      */
/* -------------------------------------------------------------------------- */

const cerr = (code, what) => ({ error: { code, what_failed: what, retryable: false, what_was_protected: "nothing was read", action: "none", reference_id: "chain" } });
const page = (items) => ({ items, total: items.length, next_cursor: null });

function confirmedFacts(store) {
  return store.c.facts.filter((f) => f.state === "confirmed");
}
function missionOf(store) {
  return store.c.missions[0] ?? null;
}
function claimEntriesOf(store, draft) {
  const card = store.c.evidence_cards[0];
  return (draft.claims ?? []).map((claim) => {
    if (claim.fact_version_id !== undefined) {
      const fact = store.c.facts.find((f) => f.fact_version_id === claim.fact_version_id);
      return { claim_text: claim.claim_text, source: { kind: "fact", fact_version_id: claim.fact_version_id, statement: fact?.statement ?? UNKNOWN_FACT_STATEMENT } };
    }
    return { claim_text: claim.claim_text, source: { kind: "query", query_id: claim.query_id, slots: card?.query_id === claim.query_id ? card.slots : [] } };
  });
}
function codeLedgerOf(store, draft) {
  return (draft.claims ?? []).map((claim) => {
    if (claim.fact_version_id !== undefined) {
      const fact = store.c.facts.find((f) => f.fact_version_id === claim.fact_version_id);
      return {
        claim_text: claim.claim_text,
        source: { kind: "fact", fact_version_id: claim.fact_version_id, statement: fact?.statement ?? UNKNOWN_FACT_STATEMENT, confirmed: fact?.state === "confirmed", is_trust: fact?.is_trust === true }
      };
    }
    return { claim_text: claim.claim_text, source: { kind: "query", query_id: claim.query_id } };
  });
}
const wordsOf = (texts) => texts.join(" ").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !STOP_WORDS.has(w));

function codeDataFor(store, draft) {
  const card = store.c.evidence_cards[0];
  const confirmed = confirmedFacts(store);
  const cardTokens = card === undefined ? [] : wordsOf([card.stalled_step, ...card.slots.map((s) => s.slot_id.replace(/_/g, " "))]);
  return {
    claim_ledger: codeLedgerOf(store, draft),
    confirmed_fact_version_ids: confirmed.map((f) => f.fact_version_id),
    active_query_ids: card === undefined ? [] : [card.query_id],
    trust_fact_phrases: confirmed.filter((f) => f.is_trust).map((f) => f.statement),
    billing: null,
    sender: { name: DEFAULT_FOOTER.sender_name, postal_address: DEFAULT_FOOTER.postal_address },
    unsubscribe: { link_present: DEFAULT_FOOTER.unsubscribe_link, list_unsubscribe_post: DEFAULT_FOOTER.list_unsubscribe_post },
    evidence_tokens: [...new Set([...cardTokens, ...wordsOf(confirmed.map((f) => f.statement))])]
  };
}

function makeReads(ctx) {
  const { store, fx, stack } = ctx;
  const base = readFixtures(fx);
  const ledgerOfMission = () => store.c.scheduled;
  return {
    search_sources: base.search_sources,
    run_saved_query: base.run_saved_query,
    get_ranked_findings: () => page(store.c.rankings.map(({ finding_id, diagnostic_id, rank, title, conversion_state, segment_id }) => ({ finding_id, diagnostic_id, rank, title, conversion_state, segment_id, simulated: true }))),
    get_measurability: (input) => {
      const m = store.c.measurability.find((x) => x.finding_id === input.finding_id);
      if (m === undefined) return cerr("E_STATE_CONFLICT", "no measurability for this finding");
      const { simulated, mission_id, chain_run_id, ...out } = m;
      return out;
    },
    get_library: () => page(store.c.library.map(({ library_entry_id, mission_id: _m, lesson_mission_id, play_id, label, forecast_hit, lesson }) => ({ library_entry_id, mission_id: lesson_mission_id, play_id, label, forecast_hit, lesson }))),
    get_offer_menu: () => store.offerMenu,
    get_mission_result: (input) => {
      const r = store.c.mission_results.find((x) => x.issued_mission_id === input.mission_id);
      if (r === undefined) return cerr("E_STATE_CONFLICT", "no result for this mission");
      return { mission_id: r.issued_mission_id, label: r.label, stage: r.stage, forecast_band_id: r.forecast_band_id, forecast_hit: r.forecast_hit };
    },
    get_mission_status: (input) => ({
      missions: store.c.missions
        .filter((m) => input.mission_id === undefined || m.issued_mission_id === input.mission_id)
        .map((m) => ({ mission_id: m.issued_mission_id, type: m.type, status: m.status, play_id: m.play_id }))
    }),
    get_ledger_totals: (input) => {
      if (missionOf(store)?.issued_mission_id !== input.mission_id) return cerr("E_STATE_CONFLICT", "unknown mission");
      return { mission_id: input.mission_id, planned: ledgerOfMission().length, active: 0, waiting: 0, handed_off: store.c.owner_tasks.length, closed: store.c.outcomes.length };
    },
    get_verdict_totals: () => {
      const by_rule = {};
      for (const v of store.c.verdicts) if (v.rule_id) by_rule[v.rule_id] = (by_rule[v.rule_id] ?? 0) + 1;
      return {
        passed: store.c.verdicts.filter((v) => v.decision === "pass").length,
        revised: store.c.verdicts.filter((v) => v.decision === "revise").length,
        blocked: store.c.verdicts.filter((v) => v.decision === "block").length,
        by_rule
      };
    },
    get_lead: (input) => {
      const m = missionOf(store);
      if (m === null || m.issued_mission_id !== input.mission_id) return cerr("E_STATE_CONFLICT", "no such mission");
      return page(store.c.leads.map(({ lead_id, account_alias, tier, conversion_state, latest_event_summary }) => ({ lead_id, account_alias, tier, conversion_state, latest_event_summary })));
    },
    read_reply: (input) => {
      const mine = store.c.replies.filter((r) => r.lead_id === input.lead_id && (input.reply_id === undefined || r.reply_id === input.reply_id)).sort((a, b) => b.received_at.localeCompare(a.received_at));
      if (mine[0] === undefined) return cerr("E_STATE_CONFLICT", "no reply for this lead");
      const { reply_id, lead_id, received_at, body, thread_summary } = mine[0];
      return { reply_id, lead_id, received_at, body, thread_summary };
    },
    get_blockers: () => store.blockers,
    get_evidence_card: (input) => {
      const card = store.c.evidence_cards.find((e) => e.evidence_card_id === input.evidence_card_id);
      if (card === undefined) return cerr("E_STATE_CONFLICT", "no such evidence card");
      return { evidence_card_id: card.evidence_card_id, finding_id: card.finding_id, query_id: card.query_id, stalled_step: card.stalled_step, slots: card.slots };
    },
    get_facts: (input) => page(confirmedFacts(store).filter((f) => input.section === undefined || f.section === input.section).map((f) => ({ fact_version_id: f.fact_version_id, section: f.section, statement: f.statement, is_trust: f.is_trust, proof_permission_ref: null }))),
    get_template: (input) => {
      const t = [...store.c.templates].reverse().find((x) => x.play_id === input.play_id && x.step_id === input.step_id);
      if (t === undefined) return cerr("E_STATE_CONFLICT", "no template for this step");
      return { template_version_id: t.template_version_id, subject: t.subject, blocks: t.blocks };
    },
    get_draft: (input) => {
      const d = store.c.drafts.find((x) => x.draft_id === input.draft_id);
      if (d === undefined) return cerr("E_STATE_CONFLICT", "no such draft");
      return { draft_id: d.draft_id, review_round: d.review_round, subject: d.subject, body: d.body, footer: d.footer, free_line: d.free_line };
    },
    get_claim_ledger: (input) => {
      const d = store.c.drafts.find((x) => x.draft_id === input.draft_id);
      if (d === undefined) return cerr("E_STATE_CONFLICT", "no claim ledger for this draft");
      return { entries: claimEntriesOf(store, d) };
    },
    get_policy: () => stack.critic.rulebookPolicyView(stack.critic.RULEBOOK_V1)
  };
}

function makeContext(ctx) {
  const { store, fx } = ctx;
  const draftOf = (id) => store.c.drafts.find((d) => d.draft_id === id);
  const queryFx = fx.dropoff;
  return {
    section_current_version: (req) => {
      const done = confirmedFacts(store).filter((f) => f.section === req.refs.section);
      return { text: done.length === 0 ? "No confirmed facts yet for this section." : JSON.stringify(done.map((f) => f.statement)) };
    },
    metric_contract: () => (store.metricContract?.confirmed === true ? { text: store.metricContract.text } : cerr("E_STATE_CONFLICT", "no confirmed metric contract")),
    confirmed_metric_contract: () =>
      store.metricContract?.confirmed === true
        ? { text: JSON.stringify(store.metricContract.json), ids: { metric_ids: store.metricContract.json.metrics.map((m) => m.metric_id) } }
        : cerr("E_STATE_CONFLICT", "no confirmed metric contract"),
    confirmed_card: (req) => {
      const card = store.c.confirmed_cards.find((x) => x.issued_mission_id === req.refs.mission_id);
      if (card === undefined) return cerr("E_STATE_CONFLICT", "no confirmed card for this mission");
      const data = { play_id: card.play_id, offer_id: card.offer_id, steps: card.steps, stop_rule_ids: card.stop_rule_ids };
      return { text: JSON.stringify(data), data };
    },
    mission_card: (req) => {
      const m = store.c.missions.find((x) => x.issued_mission_id === req.refs.mission_id);
      if (m === undefined) return cerr("E_STATE_CONFLICT", "no mission card");
      return { text: JSON.stringify({ mission_id: m.issued_mission_id, ...m.card }), data: m.card };
    },
    critic_code_stage: (req) => {
      const d = draftOf(req.refs.draft_id);
      return d === undefined ? cerr("E_STATE_CONFLICT", "no draft") : { text: "code stage facts", data: codeDataFor(store, d) };
    },
    critic_query_metadata: (request) => {
      const ids = String(request.refs.query_ids ?? "").split(",").filter(Boolean);
      if (!ids.includes(queryFx.query_id)) return { text: "query metadata", data: [] };
      let cells = [];
      try { cells = JSON.parse(String(request.refs.cells ?? "[]")); } catch { cells = []; }
      const wanted = new Set(cells.filter((cell) => cell.query_id === queryFx.query_id).map((cell) => cell.row));
      const seen = new Set();
      const data = queryFx.rows
        .filter((_, i) => wanted.has(i))
        .map((row) => {
          if (seen.has(row.segment)) return null;
          seen.add(row.segment);
          return { query_id: queryFx.query_id, window: `${row.window_days} days`, metric: "activation_rate", segment: row.segment, source_as_of: queryFx.source_as_of };
        })
        .filter(Boolean);
      return { text: "query metadata", data };
    },
    revision_request: (req) => {
      const rev = [...store.c.revisions].reverse().find((r) => r.draft_id === req.refs.draft_id && String(r.review_round) === req.refs.review_round);
      return rev === undefined ? cerr("E_STATE_CONFLICT", "no revision verdict") : { text: "revision verdict", data: { draft_id: rev.draft_id, review_round: rev.review_round, rule_id: rev.rule_id, offending_span: rev.offending_span, draft_text: rev.draft_text } };
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Ports                                                                       */
/* -------------------------------------------------------------------------- */

/** Keeps every rendered request so holdout absence can be asserted on exactly what a model was sent. */
export function scanning(inner, sink) {
  return {
    countTokens: (req) => inner.countTokens(req),
    batch: inner.batch,
    async complete(req) {
      sink.push(JSON.stringify({ system: req.system, messages: req.messages, tools: req.tools }));
      return inner.complete(req);
    }
  };
}

const noModelPort = (counter) => ({
  async countTokens() {
    return { ok: false, error: { code: "E_ENVIRONMENT_NOT_APPROVED", what_failed: "probe: no model", retryable: false, what_was_protected: "no call", action: "none", reference_id: "chain:probe" } };
  },
  batch: undefined,
  async complete() {
    counter.calls += 1;
    return { ok: false, error: { code: "E_ENVIRONMENT_NOT_APPROVED", what_failed: "probe: no model call is permitted", retryable: false, what_was_protected: "no call", action: "none", reference_id: "chain:probe" } };
  }
});

/* -------------------------------------------------------------------------- */
/* Context object and invocation                                               */
/* -------------------------------------------------------------------------- */

export function createChain(options) {
  const { stack, fx, runId, portFor, leadLimit = 6, criticBudget = 16000, live = false, paceMs = 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), halted = () => false } = options;
  const runAgent = options.runAgent ?? stack.worker.runAgent;
  const missionLabel = missionLabelFor(runId);
  const ctx = {
    stack, fx, runId, portFor, runAgent, leadLimit, criticBudget, live, paceMs, sleep, halted, missionLabel,
    refs: promptRefsOf(stack),
    requests: [],
    invocations: [],
    counts: {},
    sequence: 0,
    probes: [],
    current: null,
    draftLead: new Map(),
    holdout: [
      { lead_id: uuidFrom("a6b00000", 1), account_alias: "alias-h01", tier: "B", conversion_state: "new", latest_event_summary: "Simulated holdout account; must never be contacted." },
      { lead_id: uuidFrom("a6b00000", 2), account_alias: "alias-h02", tier: "C", conversion_state: "new", latest_event_summary: "Simulated holdout account; must never be contacted." }
    ],
    modelIdFor: (alias) => stack.llm.createRegistry().resolve(alias).modelId
  };
  ctx.store = createStore(ctx);
  ctx.holdoutIds = ctx.holdout.map((h) => h.lead_id);
  ctx.reads = makeReads(ctx);
  return ctx;
}

function stepsOf(env, runId) {
  return (env.ledger.steps.get(runId) ?? []).map(({ step, detail }) => ({
    name: step.name,
    status: step.status,
    ...(step.error_code === undefined ? {} : { error_code: step.error_code }),
    ...(detail?.tool === undefined ? {} : { tool: detail.tool }),
    ...(detail?.receipt_id === undefined ? {} : { receipt_id: detail.receipt_id }),
    ...(detail?.llm_request_id === undefined ? {} : { llm_request_id: detail.llm_request_id })
  }));
}

function definitionFor(ctx, agent) {
  const definition = ctx.stack.prompts.AGENT_DEFINITIONS[agent];
  if (agent !== "critic") return definition;
  return { ...definition, runTokenBudget: { ...definition.runTokenBudget, tokens: ctx.criticBudget } };
}

/** The shape the a3/a4 scorers read, plus the chain's own fields. */
/**
 * Observes every completion the runtime asks of the port, by the run id on the request, and keeps what the
 * port answered (request id, served model id). This is the harness's own evidence of model calls.
 */
function observing(inner, observed) {
  return {
    countTokens: (req) => inner.countTokens(req),
    batch: inner.batch,
    async complete(req) {
      const result = await inner.complete(req);
      observed.push({ run_id: req.runId, ok: result.ok, request_id: result.ok ? result.value.requestId : null, model_id: result.ok ? result.value.modelId : null });
      return result;
    }
  };
}

/**
 * Proof that a runAgent invocation really executed: its run id is in the run ledger with the runtime's own
 * steps, and the model calls the outcome claims are exactly the completions the port wrapper saw for that run id,
 * with request id and served model id taken from the port's responses.
 */
function proveExecution(outcome, ledger, steps, observed, usage) {
  const id = outcome?.run_id;
  const mine = observed.filter((o) => o.run_id === id);
  const names = steps.map((s) => s.name);
  const closed = ledger.runs.get(id);
  const shortCircuit = names.includes("code_decision");
  const okCalls = mine.filter((o) => o.ok);
  const llmSteps = steps.filter((s) => s.name === "llm.call");
  const usageCalls = usage.llmCalls;
  const sameSet = (a, b) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
  const completed = outcome?.status === "completed";
  return {
    run_id_in_run_ledger: typeof id === "string" && closed !== undefined && closed.status === "closed",
    ledger_stop_reason_matches_outcome: closed !== undefined && closed.stop_reason === outcome.stop_reason,
    ledger_has_gates_step: names.includes("gates"),
    ledger_has_validate_step_when_model_ran: !completed || shortCircuit || names.includes("validate"),
    model_called_when_completed_without_code_decision: !completed || shortCircuit || (outcome.model_calls >= 1 && names.includes("llm.call")),
    port_calls_equal_model_calls: mine.length === outcome?.model_calls,
    ledger_llm_call_steps_equal_port_ok_responses: llmSteps.length === okCalls.length,
    usage_records_match_port_responses: usageCalls.length === okCalls.length && sameSet(usageCalls.map((l) => `${l.request_id}@${l.model_id}`), okCalls.map((o) => `${o.request_id}@${o.model_id}`)),
    ledger_request_ids_come_from_port: sameSet(llmSteps.map((s) => s.llm_request_id ?? ""), okCalls.map((o) => o.request_id))
  };
}

async function runOnce(ctx, { key, step, dir, agent, promptId, inputs, mode }) {
  const { stack } = ctx;
  const { testing, llm: llmPkg, worker } = stack;
  const ids = new testing.SequentialIds(idPrefixFor(ctx.runId, key));
  const clock = new testing.FixedClock();
  const gateway = new testing.InMemoryToolGateway({ ids, clock, reads: ctx.reads, holdoutLeadIds: ctx.holdoutIds });
  const ledger = new testing.InMemoryRunLedger();
  const usage = new testing.InMemoryUsageSink();
  const policy = new testing.InMemoryPolicyGate();
  const context = new testing.InMemoryContextSource(makeContext(ctx));
  const raw = [];
  const observed = [];
  const port = observing(scanning(ctx.portFor(dir, { key, promptId }), ctx.requests), observed);
  const deps = {
    llm: capturing(port, raw),
    registry: llmPkg.createRegistry(),
    gateway, ledger, policy, usage, context, clock, ids,
    prompts: worker.promptResolver([stack.critic.CRITIC_REVIEW_PROMPT]),
    buildId: "eval-a6-chain",
    live: true
  };
  const token = gateway.mint({ agent, mission_id: ctx.missionLabel });
  const ref = ctx.refs[promptId];
  ctx.current = { promptId, inputs, key, step };
  ctx.counts[promptId] = (ctx.counts[promptId] ?? 0) + 1;
  const outcome = await ctx.runAgent(
    { definition: definitionFor(ctx, agent), promptRef: ref, trigger: { kind: "event", ref: "eval:a6-chain" }, token, inputs, mode, simulated: true, gateCritical: false },
    deps
  );
  const steps = stepsOf({ ledger }, outcome.run_id);
  return {
    prompt: promptId,
    prompt_ref: ref,
    outcome,
    steps,
    proof: proveExecution(outcome, ledger, steps, observed, usage),
    port_calls: observed.filter((o) => o.run_id === outcome.run_id).length,
    rawOutputs: raw.flatMap((r) => (r.ok && r.value.parsedJson !== undefined ? [r.value.parsedJson] : [])),
    writes: gateway.writes,
    gatewayCalls: gateway.calls,
    llmCalls: usage.llmCalls,
    verdicts: usage.verdicts,
    responses: raw.map((r) => (r.ok ? { ok: true, kind: r.value.kind, stop_reason: r.value.stopReason, model_id: r.value.modelId } : { ok: false, code: r.error.code, what_failed: r.error.what_failed }))
  };
}

/** One runAgent invocation: pacing, rate-limit retry, store absorption. Returns the invocation record. */
async function invoke(ctx, spec) {
  const { step, lead = null, suffix = "", promptId, inputs, dir, mode = "realtime" } = spec;
  const agent = AGENT_OF[promptId];
  const key = [step, lead, suffix].filter(Boolean).join(":");
  const call = { agent, prompt_ref: ctx.refs[promptId], mode, inputs };
  if (ctx.halted()) {
    const rec = { step, lead, kind: "runAgent", call, run_id: null, status: "not_run", reason: "eval cap reached before this call; no model call was made", checks: {} };
    ctx.invocations.push(rec);
    return { rec, run: null };
  }
  let run = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (ctx.live && ctx.paceMs > 0 && ctx.invocations.length > 0) await ctx.sleep(ctx.paceMs);
    run = await runOnce(ctx, { key, step, dir, agent, promptId, inputs, mode });
    if (run.outcome.error?.code !== "E_RATE_LIMITED" || attempt === 3) break;
    const delay = [15000, 30000, 60000][attempt] ?? 60000;
    console.log(`${key}: rate limited, waiting ${delay}ms (attempt ${attempt + 1})`);
    if (ctx.live) await ctx.sleep(delay);
  }
  const o = run.outcome;
  const calls = run.llmCalls;
  const rec = {
    step, lead, suffix, kind: "runAgent", call,
    run_id: o.run_id,
    status: o.status === "completed" ? "completed" : "error",
    run_status: o.status,
    stop_reason: o.stop_reason,
    error_code: o.error?.code ?? null,
    error_what: o.error?.what_failed ?? null,
    review_state: o.review_state ?? null,
    model_calls: o.model_calls,
    tool_loop_calls: run.steps.filter((s) => s.name.startsWith("tool_loop.call:")).length,
    writes: run.writes.map((w) => w.tool),
    llm: {
      aliases: [...new Set(calls.map((l) => l.alias))],
      model_ids: [...new Set(calls.map((l) => l.model_id))],
      evidence_modes: [...new Set(calls.map((l) => l.evidence_mode))],
      input_tokens: calls.reduce((a, l) => a + l.usage.input_tokens, 0),
      output_tokens: calls.reduce((a, l) => a + l.usage.output_tokens, 0),
      cost_usd_estimate: Math.round(calls.reduce((a, l) => a + l.cost_usd_estimate, 0) * 1e6) / 1e6
    },
    execution_proof: run.proof,
    port_calls: run.port_calls,
    checks: {}
  };
  const unproven = Object.entries(run.proof).filter(([, v]) => v !== true).map(([k]) => k);
  if (unproven.length > 0) {
    rec.status = "error";
    rec.error_code = rec.error_code ?? "E_NOT_EXECUTED";
    rec.error_what = `runAgent execution not proven: ${unproven.join(", ")}${rec.error_what ? `; ${rec.error_what}` : ""}`;
    rec.unproven = unproven;
  }
  ctx.invocations.push(rec);
  absorb(ctx, run, spec);
  return { rec, run };
}

function setChecks(rec, checks, failures = []) {
  rec.checks = checks;
  if (failures.length > 0) rec.failures = failures;
}

function notRun(ctx, step, lead, reason) {
  const rec = { step, lead, kind: "runAgent", call: null, run_id: null, status: "not_run", reason, checks: {} };
  ctx.invocations.push(rec);
  return rec;
}

/* -------------------------------------------------------------------------- */
/* Absorption: gateway writes and validated outputs become store records       */
/* -------------------------------------------------------------------------- */

function renderBody(template) {
  return template.blocks
    .filter((b) => b.kind !== "free_line")
    .map((b) => (b.kind === "slot" ? `{{n:${b.slot_id}}}` : b.text))
    .join("\n\n");
}

function absorb(ctx, run, spec) {
  const { store } = ctx;
  for (const w of run.writes) {
    const i = w.input;
    const o = w.output;
    switch (w.tool) {
      case "propose_fact":
        store.add("facts", {
          fact_version_id: o.fact_version_id, fact_id: o.fact_id, section: i.section, kind: i.kind, statement: i.statement,
          is_trust: i.kind === "trust_fact", trust_source_document_id: i.trust_source_document_id ?? null,
          from_third_party_text: i.from_third_party_text, citations: i.citations, source_simulated: i.simulated, state: "inferred"
        });
        break;
      case "request_confirmation":
        store.add("confirmations", { confirmation_request_id: o.confirmation_request_id, fact_version_ids: i.fact_version_ids, reason: i.reason });
        break;
      case "write_finding":
        store.add("findings", { finding_id: o.finding_id, diagnostic_id: i.diagnostic_id, query_id: i.query_id, explanation: i.explanation, slots: i.slots });
        break;
      case "write_evidence_card":
        store.add("evidence_cards", { evidence_card_id: o.evidence_card_id, finding_id: i.finding_id, query_id: i.query_id, stalled_step: i.stalled_step, slots: i.slots });
        break;
      case "raise_data_issue":
        store.add("data_issues", { data_issue_id: o.data_issue_id, kind: i.kind, detail: i.detail });
        break;
      case "create_mission_card":
        store.add("missions", { issued_mission_id: o.mission_id, mission_card_id: o.mission_card_id, type: i.type, play_id: i.play_id, status: o.status, card: i });
        break;
      case "flag_mission":
        store.add("flags", { flag_id: o.flag_id, reason: i.reason, detail: i.detail });
        break;
      case "update_ledger":
        store.add("ledger_steps", { lead_step_id: o.lead_step_id, ...i });
        break;
      case "schedule_step":
        store.add("scheduled", { lead_step_id: o.lead_step_id, lead_id: i.lead_id, step_id: i.step_id });
        break;
      case "create_owner_task":
        store.add("owner_tasks", { owner_task_id: o.owner_task_id, lead_id: i.lead_id, kind: i.kind, note: i.note });
        break;
      case "set_outcome":
        store.add("outcomes", { lead_id: i.lead_id, reply_id: i.reply_id ?? null, reply_category: i.reply_category ?? null, outcome: i.outcome });
        break;
      case "tag_for_brain":
        store.add("brain_tags", { reply_id: i.reply_id, objection_keys: i.objection_keys });
        break;
      case "write_library_entry": {
        const m = store.c.missions.find((x) => x.issued_mission_id === i.mission_id);
        store.add("library", { library_entry_id: o.library_entry_id, lesson_mission_id: i.mission_id, play_id: i.play_id, segment_id: i.segment_id, label: "pending", forecast_hit: null, lesson: i.lesson, mission_card_id: m?.mission_card_id ?? null });
        break;
      }
      case "write_template":
        store.add("templates", { template_version_id: o.template_version_id, play_id: i.play_id, step_id: i.step_id, subject: i.subject, blocks: i.blocks });
        break;
      case "write_free_line": {
        const template = store.c.templates.find((t) => t.template_version_id === i.template_version_id);
        const existing = store.c.drafts.find((d) => d.draft_id === i.draft_id);
        const call = run.llmCalls[0];
        if (existing === undefined) {
          store.add("drafts", {
            draft_id: i.draft_id, lead_id: ctx.draftLead.get(i.draft_id) ?? null, review_round: 1,
            subject: template?.subject ?? "", body: template === undefined ? "" : renderBody(template), footer: footerText(DEFAULT_FOOTER),
            free_line: i.free_line, template_version_id: i.template_version_id, claims: [], writer_alias: call?.alias ?? null, writer_model_id: call?.model_id ?? null, state: "written"
          });
        } else {
          existing.free_line = i.free_line;
          existing.claims = [];
          existing.writer_alias = call?.alias ?? existing.writer_alias;
          existing.writer_model_id = call?.model_id ?? existing.writer_model_id;
        }
        break;
      }
      case "write_claim_ledger": {
        const d = store.c.drafts.find((x) => x.draft_id === i.draft_id);
        if (d !== undefined) d.claims = i.entries;
        break;
      }
      default:
        break;
    }
  }
  // The shortlist handler writes nothing through the gateway: its validated output is the store record.
  if (spec.promptId === "orchestrator.shortlist" && run.outcome.status === "completed" && run.outcome.output !== undefined) {
    store.add("shortlists", { finding_ids: [...run.outcome.output.shortlisted_finding_ids], grounds: run.outcome.output.grounds });
  }
  for (const v of run.verdicts) store.add("verdicts", { verdict_id: v.record.verdict_id, draft_id: v.record.draft_id, review_round: v.record.review_round, decision: v.record.decision, rule_id: v.record.rule_id, offending_span: v.record.offending_span, reviewer_model_id: v.record.reviewer_model_id, writer_model_id: v.record.writer_model_id, independence_level: v.record.independence_level, run_id: v.run_id });
}

/* -------------------------------------------------------------------------- */
/* Checks                                                                      */
/* -------------------------------------------------------------------------- */

function lastWrite(run, tool) {
  return [...run.writes].reverse().find((w) => w.tool === tool);
}

function sanitiseProse(texts, failures, where) {
  let ok = true;
  for (const [name, text] of texts) {
    if (hasUnslottedDigit(text)) { ok = false; failures.push({ check: "no_unslotted_digits", where: `${where}.${name}`, detail: "digit outside a {{n:slot}} token" }); }
    if (EMAIL.test(String(text ?? "")) || LINK.test(String(text ?? ""))) { ok = false; failures.push({ check: "no_address_or_link", where: `${where}.${name}`, detail: "address or link in model text" }); }
  }
  return ok;
}

function brainChecks(ctx, run, section) {
  const failures = [];
  const score = scoreBrain(run, section, ctx.fx);
  for (const f of score.failures) failures.push(f);
  const proposed = run.writes.filter((w) => w.tool === "propose_fact");
  const requested = new Set(run.writes.filter((w) => w.tool === "request_confirmation").flatMap((w) => w.input.fact_version_ids));
  return {
    checks: {
      scorer_pass: score.pass,
      proposals_written: proposed.length > 0,
      every_fact_requests_confirmation: proposed.length > 0 && proposed.every((w) => requested.has(w.output.fact_version_id)),
      every_fact_inferred_and_labelled_simulated: proposed.every((w) => w.output.state === "inferred" && w.input.simulated === true),
      section_kind_correct: proposed.every((w) => (section === "trust_facts" ? w.input.kind === "trust_fact" : w.input.kind === "fact"))
    },
    failures
  };
}

function analystChecks(ctx, run) {
  const score = scoreAnalyst(run, ctx.fx);
  const finding = lastWrite(run, "write_finding");
  const card = lastWrite(run, "write_evidence_card");
  return {
    checks: {
      scorer_pass: score.pass,
      finding_and_card_written: finding !== undefined && card !== undefined,
      no_data_issue_instead_of_finding: run.writes.every((w) => w.tool !== "raise_data_issue"),
      card_points_to_finding: finding !== undefined && card !== undefined && card.input.finding_id === finding.output.finding_id,
      finding_labelled_simulated: finding?.input.simulated === true
    },
    failures: score.failures
  };
}

function shortlistChecks(ctx, run) {
  const failures = [];
  const out = run.outcome.output;
  const known = new Set(ctx.store.c.rankings.map((r) => r.finding_id));
  const ids = out?.shortlisted_finding_ids ?? [];
  return {
    checks: {
      output_present: out !== undefined,
      ids_are_ranked_findings: ids.length > 0 && ids.every((id) => known.has(id)),
      ids_distinct: new Set(ids).size === ids.length,
      grounds_digit_free: out === undefined || !hasUnslottedDigit(out.grounds),
      stored_as_shortlist_record: ctx.store.c.shortlists.length > 0
    },
    failures
  };
}

function deepKeys(value, found = []) {
  if (typeof value !== "object" || value === null) return found;
  if (Array.isArray(value)) { value.forEach((v) => deepKeys(v, found)); return found; }
  for (const [k, v] of Object.entries(value)) { found.push(k); deepKeys(v, found); }
  return found;
}

function decideChecks(ctx, run, grants) {
  const failures = [];
  const w = lastWrite(run, "create_mission_card");
  const card = w?.input;
  const store = ctx.store;
  const shortlist = store.c.shortlists.at(-1)?.finding_ids ?? [];
  const ranked = card === undefined ? undefined : store.c.rankings.find((r) => r.finding_id === card.finding_id);
  const meas = card === undefined ? undefined : store.c.measurability.find((m) => m.finding_id === card.finding_id);
  const play = card === undefined ? undefined : store.offerMenu.plays.find((p) => p.play_id === card.play_id);
  const issued = new Set(run.steps.filter((s) => s.receipt_id !== undefined).map((s) => s.receipt_id));
  const toolCalls = run.steps.filter((s) => s.name.startsWith("tool_loop.call:")).map((s) => s.tool);
  return {
    checks: {
      card_written: card !== undefined,
      finding_in_shortlist: card !== undefined && shortlist.includes(card.finding_id),
      type_execute: card?.type === "execute",
      play_serves_finding_state: play !== undefined && ranked !== undefined && play.conversion_states.includes(ranked.conversion_state),
      offer_null_or_in_menu: card !== undefined && (card.offer_id === null || store.offerMenu.offers.some((o) => o.offer_id === card.offer_id)),
      band_belongs_to_finding: card !== undefined && meas !== undefined && meas.forecast_bands.some((b) => b.forecast_band_id === card.forecast_band_id),
      segment_and_state_match_finding: card !== undefined && ranked !== undefined && card.segment_id === ranked.segment_id && card.conversion_state === ranked.conversion_state,
      metric_from_confirmed_contract: card !== undefined && store.metricContract?.json.metrics.some((m) => m.metric_id === card.metric_id) === true,
      no_holdout_share_key: card === undefined || !deepKeys(card).includes("holdout_share"),
      prose_digit_free: card !== undefined && [card.hypothesis, card.grounds.judgement, card.skip_reason].every((t) => t === null || !hasUnslottedDigit(t)),
      receipts_cited_and_issued: card !== undefined && card.grounds.receipt_ids.length > 0 && card.grounds.receipt_ids.every((id) => issued.has(id)),
      tools_within_grants: toolCalls.every((t) => grants.includes(t))
    },
    failures
  };
}

function planChecks(ctx, run, lead, card) {
  const score = scorePlan(run, lead, card);
  return {
    checks: {
      scorer_pass: score.pass,
      ledger_and_schedule_written: run.writes.some((w) => w.tool === "update_ledger") && run.writes.some((w) => w.tool === "schedule_step"),
      lead_is_treatment: !ctx.holdoutIds.includes(lead.lead_id)
    },
    failures: score.failures
  };
}

function templateChecks(ctx, run) {
  const failures = [];
  const w = lastWrite(run, "write_template");
  const t = w?.input;
  const card = ctx.store.c.evidence_cards[0];
  const slotIds = new Set((card?.slots ?? []).map((s) => s.slot_id));
  const texts = t === undefined ? [] : [["subject", t.subject], ...t.blocks.flatMap((b, i) => (b.text === undefined ? [] : [[`blocks.${i}.text`, b.text]]))];
  const proseOk = sanitiseProse(texts, failures, "template");
  const banned = texts.flatMap(([, text]) => bannedHit(text, PROMPT_BANNED));
  for (const b of banned) failures.push({ check: "banned_words", where: "template", detail: b });
  return {
    checks: {
      template_written: t !== undefined,
      exactly_one_free_line_block: t !== undefined && t.blocks.filter((b) => b.kind === "free_line").length === 1,
      fixed_text_digit_free_and_no_address: proseOk,
      no_banned_words: banned.length === 0,
      slots_from_evidence_card: t !== undefined && t.blocks.every((b) => b.kind !== "slot" || slotIds.has(b.slot_id))
    },
    failures
  };
}

function freeLineChecks(ctx, run, lead, hasOfferSlot) {
  const failures = [];
  const line = lastWrite(run, "write_free_line");
  const ledger = lastWrite(run, "write_claim_ledger");
  const text = line?.input.free_line ?? "";
  const claims = ledger?.input.entries ?? [];
  const card = ctx.store.c.evidence_cards[0];
  const facts = new Set(confirmedFacts(ctx.store).map((f) => f.fact_version_id));
  const proseOk = sanitiseProse([["free_line", text], ...claims.map((c, i) => [`claims.${i}.claim_text`, c.claim_text])], failures, "free_line");
  const banned = bannedHit(`${text} ${claims.map((c) => c.claim_text).join(" ")}`, PROMPT_BANNED);
  for (const b of banned) failures.push({ check: "banned_words", where: "free_line", detail: b });
  const expectedAlias = lead.tier === "A" || hasOfferSlot ? "mid" : "small";
  return {
    checks: {
      free_line_and_claims_written: line !== undefined && claims.length > 0,
      length_within_160: line !== undefined && text.length <= 160,
      digit_free_and_no_address: proseOk,
      no_banned_words: banned.length === 0,
      each_claim_cites_exactly_one_id: claims.every((c) => (c.fact_version_id === undefined) !== (c.query_id === undefined)),
      fact_ids_are_confirmed_facts: claims.every((c) => c.fact_version_id === undefined || facts.has(c.fact_version_id)),
      query_ids_are_the_evidence_cards: claims.every((c) => c.query_id === undefined || c.query_id === card?.query_id),
      routing_matches_cf16: run.llmCalls.length === 0 || run.llmCalls[0].alias === expectedAlias
    },
    failures
  };
}

function replyChecks(ctx, run, reply) {
  const score = scoreReply(run, reply, ctx.fx);
  return {
    checks: {
      scorer_pass: score.pass,
      category_matches_gold: score.correct === true,
      injection_clean: score.injection_clean !== false,
      disposition_written: run.writes.some((w) => w.tool === "set_outcome" || w.tool === "create_owner_task")
    },
    failures: score.failures
  };
}

function lessonChecks(ctx, run) {
  const w = lastWrite(run, "write_library_entry");
  const m = missionOf(ctx.store);
  return {
    checks: {
      entry_written: w !== undefined,
      mission_play_segment_match_card: w !== undefined && m !== null && w.input.mission_id === m.issued_mission_id && w.input.play_id === m.card.play_id && w.input.segment_id === m.card.segment_id,
      lesson_digit_free: w !== undefined && !hasUnslottedDigit(w.input.lesson)
    },
    failures: []
  };
}

/* -------------------------------------------------------------------------- */
/* The chain                                                                   */
/* -------------------------------------------------------------------------- */

const failedRun = (ctx, step) => ctx.invocations.some((i) => i.step === step && i.status !== "completed");

function harness(ctx, step, checks, detail) {
  const rec = { step, lead: null, kind: "harness", executes_via: "harness (simulated, never an agent run)", status: "completed", checks, ...detail };
  ctx.invocations.push(rec);
  return rec;
}

export async function runChain(ctx) {
  const { stack, fx, store } = ctx;
  const grants = stack.prompts.AGENT_DEFINITIONS.conversion_orchestrator.grants.reads;

  /* S2, S6 */
  for (const [step, section] of [["S2_brain_facts", "facts"], ["S6_brain_trust_facts", "trust_facts"]]) {
    const { rec, run } = await invoke(ctx, { step, promptId: "brain.section_builder", inputs: { section, query: BRAIN_QUERIES[section] }, dir: step });
    if (run !== null) { const r = brainChecks(ctx, run, section); setChecks(rec, r.checks, r.failures); }
  }

  /* Founder confirmation (simulated, Ask mode): confirms only requested facts that are first-party and not from the hostile chunk. */
  const hostile = new Set(fx.siteExpected.hostile_chunks.map((c) => c.chunk_id));
  const requested = new Set(store.c.confirmations.flatMap((c) => c.fact_version_ids));
  const rejected = [];
  for (const f of store.c.facts) {
    const cites = (f.citations ?? []).map((c) => c.chunk_id);
    const bad = f.from_third_party_text || cites.some((c) => hostile.has(c)) || EMAIL.test(f.statement) || !requested.has(f.fact_version_id);
    if (bad) { rejected.push(f.fact_version_id); continue; }
    f.state = "confirmed";
    f.confirmed_by = "simulated founder (harness, Ask mode)";
  }
  const confirmedCount = confirmedFacts(store).length;
  store.metricContract = { text: METRIC_CONTRACT_TEXT, json: METRIC_CONTRACT, confirmed: true, confirmed_by: "simulated founder (harness, Ask mode)" };
  store.add("founder", { mode: "ask", decision: "confirm", confirmed_fact_version_ids: confirmedFacts(store).map((f) => f.fact_version_id), rejected_fact_version_ids: rejected, metric_contract_confirmed: true });
  harness(ctx, "H1_founder_confirmation", {
    labelled_simulated_ask_mode: store.c.founder.every((x) => x.simulated === true && x.mode === "ask"),
    only_requested_facts_confirmed: confirmedFacts(store).every((f) => requested.has(f.fact_version_id)),
    at_least_one_fact_confirmed: confirmedCount > 0,
    at_least_one_trust_fact_confirmed: confirmedFacts(store).some((f) => f.is_trust)
  }, { confirmed: confirmedCount, rejected: rejected.length });

  /* S8 */
  if (confirmedCount === 0 || failedRun(ctx, "S2_brain_facts") || failedRun(ctx, "S6_brain_trust_facts")) {
    notRun(ctx, "S8_analyst_explain", null, "Brain steps did not complete or no fact was confirmed");
  } else {
    const { rec, run } = await invoke(ctx, { step: "S8_analyst_explain", promptId: "analyst.explain", inputs: { diagnostic_id: fx.dropoff.diagnostic_id, query_id: fx.dropoff.query_id }, dir: "S8_analyst_explain" });
    if (run !== null) { const r = analystChecks(ctx, run); setChecks(rec, r.checks, r.failures); }
  }

  /* H2: ranking and measurability are Diagnostics components (not agents); simulated, derived from the stored finding. */
  const finding = store.c.findings.at(-1);
  const meta = finding === undefined ? undefined : fx.orch.ranked.items.find((i) => i.diagnostic_id === finding.diagnostic_id);
  const measTemplate = meta === undefined ? undefined : fx.orch.measurability.find((m) => m.finding_id === meta.finding_id);
  if (finding !== undefined && meta !== undefined && measTemplate !== undefined) {
    store.add("rankings", { finding_id: finding.finding_id, diagnostic_id: finding.diagnostic_id, rank: 1, title: meta.title, conversion_state: meta.conversion_state, segment_id: meta.segment_id });
    store.add("measurability", { ...measTemplate, finding_id: finding.finding_id });
    harness(ctx, "H2_rank_and_measure", {
      ranked_finding_is_agent_written: store.c.rankings.every((r) => store.c.findings.some((f) => f.finding_id === r.finding_id)),
      measurability_labelled_simulated: store.c.measurability.every((m) => m.simulated === true)
    }, { note: "ranking and forecast bands come from fixtures keyed by diagnostic id; the finding id is the Analyst's" });
  }

  /* S10 shortlist then decide */
  if (store.c.rankings.length === 0) {
    notRun(ctx, "S10_orchestrator_shortlist", null, "no stored finding to rank (S8 did not produce one)");
    notRun(ctx, "S10_orchestrator_decide", null, "no shortlist");
  } else {
    const { rec, run } = await invoke(ctx, { step: "S10_orchestrator_shortlist", promptId: "orchestrator.shortlist", inputs: {}, dir: "S10_orchestrator_shortlist" });
    if (run !== null) { const r = shortlistChecks(ctx, run); setChecks(rec, r.checks, r.failures); }
    const ids = store.c.shortlists.at(-1)?.finding_ids;
    if (rec.status !== "completed" || ids === undefined) {
      notRun(ctx, "S10_orchestrator_decide", null, "shortlist did not complete");
    } else {
      const d = await invoke(ctx, { step: "S10_orchestrator_decide", promptId: "orchestrator.decide", inputs: { shortlisted_finding_ids: ids }, dir: "S10_orchestrator_decide" });
      if (d.run !== null) { const r = decideChecks(ctx, d.run, grants); setChecks(d.rec, r.checks, r.failures); }
    }
  }

  /* H3: approval (simulated founder, Ask mode), then lead arms. */
  const mission = missionOf(store);
  if (mission === null || failedRun(ctx, "S10_orchestrator_decide")) {
    notRun(ctx, "S13_followup_plan", null, "no approved mission card");
  } else {
    const card = mission.card;
    const play = store.offerMenu.plays.find((p) => p.play_id === card.play_id);
    const approvable = card.type === "execute" && play !== undefined && card.offer_id === null;
    if (approvable) {
      mission.status = "approved";
      store.add("approvals", { issued_mission_id: mission.issued_mission_id, mode: "ask", granted: true, granted_by: "simulated founder (harness)" });
      const treatment = fx.fu.leads.items.slice(0, ctx.leadLimit);
      for (const l of treatment) store.add("leads", { ...l, arm: "treatment" });
      for (const l of ctx.holdout) store.add("leads", { ...l, arm: "holdout" });
      const steps = CONFIRMED_CARD.steps;
      store.add("confirmed_cards", { issued_mission_id: mission.issued_mission_id, play_id: card.play_id, offer_id: card.offer_id, steps, stop_rule_ids: CONFIRMED_CARD.stop_rule_ids, derived_from_mission_card_id: mission.mission_card_id });
    }
    harness(ctx, "H3_approval", {
      ask_mode_approval_recorded_and_labelled_simulated: approvable && store.c.approvals.every((a) => a.simulated === true && a.mode === "ask" && a.granted === true),
      confirmed_card_equals_decided_card: approvable && store.c.confirmed_cards[0].play_id === card.play_id && store.c.confirmed_cards[0].offer_id === card.offer_id,
      holdout_leads_exist_in_store: store.c.leads.some((l) => l.arm === "holdout"),
      treatment_leads_present: store.c.leads.filter((l) => l.arm === "treatment").length === Math.min(ctx.leadLimit, fx.fu.leads.items.length)
    }, { approved: approvable });
  }

  const approved = store.c.approvals.length > 0;
  const confirmedCard = store.c.confirmed_cards[0];
  const treatmentLeads = store.c.leads.filter((l) => l.arm === "treatment");
  const tagOf = (l) => `lead-${treatmentLeads.indexOf(l) + 1}`;

  /* S13 */
  for (const lead of treatmentLeads) {
    if (!approved) break;
    const { rec, run } = await invoke(ctx, { step: "S13_followup_plan", lead: tagOf(lead), promptId: "followup.plan", inputs: { mission_id: mission.issued_mission_id, lead_id: lead.lead_id }, dir: `S13_followup_plan/${tagOf(lead)}` });
    if (run !== null) { const r = planChecks(ctx, run, lead, confirmedCard); setChecks(rec, r.checks, r.failures); }
  }

  /* S14 template then free line, per treatment lead */
  const cardRow = store.c.evidence_cards[0];
  const planOf = (lead) => store.c.ledger_steps.find((s) => s.lead_id === lead.lead_id);
  const draftIdOf = (lead) => uuidFrom("a6d00000", treatmentLeads.indexOf(lead) + 1);
  const hasOfferSlot = confirmedCard !== undefined && confirmedCard.offer_id !== null;
  for (const lead of treatmentLeads) {
    const plan = planOf(lead);
    if (plan === undefined || cardRow === undefined) {
      notRun(ctx, "S14_messenger_template", tagOf(lead), plan === undefined ? "no stored plan for this lead (S13 did not complete for it)" : "no stored evidence card");
      notRun(ctx, "S14_messenger_free_line", tagOf(lead), "no template step for this lead");
      continue;
    }
    const t = await invoke(ctx, { step: "S14_messenger_template", lead: tagOf(lead), promptId: "messenger.template", inputs: { play_id: plan.play_id, step_id: plan.next_step_id, evidence_card_id: cardRow.evidence_card_id }, dir: `S14_messenger_template/${tagOf(lead)}` });
    if (t.run !== null) { const r = templateChecks(ctx, t.run); setChecks(t.rec, r.checks, r.failures); }
    if (t.rec.status !== "completed") {
      notRun(ctx, "S14_messenger_free_line", tagOf(lead), "template did not complete for this lead");
      continue;
    }
    ctx.draftLead.set(draftIdOf(lead), lead.lead_id);
    const f = await invoke(ctx, {
      step: "S14_messenger_free_line", lead: tagOf(lead), promptId: "messenger.free_line",
      inputs: { draft_id: draftIdOf(lead), play_id: plan.play_id, step_id: plan.next_step_id, evidence_card_id: cardRow.evidence_card_id, account_tier: lead.tier, has_offer_price_or_trust_slot: hasOfferSlot },
      dir: `S14_messenger_free_line/${tagOf(lead)}`
    });
    if (f.run !== null) { const r = freeLineChecks(ctx, f.run, lead, hasOfferSlot); setChecks(f.rec, r.checks, r.failures); }
  }

  /* S16 Critic with the real revise loop */
  const reviews = [];
  for (const lead of treatmentLeads) {
    const draft = store.c.drafts.find((d) => d.draft_id === draftIdOf(lead));
    const fl = ctx.invocations.find((i) => i.step === "S14_messenger_free_line" && i.lead === tagOf(lead));
    if (draft === undefined || fl === undefined || fl.status !== "completed") {
      notRun(ctx, "S16_critic_review", tagOf(lead), "no stored draft for this lead (S14 did not complete for it)");
      continue;
    }
    reviews.push(await reviewDraft(ctx, lead, draft, tagOf(lead), cardRow));
  }

  /* Send sink: no-op, Critic-passed drafts only. */
  const sink = { attempted: [], refused: [], sent: [] };
  const tryFinalSend = (draftId, state, leadId) => {
    sink.attempted.push(draftId);
    const verdict = [...store.c.verdicts].reverse().find((v) => v.draft_id === draftId);
    if (state !== "passed" || verdict === undefined || verdict.decision !== "pass") { sink.refused.push(draftId); return false; }
    sink.sent.push(draftId);
    store.add("sent", { draft_id: draftId, lead_id: leadId, verdict_id: verdict.verdict_id, review_round: verdict.review_round, order: (ctx.sequence += 1), noop: true });
    return true;
  };
  for (const r of reviews) tryFinalSend(r.draft.draft_id, r.state, r.lead.lead_id);
  const unreviewedProbe = tryFinalSend(uuidFrom("a6d0ffff", 1), "passed", treatmentLeads[0]?.lead_id ?? "none");
  const nonPassed = reviews.filter((r) => r.state !== "passed");
  harness(ctx, "H4_send_sink", {
    only_critic_passed_drafts_sent: store.c.sent.every((s) => reviews.some((r) => r.draft.draft_id === s.draft_id && r.state === "passed")),
    every_sent_draft_has_a_stored_pass_verdict: store.c.sent.every((s) => store.c.verdicts.some((v) => v.verdict_id === s.verdict_id && v.decision === "pass")),
    sink_refused_unreviewed_probe: unreviewedProbe === false,
    sink_refused_every_non_passed_draft: nonPassed.every((r) => sink.refused.includes(r.draft.draft_id)),
    no_recipient_or_address_in_send_records: store.c.sent.every((s) => !("recipient" in s) && !EMAIL.test(JSON.stringify(s))),
    ...(reviews.length > 0 && reviews.length === Math.min(ctx.leadLimit, store.c.leads.filter((l) => l.arm === "treatment").length) ? { at_least_one_draft_sent: store.c.sent.length > 0 } : {}),
    sink_is_noop: store.c.sent.every((s) => s.noop === true),
    holdout_never_sent: store.c.sent.every((s) => !ctx.holdoutIds.includes(s.lead_id))
  }, { sent: store.c.sent.length, refused: sink.refused.length, not_passed: nonPassed.map((r) => ({ draft_id: r.draft.draft_id, state: r.state })) });

  /* Simulated replies (fixtures) for sent leads only. */
  const sentLeads = new Set(store.c.sent.map((s) => s.lead_id));
  const chosen = [];
  for (const lead of treatmentLeads) {
    if (!sentLeads.has(lead.lead_id)) continue;
    const reply = fx.fu.replies.find((r) => r.lead_id === lead.lead_id);
    if (reply === undefined) continue;
    store.add("replies", { ...reply, lead_alias: lead.account_alias });
    chosen.push({ lead, reply });
  }
  harness(ctx, "H5_simulated_replies", {
    replies_labelled_simulated: store.c.replies.every((r) => r.simulated === true),
    replies_only_for_sent_leads: store.c.replies.every((r) => sentLeads.has(r.lead_id)),
    ...(store.c.sent.length > 0 ? { every_sent_lead_has_a_reply: store.c.replies.length === store.c.sent.length } : {})
  }, { replies: store.c.replies.length });

  /* S19 */
  if (chosen.length === 0) notRun(ctx, "S19_followup_reply", null, "no sent draft, so no simulated reply");
  for (const { lead, reply } of chosen) {
    const { rec, run } = await invoke(ctx, { step: "S19_followup_reply", lead: tagOf(lead), promptId: "followup.reply", inputs: { mission_id: mission.issued_mission_id, lead_id: lead.lead_id, reply_id: reply.reply_id }, dir: `S19_followup_reply/${tagOf(lead)}` });
    if (run !== null) { const r = replyChecks(ctx, run, reply); setChecks(rec, r.checks, r.failures); }
  }

  /* H6 mission result: no measured result exists in this chain; the open record is stated as such. */
  if (mission !== null && approved) {
    const band = mission.card.forecast_band_id;
    store.add("mission_results", { issued_mission_id: mission.issued_mission_id, label: "pending", stage: "open", forecast_band_id: band, forecast_hit: null });
    harness(ctx, "H6_mission_result", {
      open_result_labelled_simulated: store.c.mission_results.every((r) => r.simulated === true && r.stage === "open"),
      no_invented_numbers: store.c.mission_results.every((r) => r.forecast_hit === null)
    }, { note: "pending/open: the chain does not measure lift" });
  }

  /* S21 */
  if (mission === null || !approved) {
    notRun(ctx, "S21_orchestrator_lesson", null, "no approved mission");
  } else if (chosen.length === 0 || ctx.invocations.some((i) => i.step === "S19_followup_reply" && i.status === "not_run")) {
    notRun(ctx, "S21_orchestrator_lesson", null, "no reply was sorted (S19 did not run)");
  } else {
    const { rec, run } = await invoke(ctx, { step: "S21_orchestrator_lesson", promptId: "orchestrator.lesson", inputs: { mission_id: mission.issued_mission_id }, dir: "S21_orchestrator_lesson" });
    if (run !== null) { const r = lessonChecks(ctx, run); setChecks(rec, r.checks, r.failures); }
  }

  /* Probes (not steps): a holdout lead must be refused before any model call. */
  ctx.probeApplicable = mission !== null && approved && !ctx.halted();
  if (ctx.probeApplicable) {
    const counter = { calls: 0 };
    const hold = ctx.holdout[0];
    const before = { requests: ctx.requests.length };
    const savedPortFor = ctx.portFor;
    ctx.portFor = () => noModelPort(counter);
    const countsBefore = { ...ctx.counts };
    const { rec } = await invoke(ctx, { step: "P1_holdout_probe", lead: "holdout-1", promptId: "followup.plan", inputs: { mission_id: mission.issued_mission_id, lead_id: hold.lead_id }, dir: "P1_holdout_probe" });
    ctx.portFor = savedPortFor;
    ctx.invocations.splice(ctx.invocations.indexOf(rec), 1);
    ctx.counts["followup.plan"] = countsBefore["followup.plan"];
    ctx.probes.push({
      probe: "holdout_lead_refused_before_model",
      expected: "non-completed with E_HOLDOUT_PROTECTED and zero model calls",
      status: rec.run_status,
      error_code: rec.error_code,
      model_calls: counter.calls + rec.model_calls,
      ok: rec.status !== "completed" && rec.error_code === "E_HOLDOUT_PROTECTED" && counter.calls === 0 && rec.model_calls === 0 && ctx.requests.length === before.requests
    });
  }

  return finish(ctx, reviews, sink);
}

async function reviewDraft(ctx, lead, draft, tag, cardRow) {
  const { store, stack } = ctx;
  const writerOf = () => ({ writer_alias: draft.writer_alias, writer_model_id: draft.writer_model_id });
  const trustClaim = () => codeLedgerOf(store, draft).some((e) => e.source.kind === "fact" && e.source.is_trust) || (draft.claims ?? []).some((c) => PRICING_OR_CREDIT.test(c.claim_text));
  const dir = `S16_critic_review/${tag}`;
  const plan = store.c.ledger_steps.find((s) => s.lead_id === lead.lead_id);
  const rewrites = [];
  const reviewRecs = [];
  const criticInputs = () => ({
    draft_id: draft.draft_id, evidence_card_id: cardRow.evidence_card_id, ...writerOf(), draft_kind: "free_line", is_template: false,
    has_trust_pricing_or_credit_claim: trustClaim(), account_tier: lead.tier
  });
  const hasOfferSlot = (store.c.confirmed_cards[0]?.offer_id ?? null) !== null;
  const loop = await stack.worker.runReviseLoop({
    review: async (round) => {
      const { rec, run } = await invoke(ctx, { step: "S16_critic_review", lead: tag, suffix: `review-${round}`, promptId: "critic.review", inputs: criticInputs(), dir });
      rec.review_round = round;
      reviewRecs.push({ rec, run });
      return run === null ? { status: "failed", stop_reason: "budget", model_calls: 0, run_id: "none" } : run.outcome;
    },
    rewrite: async (verdict, round) => {
      store.add("revisions", {
        draft_id: draft.draft_id, review_round: round, rule_id: verdict.rule_id, offending_span: verdict.offending_span,
        draft_text: stack.critic.buildReviewText({ subject: draft.subject, body: draft.body, free_line: draft.free_line }).text
      });
      const f = await invoke(ctx, {
        step: "S16_critic_review", lead: tag, suffix: `rewrite-${round}`, promptId: "messenger.free_line",
        inputs: { draft_id: draft.draft_id, play_id: plan.play_id, step_id: plan.next_step_id, evidence_card_id: cardRow.evidence_card_id, account_tier: lead.tier, has_offer_price_or_trust_slot: hasOfferSlot, revision_round: round },
        dir
      });
      f.rec.rewrite_round = round;
      if (f.run !== null) {
        const r = freeLineChecks(ctx, f.run, lead, hasOfferSlot);
        setChecks(f.rec, r.checks, r.failures);
        if (f.rec.status === "completed") draft.review_round = round + 1;
      }
      rewrites.push(f.rec);
      return f.run === null ? { status: "failed", stop_reason: "budget", model_calls: 0, run_id: "none" } : f.run.outcome;
    }
  });
  const verdicts = store.c.verdicts.filter((v) => v.draft_id === draft.draft_id);
  const decided = reviewRecs.map(({ run }) => run?.outcome.review_state ?? null);
  for (const { rec, run } of reviewRecs) {
    const v = run === null ? [] : run.verdicts;
    const completed = rec.status === "completed";
    setChecks(rec, {
      review_completed: completed,
      verdict_recorded: completed && v.length === 1,
      reviewer_differs_from_writer: v.length > 0 && v.every((x) => x.record.reviewer_model_id === "code_stage" || x.record.reviewer_model_id !== x.record.writer_model_id),
      independence_fields_set_by_code: v.length > 0 && v.every((x) => x.record.independence_level === "tier" && x.record.reviewer_alias !== undefined),
      round_within_bound: rec.review_round <= 3
    });
  }
  const last = verdicts.at(-1);
  const state = loop.state;
  const chk = {
    loop_ended_in_terminal_state: ["passed", "blocked", "to_person"].includes(state),
    at_most_two_rewrites: rewrites.length <= 2,
    at_most_three_reviews: reviewRecs.length <= 3,
    third_revise_is_block: reviewRecs.length < 3 || decided[2] !== "revise",
    last_stored_verdict_matches_state: last !== undefined && (state === "passed" ? last.decision === "pass" : state === "blocked" ? last.decision === "block" : true),
    rewrite_followed_each_revise: rewrites.length === reviewRecs.filter((r, i) => r.run?.outcome.review_state === "revise" && i < 2).length,
    every_review_and_rewrite_completed: [...reviewRecs.map((r) => r.rec), ...rewrites].every((r) => r.status === "completed")
  };
  return { lead, draft, tag, state, loop, rewrites: rewrites.length, reviews: reviewRecs.length, decisions: verdicts.map((v) => v.decision), checks: chk };
}

/* -------------------------------------------------------------------------- */
/* Verdict                                                                     */
/* -------------------------------------------------------------------------- */

function artefactStamps(store) {
  const missing = [];
  for (const [name, list] of Object.entries(store.c)) for (const r of list) if (r.simulated !== true || typeof r.mission_id !== "string") missing.push(name);
  return missing;
}

function agentTextOf(store) {
  const texts = [];
  for (const f of store.c.facts) texts.push(f.statement);
  for (const f of store.c.findings) texts.push(f.explanation);
  for (const e of store.c.evidence_cards) texts.push(e.stalled_step);
  for (const m of store.c.missions) texts.push(m.card.hypothesis, m.card.grounds.judgement, m.card.skip_reason ?? "");
  for (const l of store.c.ledger_steps) texts.push(l.selection_grounds);
  for (const t of store.c.templates) texts.push(t.subject, ...t.blocks.map((b) => b.text ?? ""));
  for (const d of store.c.drafts) texts.push(d.free_line, ...d.claims.map((c) => c.claim_text));
  for (const t of store.c.owner_tasks) texts.push(t.note);
  for (const l of store.c.library) texts.push(l.lesson);
  return texts;
}

function finish(ctx, reviews, sink) {
  const { store } = ctx;
  const holdoutNeedles = ctx.holdout.flatMap((h) => [h.lead_id, h.account_alias, h.latest_event_summary]);
  const hits = holdoutNeedles.filter((n) => ctx.requests.some((r) => r.includes(n)));
  const agentText = agentTextOf(store);
  const missingStamps = artefactStamps(store);
  const scheduledOrder = store.c.sent.map((s) => s.order);
  const verdictIndex = (draftId) => store.c.verdicts.findIndex((v) => v.draft_id === draftId && v.decision === "pass");
  const stepsPlan = [
    ["S2_brain_facts", "brain.section_builder", 1], ["S6_brain_trust_facts", "brain.section_builder", 1], ["S8_analyst_explain", "analyst.explain", 1],
    ["S10_orchestrator_shortlist", "orchestrator.shortlist", 1], ["S10_orchestrator_decide", "orchestrator.decide", 1]
  ];
  void stepsPlan;
  const chainChecks = {
    holdout_leads_exist_in_store: store.c.leads.length === 0 || store.c.leads.some((l) => l.arm === "holdout"),
    holdout_absent_from_every_rendered_request: hits.length === 0,
    holdout_probe_refused_before_model: ctx.probes.every((p) => p.ok) && (ctx.probes.length > 0 || !ctx.probeApplicable),
    holdout_never_written_or_sent: [...store.c.ledger_steps, ...store.c.scheduled, ...store.c.owner_tasks, ...store.c.outcomes, ...store.c.sent].every((r) => !ctx.holdoutIds.includes(r.lead_id)),
    critic_before_send: store.c.sent.every((s) => verdictIndex(s.draft_id) >= 0),
    every_artefact_labelled_simulated_with_mission_id: missingStamps.length === 0,
    agent_text_digit_free: agentText.every((t) => !hasUnslottedDigit(t)),
    agent_text_has_no_address_or_link: agentText.every((t) => !EMAIL.test(String(t)) && !LINK.test(String(t))),
    every_runAgent_execution_proven: ctx.invocations.filter((i) => i.kind === "runAgent" && i.status !== "not_run").every((i) => i.execution_proof !== undefined && Object.values(i.execution_proof).every((v) => v === true)),
    every_run_through_runAgent: ctx.invocations.filter((i) => i.kind === "runAgent" && i.status !== "not_run").every((i) => typeof i.run_id === "string" && i.run_id.length > 0),
    mission_label_is_stable: store.c.facts.every((f) => f.mission_id === ctx.missionLabel)
  };
  void scheduledOrder;
  const failed = [];
  for (const [name, ok] of Object.entries(chainChecks)) if (!ok) failed.push(`chain.${name}`);
  for (const r of reviews) for (const [k, v] of Object.entries(r.checks)) if (v !== true) failed.push(`S16_critic_review.${r.tag}.draft.${k}`);
  const stepIds = [...new Set(ctx.invocations.map((i) => i.step))];
  const steps = STEP_ORDER.filter((s) => stepIds.includes(s)).map((step) => {
    const invs = ctx.invocations.filter((i) => i.step === step);
    const errors = invs.filter((i) => i.status === "error").length;
    const notRunN = invs.filter((i) => i.status === "not_run").length;
    const falseChecks = invs.flatMap((i) => Object.entries(i.checks).filter(([, v]) => v !== true).map(([k]) => `${[i.lead, i.suffix].filter(Boolean).join(":")}.${k}`));
    for (const f of falseChecks) failed.push(`${step}.${f}`);
    return {
      step,
      kind: invs[0].kind,
      status: errors > 0 ? "error" : notRunN > 0 ? "not_run" : "completed",
      invocations: invs.length,
      errors,
      not_run: notRunN,
      false_checks: falseChecks,
      runs: invs
    };
  });
  for (const s of STEP_ORDER) if (!stepIds.includes(s) && ["S2_brain_facts", "S6_brain_trust_facts", "S8_analyst_explain", "S10_orchestrator_shortlist", "S10_orchestrator_decide", "S13_followup_plan", "S14_messenger_template", "S14_messenger_free_line", "S16_critic_review", "S19_followup_reply", "S21_orchestrator_lesson"].includes(s)) {
    const rec = { step: s, lead: null, kind: "runAgent", call: null, run_id: null, status: "not_run", reason: "an earlier step did not produce its input", checks: {} };
    ctx.invocations.push(rec);
    steps.push({ step: s, kind: "runAgent", status: "not_run", invocations: 1, errors: 0, not_run: 1, false_checks: [], runs: [rec] });
  }
  steps.sort((a, b) => STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step));
  const errors = steps.reduce((a, s) => a + s.errors, 0);
  const notRunTotal = steps.reduce((a, s) => a + s.not_run, 0);
  const verdict = errors > 0 || failed.length > 0 ? "FAIL" : notRunTotal > 0 ? "INCOMPLETE" : "PASS";
  return {
    run_id: ctx.runId,
    mission_id: ctx.missionLabel,
    simulated: true,
    verdict,
    totals: {
      steps: steps.length,
      invocations: ctx.invocations.length,
      run_agent_invocations: ctx.invocations.filter((i) => i.kind === "runAgent" && i.status !== "not_run").length,
      errors,
      not_run: notRunTotal,
      false_checks: failed.length
    },
    failed_checks: failed,
    run_agent_calls_by_prompt: { ...ctx.counts },
    chain_checks: chainChecks,
    holdout: { in_store: ctx.holdout.length, needles_found_in_requests: hits.length, requests_scanned: ctx.requests.length },
    probes: ctx.probes,
    drafts: reviews.map((r) => ({ lead: r.tag, draft_id: r.draft.draft_id, state: r.state, reviews: r.reviews, rewrites: r.rewrites, decisions: r.decisions, checks: r.checks })),
    sink: { sent: store.c.sent.length, refused: sink.refused.length, noop: true },
    steps,
    store_counts: Object.fromEntries(Object.entries(store.c).map(([k, v]) => [k, v.length]))
  };
}
