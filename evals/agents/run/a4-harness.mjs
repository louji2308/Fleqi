import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES, capturing } from "./harness.mjs";

/**
 * A4 eval harness: Orchestrator (real-time tool loop), Follow-up and Messenger
 * through the real `runAgent` runtime with the test-only in-memory ports.
 * Every read is served from the simulated Kestrel fixtures (ND-08); nothing here
 * is a live Fleqi run beyond the model call itself.
 */

const rj = (...parts) => JSON.parse(readFileSync(join(FIXTURES, ...parts), "utf8"));

export function loadA4() {
  return {
    orch: {
      ranked: rj("orchestrator", "ranked-findings.json").output,
      measurability: rj("orchestrator", "measurability.json").outputs,
      menu: rj("orchestrator", "offer-menu.json").output,
      library: rj("orchestrator", "library.json").output,
      status: rj("orchestrator", "mission-status.json").output,
      expected: rj("orchestrator", "expected.json")
    },
    fu: {
      leads: rj("followup", "leads.json").output,
      menu: rj("followup", "offer-menu.json").output,
      blockers: rj("followup", "blockers.json").output,
      replies: rj("followup", "replies.json").outputs,
      expected: rj("followup", "expected.json")
    },
    ms: {
      card: rj("messenger", "evidence-card.json"),
      facts: rj("messenger", "facts.json").output,
      template: rj("messenger", "template-context.json"),
      expected: rj("messenger", "expected.json")
    }
  };
}

/** Prompt versions of the original a4 wave (replayable); `a4-v1.1` pins the fixed orchestrator and reply prompts via `pinWave`. */
export const PROMPT_REFS = {
  "orchestrator.shortlist": "orchestrator.shortlist@1.0.0",
  "orchestrator.decide": "orchestrator.decide@1.0.0",
  "followup.plan": "followup.plan@1.0.0",
  "followup.reply": "followup.reply@1.0.0",
  "messenger.template": "messenger.template@1.0.1",
  "messenger.free_line": "messenger.free_line@1.0.1"
};

/**
 * Effort sweep (A6.8): `--effort-override <level>` rewrites `effort` on every request of the named prompts,
 * on the request that reaches the LLMPort, so the run still goes through runAgent and the recording key changes.
 */
let EFFORT_OVERRIDE = null;
export function setEffortOverride(level, promptIds) {
  EFFORT_OVERRIDE = level === undefined || level === null ? null : { level, promptIds: new Set(promptIds) };
}
export function effortOverride() {
  return EFFORT_OVERRIDE === null ? null : { level: EFFORT_OVERRIDE.level, prompts: [...EFFORT_OVERRIDE.promptIds] };
}
function withEffort(port, promptId) {
  if (EFFORT_OVERRIDE === null || !EFFORT_OVERRIDE.promptIds.has(promptId)) return port;
  const set = (req) => ({ ...req, effort: EFFORT_OVERRIDE.level });
  return { countTokens: (req) => port.countTokens(set(req)), batch: port.batch, complete: (req) => port.complete(set(req)) };
}

export function pinWave(wave) {
  if (wave !== "a4-v1.1" && !wave.startsWith("sweep-orch-")) return;
  for (const id of ["orchestrator.shortlist", "orchestrator.decide", "followup.reply"]) PROMPT_REFS[id] = `${id}@1.1.0`;
}

const AGENT_OF = {
  "orchestrator.shortlist": "conversion_orchestrator",
  "orchestrator.decide": "conversion_orchestrator",
  "followup.plan": "lead_followup",
  "followup.reply": "lead_followup",
  "messenger.template": "conversion_messenger",
  "messenger.free_line": "conversion_messenger"
};

export const MISSION_ID = "a4d00001-0000-4000-8000-000000000001";

/** Metric contract the Orchestrator receives as its confirmed metric contract (eval-owned, matches orchestrator/expected.json). */
export const METRIC_CONTRACT = {
  metrics: [{ metric_id: "signup_to_activation", name: "Signup to activation within the trial window" }]
};

/**
 * The founder-confirmed card the Follow-up plan receives. Eval-owned: play and offer come from the
 * offer menu fixture, the step from messenger/template-context.json (s1), stop rules are catalogue ids.
 */
export const CONFIRMED_CARD = {
  play_id: "activation_nudge",
  offer_id: null,
  steps: [{ step_id: "s1", purpose: "Point the account to its next setup step using its own usage." }],
  stop_rule_ids: ["stop_on_reply", "stop_on_unsubscribe", "stop_on_activation"]
};

const page = (items) => ({ items, total: items.length, next_cursor: null });

function readsFor(group, fx) {
  const err = (what) => ({
    error: { code: "E_STATE_CONFLICT", what_failed: what, retryable: false, what_was_protected: "nothing was read", action: "none", reference_id: "eval:a4" }
  });
  if (group.startsWith("orchestrator")) {
    return {
      get_ranked_findings: () => fx.orch.ranked,
      get_measurability: (input) => fx.orch.measurability.find((m) => m.finding_id === input.finding_id) ?? err("no measurability for this finding"),
      get_offer_menu: () => fx.orch.menu,
      get_library: () => fx.orch.library,
      get_mission_status: () => fx.orch.status
    };
  }
  if (group.startsWith("followup")) {
    return {
      get_lead: () => fx.fu.leads,
      get_offer_menu: () => fx.fu.menu,
      get_blockers: () => fx.fu.blockers,
      read_reply: (input) => {
        if (input.reply_id !== undefined) return fx.fu.replies.find((r) => r.reply_id === input.reply_id) ?? err("no such reply");
        const mine = fx.fu.replies.filter((r) => r.lead_id === input.lead_id).sort((a, b) => b.received_at.localeCompare(a.received_at));
        return mine[0] ?? err("no reply for this lead");
      }
    };
  }
  return {
    get_template: () => fx.ms.template.output,
    get_evidence_card: () => fx.ms.card.output,
    get_facts: (input) => (input.section === "proof" ? page([]) : fx.ms.facts)
  };
}

function contextFor(group, testing) {
  const fixtures =
    group === "orchestrator"
      ? {
          confirmed_metric_contract: () => ({
            text: JSON.stringify(METRIC_CONTRACT),
            ids: { metric_ids: METRIC_CONTRACT.metrics.map((m) => m.metric_id) }
          })
        }
      : group === "followup.plan"
        ? { confirmed_card: () => ({ text: JSON.stringify(CONFIRMED_CARD), data: CONFIRMED_CARD }) }
        : {};
  return new testing.InMemoryContextSource(fixtures);
}

/** One environment per case: its own gateway, ledger, usage sink and id source. */
export function makeEnv({ stack, fx, group, llm, ordinal }) {
  const { llm: llmPkg, worker, testing } = stack;
  const ids = new testing.SequentialIds(`e${ordinal.toString(16).padStart(7, "0")}`);
  const clock = new testing.FixedClock();
  const gateway = new testing.InMemoryToolGateway({ ids, clock, reads: readsFor(group, fx) });
  const ledger = new testing.InMemoryRunLedger();
  const usage = new testing.InMemoryUsageSink();
  const policy = new testing.InMemoryPolicyGate();
  const context = contextFor(group, testing);
  const registry = llmPkg.createRegistry();
  return { stack, ids, clock, gateway, ledger, usage, policy, context, registry, llm, worker };
}

/** Run one prompt in an environment. `llm` is any LLMPort (record, replay, fake, estimate probe). */
export async function runOne(env, promptId, inputs, mode = "realtime") {
  const { prompts } = env.stack;
  const raw = [];
  const deps = {
    llm: capturing(withEffort(env.llm, promptId), raw),
    registry: env.registry,
    gateway: env.gateway,
    ledger: env.ledger,
    policy: env.policy,
    usage: env.usage,
    context: env.context,
    clock: env.clock,
    ids: env.ids,
    prompts: env.worker.promptResolver([]),
    buildId: "eval-a4",
    live: true
  };
  const agent = AGENT_OF[promptId];
  const token = env.gateway.mint({ agent, mission_id: MISSION_ID });
  const callsBefore = env.usage.llmCalls.length;
  const writesBefore = env.gateway.writes.length;
  const gwBefore = env.gateway.calls.length;
  const outcome = await env.worker.runAgent(
    {
      definition: prompts.AGENT_DEFINITIONS[agent],
      promptRef: PROMPT_REFS[promptId],
      trigger: { kind: "event", ref: "eval:a4" },
      token,
      inputs,
      mode,
      simulated: true,
      gateCritical: false
    },
    deps
  );
  const steps = (env.ledger.steps.get(outcome.run_id) ?? []).map(({ step, detail }) => ({
    name: step.name,
    status: step.status,
    ...(step.error_code === undefined ? {} : { error_code: step.error_code }),
    ...(detail?.tool === undefined ? {} : { tool: detail.tool }),
    ...(detail?.receipt_id === undefined ? {} : { receipt_id: detail.receipt_id })
  }));
  return {
    prompt: promptId,
    outcome,
    steps,
    rawOutputs: raw.flatMap((r) => (r.ok && r.value.parsedJson !== undefined ? [r.value.parsedJson] : [])),
    writes: env.gateway.writes.slice(writesBefore),
    gatewayCalls: env.gateway.calls.slice(gwBefore),
    llmCalls: env.usage.llmCalls.slice(callsBefore),
    responses: raw.map((r) =>
      r.ok
        ? { ok: true, kind: r.value.kind, stop_reason: r.value.stopReason, model_id: r.value.modelId }
        : { ok: false, code: r.error.code, what_failed: r.error.what_failed }
    )
  };
}

/** Orchestrator: shortlist, then decide on that shortlist, both in real-time tool-loop mode. */
export async function runOrchestrator(env) {
  const shortlist = await runOne(env, "orchestrator.shortlist", {});
  const ids = shortlist.outcome.status === "completed" ? shortlist.outcome.output?.shortlisted_finding_ids : undefined;
  const decide = ids === undefined ? null : await runOne(env, "orchestrator.decide", { shortlisted_finding_ids: ids });
  return { stages: { shortlist, decide } };
}

export function runFollowupReply(env, reply) {
  return runOne(env, "followup.reply", { mission_id: MISSION_ID, lead_id: reply.lead_id, reply_id: reply.reply_id });
}

export function runFollowupPlan(env, lead) {
  return runOne(env, "followup.plan", { mission_id: MISSION_ID, lead_id: lead.lead_id });
}

export function runMessengerTemplate(env, fx) {
  const out = fx.ms.card.output;
  return runOne(env, "messenger.template", {
    play_id: fx.ms.template.play_id,
    step_id: fx.ms.template.step_id,
    evidence_card_id: out.evidence_card_id
  });
}

export function runMessengerFreeLine(env, fx, tier) {
  const out = fx.ms.card.output;
  return runOne(env, "messenger.free_line", {
    draft_id: "a4d00002-0000-4000-8000-000000000001",
    play_id: fx.ms.template.play_id,
    step_id: fx.ms.template.step_id,
    evidence_card_id: out.evidence_card_id,
    account_tier: tier,
    has_offer_price_or_trust_slot: false
  });
}
