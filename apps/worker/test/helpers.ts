import { AGENT_DEFINITIONS, placeholderPrompt, type PromptDefinition } from "@fleqi/prompts";
import { createRegistry, type LlmRequest, type RegistryConfig } from "@fleqi/llm";
import { FakeLlm, type FakeStep } from "@fleqi/llm/testing";
import { RULEBOOK_V1, rulebookPolicyView } from "@fleqi/critic-prompts";
import { err } from "../src/agents/runtime/errors.js";
import {
  FixedClock,
  InMemoryContextSource,
  InMemoryPolicyGate,
  InMemoryRunLedger,
  InMemoryToolGateway,
  InMemoryUsageSink,
  SequentialIds,
  type ContextFixture,
  type InMemoryGatewayOptions,
  type ReadFixtures
} from "../src/agents/testing/index.js";
import { promptResolver, runAgent, type RunAgentArgs, type RunOutcome, type RuntimeDeps } from "../src/agents/index.js";
import type { AgentName, PromptRef } from "@fleqi/domain";
import type { RunToken } from "../src/agents/ports/index.js";

/** TEST-ONLY fixtures. Model IDs are `fake:` labels; no real model name appears in tests or code. */

export const u = (n: number) => `aaaaaaaa-0000-4000-8000-${n.toString().padStart(12, "0")}`;
export const hex = (c: string) => c.repeat(64);

export const WS = "11111111-1111-4111-8111-111111111111";
export const SRC1 = u(1);
export const chunk = (n: number) => u(100 + n);
export const Q = hex("a");
export const F1 = u(201);
export const F2 = u(202);
export const F3 = u(203);
export const M1 = u(301);
export const LEAD1 = u(401);
export const HOLDOUT_LEAD = u(402);
export const R1 = u(501);
export const TV1 = u(601);
export const EC1 = u(701);
export const FV1 = u(801);
export const D1 = u(901);

/** Fake registry: aliases map to `fake:<alias>`, which is what FakeLlm reports as served. */
export function fakeRegistryConfig(overrides: Partial<Record<"critic" | "critic-strong", { modelId: string }>> = {}): RegistryConfig {
  const price = { inputPerMTok: 0, outputPerMTok: 0, cacheReadMultiplier: 0 };
  return {
    models: {
      "fake:strong": { rank: 3, price },
      "fake:mid": { rank: 2, price },
      "fake:small": { rank: 1, price },
      "fake:critic": { rank: 2, price },
      "fake:critic-strong": { rank: 3, price },
      "fake:other-strong": { rank: 3, price },
      "fake:weak-critic": { rank: 1, price }
    },
    aliases: {
      strong: { modelId: "fake:strong", defaultEffort: "high" },
      mid: { modelId: "fake:mid", defaultEffort: "medium" },
      small: { modelId: "fake:small", defaultEffort: "low" },
      critic: { modelId: overrides.critic?.modelId ?? "fake:critic", defaultEffort: "medium" },
      "critic-strong": { modelId: overrides["critic-strong"]?.modelId ?? "fake:critic-strong", defaultEffort: "medium" }
    }
  };
}

export const CRITIC_PLACEHOLDER: PromptDefinition = placeholderPrompt({
  id: "critic.review",
  owner: "critic",
  alias: "critic-strong",
  effort: "medium",
  maxTokens: 1024,
  toolLoop: null
});

export const ref = (id: string): PromptRef => `${id}@0.1.0` as PromptRef;

const page = <T>(items: T[]) => ({ items, total: items.length, next_cursor: null });

export function defaultReads(): ReadFixtures {
  return {
    search_sources: () =>
      page(
        Array.from({ length: 7 }, (_, i) => ({
          source_document_id: SRC1,
          chunk_id: chunk(i + 1),
          excerpt: `Acme exports invoices to accounting tools, passage ${String.fromCharCode(97 + i)}.`,
          is_third_party: false,
          simulated: true
        }))
      ),
    run_saved_query: () => ({
      query_id: Q,
      manifest_hash: hex("b"),
      metric_contract_version: "mc-1",
      source_as_of: "2026-11-26T00:00:00Z",
      columns: [
        { name: "step", type: "text" },
        { name: "rate", type: "numeric" }
      ],
      rows: [
        { step: "connect", rate: 0.4 },
        { step: "invite", rate: 0.2 }
      ],
      total_rows: 2,
      result_hash: hex("c"),
      simulated: true
    }),
    get_ranked_findings: () =>
      page(
        [F1, F2, F3].map((finding_id, i) => ({
          finding_id,
          diagnostic_id: "C01",
          rank: i + 1,
          title: `Accounts stall at step ${["connect", "invite", "export"][i]}`,
          conversion_state: "new",
          segment_id: "seg-smb",
          simulated: true
        }))
      ),
    get_measurability: (input) => ({
      finding_id: input.finding_id,
      eligible_accounts: 120,
      baseline_p0: 0.2,
      provable_lift_points: 5,
      runs_needed: 2,
      forecast_bands: [{ forecast_band_id: "band-low", low_points: 1, high_points: 3, basis: "code band" }]
    }),
    get_library: () => page([]),
    get_offer_menu: () => ({
      plays: [{ play_id: "activation-nudge", name: "Activation nudge", conversion_states: ["new"], requires_offer: false }],
      offers: []
    }),
    get_mission_result: (input) => ({
      mission_id: input.mission_id,
      label: "directional",
      stage: "final",
      forecast_band_id: "band-low",
      forecast_hit: true
    }),
    get_mission_status: () => ({ missions: [{ mission_id: M1, type: "execute", status: "measured", play_id: "activation-nudge" }] }),
    get_ledger_totals: (input) => ({ mission_id: input.mission_id, planned: 1, active: 1, waiting: 0, handed_off: 0, closed: 0 }),
    get_verdict_totals: () => ({ passed: 1, revised: 0, blocked: 0, by_rule: {} }),
    get_lead: () =>
      page([
        { lead_id: LEAD1, account_alias: "acct-one", tier: "B", conversion_state: "new", latest_event_summary: "Signed up" },
        { lead_id: HOLDOUT_LEAD, account_alias: "holdout-acct", tier: "B", conversion_state: "new", latest_event_summary: "Signed up" }
      ]),
    read_reply: (input) =>
      input.lead_id === LEAD1
        ? { reply_id: R1, lead_id: LEAD1, received_at: "2026-11-26T10:00:00Z", body: "Can you help me connect my ledger?", thread_summary: null }
        : { error: err("E_STATE_CONFLICT", "no reply", "nothing read", "fixture") },
    get_blockers: () => ({ blockers: [{ objection_key: "setup-time", label: "Setup takes time" }] }),
    get_template: () => ({
      template_version_id: TV1,
      subject: "Your setup",
      blocks: [{ kind: "fixed", text: "Hi there" }, { kind: "free_line" }]
    }),
    get_evidence_card: () => ({
      evidence_card_id: EC1,
      finding_id: F1,
      query_id: Q,
      stalled_step: "connect",
      slots: [{ slot_id: "stalled_rate", source: { kind: "query_cell", query_id: Q, row: 0, column: "rate" } }]
    }),
    get_facts: (input) =>
      page(
        input.section === "proof"
          ? []
          : [{ fact_version_id: FV1, section: "facts", statement: "Acme exports invoices", is_trust: false, proof_permission_ref: null }]
      ),
    get_draft: () => ({
      draft_id: D1,
      review_round: 1,
      subject: "Your setup",
      body: "Hi there",
      footer: "Acme Ltd, 1 Main St",
      free_line: "You paused at the connect step; this guide shows the next move."
    }),
    get_claim_ledger: () => ({
      entries: [{ claim_text: "Acme exports invoices", source: { kind: "fact", fact_version_id: FV1, statement: "Acme exports invoices" } }]
    }),
    get_policy: () => rulebookPolicyView(RULEBOOK_V1)
  };
}

export function codeStageData(overrides: Record<string, unknown> = {}): unknown {
  return {
    claim_ledger: [
      {
        claim_text: "Acme exports invoices",
        source: { kind: "fact", fact_version_id: FV1, statement: "Acme exports invoices", confirmed: true, is_trust: false }
      }
    ],
    confirmed_fact_version_ids: [FV1],
    active_query_ids: [Q],
    trust_fact_phrases: [],
    billing: null,
    sender: { name: "Acme Ltd", postal_address: "1 Main St" },
    unsubscribe: { link_present: true, list_unsubscribe_post: true },
    evidence_tokens: ["connect"],
    ...overrides
  };
}

/** The founder-confirmed card as the context source supplies it (ConfirmedCardContextSchema). */
export const CONFIRMED_CARD = {
  play_id: "activation-nudge",
  offer_id: null,
  steps: [{ step_id: "step-1", purpose: "Point the account to its next setup step." }],
  stop_rule_ids: ["stop-on-reply"]
};

export function defaultContext(): Record<string, ContextFixture> {
  return {
    section_current_version: () => ({ text: "No confirmed facts yet for this section." }),
    metric_contract: () => ({ text: "Metric activation rate, contract version one." }),
    findings_to_merge: () => ({ text: JSON.stringify([F1, F2]), ids: { finding_ids: [F1, F2] } }),
    confirmed_metric_contract: () => ({ text: "Confirmed metric activation-rate.", ids: { metric_ids: ["activation-rate"] } }),
    mission_card: () => ({ text: "Mission card for activation nudge.", ids: { segment_ids: ["seg-smb"], play_ids: ["activation-nudge"] } }),
    confirmed_card: () => ({
      text: "confirmed card",
      data: CONFIRMED_CARD
    }),
    revision_request: (request) => ({
      text: "revision verdict",
      data: {
        draft_id: D1,
        review_round: Number(request.refs.review_round ?? "1"),
        rule_id: "ethics.manipulative_tone",
        offending_span: { start: 4, end: 20 },
        draft_text: "You must act now, before your setup window closes."
      }
    }),
    critic_code_stage: () => ({ text: "code stage facts", data: codeStageData() })
  };
}

export interface Harness {
  deps: RuntimeDeps;
  llm: FakeLlm;
  gateway: InMemoryToolGateway;
  ledger: InMemoryRunLedger;
  policy: InMemoryPolicyGate;
  usage: InMemoryUsageSink;
  context: InMemoryContextSource;
  ids: SequentialIds;
  run(args: Partial<RunAgentArgs> & { promptId: string; inputs: unknown; agent: AgentName; token?: RunToken }): Promise<RunOutcome>;
}

export function harness(
  options: {
    steps?: FakeStep[];
    countTokens?: (req: LlmRequest) => number;
    registry?: RegistryConfig;
    gateway?: Omit<InMemoryGatewayOptions, "ids" | "clock">;
    reads?: Partial<ReadFixtures>;
    context?: Record<string, ContextFixture>;
    live?: boolean;
  } = {}
): Harness {
  const ids = new SequentialIds("bbbbbbbb");
  const clock = new FixedClock();
  const llm = new FakeLlm(options.steps ?? [], options.countTokens === undefined ? {} : { countTokens: options.countTokens });
  const gateway = new InMemoryToolGateway({
    ids,
    clock,
    ...options.gateway,
    reads: { ...defaultReads(), ...options.reads },
    holdoutLeadIds: options.gateway?.holdoutLeadIds ?? [HOLDOUT_LEAD]
  });
  const ledger = new InMemoryRunLedger();
  const policy = new InMemoryPolicyGate();
  const usage = new InMemoryUsageSink();
  const context = new InMemoryContextSource({ ...defaultContext(), ...options.context });
  const deps: RuntimeDeps = {
    llm,
    registry: createRegistry(options.registry ?? fakeRegistryConfig()),
    gateway,
    ledger,
    policy,
    usage,
    context,
    clock,
    ids,
    prompts: promptResolver([CRITIC_PLACEHOLDER]),
    buildId: "test-build",
    live: options.live ?? false,
    batchPoll: { intervalMs: 10, maxPolls: 3 }
  };
  return {
    deps,
    llm,
    gateway,
    ledger,
    policy,
    usage,
    context,
    ids,
    run: (args) =>
      runAgent(
        {
          definition: AGENT_DEFINITIONS[args.agent],
          promptRef: ref(args.promptId),
          trigger: args.trigger ?? { kind: "event", ref: "test" },
          token: args.token ?? gateway.mint({ agent: args.agent, mission_id: M1 }),
          inputs: args.inputs,
          mode: args.mode ?? "realtime",
          simulated: args.simulated ?? true
        },
        deps
      )
  };
}

/* ------------------------------------------------------------ valid outputs */

export const VALID = {
  "brain.section_builder": {
    proposals: [
      {
        section: "facts",
        kind: "fact",
        statement: "Acme exports invoices to accounting tools",
        citations: [{ source_document_id: SRC1, chunk_id: chunk(1), quote_start: 0, quote_end: 20 }],
        from_third_party_text: false
      }
    ]
  },
  "analyst.explain": {
    diagnostic_id: "C01",
    explanation: "{{n:rate}} of new accounts stop at the connect step",
    slots: [{ slot_id: "rate", source: { kind: "query_cell", query_id: Q, row: 0, column: "rate" } }],
    evidence_card: {
      stalled_step: "connect",
      slots: [{ slot_id: "rate", source: { kind: "query_cell", query_id: Q, row: 0, column: "rate" } }]
    }
  },
  "analyst.merge": {
    merged_finding_ids: [F1, F2],
    explanation: "Both findings describe the connect step; {{n:rate}} stop there",
    slots: [{ slot_id: "rate", source: { kind: "query_cell", query_id: Q, row: 0, column: "rate" } }]
  },
  "orchestrator.shortlist": { shortlisted_finding_ids: [F1, F2], grounds: "Both findings are measurable and recent" },
  "orchestrator.decide": {
    type: "execute",
    finding_id: F1,
    hypothesis: "A nudge at the connect step lifts activation",
    conversion_state: "new",
    play_id: "activation-nudge",
    offer_id: null,
    metric_id: "activation-rate",
    segment_id: "seg-smb",
    forecast_band_id: "band-low",
    plan: { runs_planned: 2 },
    skip_reason: null,
    grounds: { judgement: "Top ranked and measurable", receipt_ids: [] as string[] }
  },
  "orchestrator.lesson": {
    mission_id: M1,
    lesson: "Nudges at the connect step help small teams",
    play_id: "activation-nudge",
    segment_id: "seg-smb"
  },
  "followup.plan": {
    plans: [
      {
        lead_id: LEAD1,
        play_id: "activation-nudge",
        offer_id: null,
        next_step_id: "step-1",
        stop_rule_ids: ["stop-on-reply"],
        selection_grounds: "Lead stalled at the connect step"
      }
    ]
  },
  "followup.reply": {
    reply_id: R1,
    category: "question",
    disposition: { kind: "handoff", owner_task_kind: "question", note: "Lead asks for help connecting the ledger" },
    objection_keys: ["setup-time"]
  },
  "messenger.template": {
    play_id: "activation-nudge",
    step_id: "step-1",
    subject: "Your setup",
    blocks: [{ kind: "fixed", text: "Hi there" }, { kind: "free_line" }]
  },
  "messenger.free_line": {
    free_line: "You paused at the connect step",
    claims: [{ claim_text: "Acme exports invoices", fact_version_id: FV1 }]
  },
  "critic.review": {
    draft_id: D1,
    review_round: 1,
    decision: "revise",
    rule_id: "ethics.manipulative_tone",
    offending_span: { start: 0, end: 5 },
    reason: "The opening leans on urgency"
  }
} as const;

export const INPUTS = {
  "brain.section_builder": { agent: "buyer_brain", inputs: { section: "facts", query: "product facts" } },
  "analyst.explain": { agent: "conversion_analyst", inputs: { diagnostic_id: "C01", query_id: Q } },
  "analyst.merge": { agent: "conversion_analyst", inputs: { diagnostic_id: "C01", query_id: Q, finding_ids: [F1, F2] } },
  "orchestrator.shortlist": { agent: "conversion_orchestrator", inputs: {} },
  "orchestrator.decide": { agent: "conversion_orchestrator", inputs: { shortlisted_finding_ids: [F1, F2] } },
  "orchestrator.lesson": { agent: "conversion_orchestrator", inputs: { mission_id: M1 } },
  "followup.plan": { agent: "lead_followup", inputs: { mission_id: M1, lead_id: LEAD1 } },
  "followup.reply": { agent: "lead_followup", inputs: { mission_id: M1, lead_id: LEAD1, reply_id: R1 } },
  "messenger.template": { agent: "conversion_messenger", inputs: { play_id: "activation-nudge", step_id: "step-1", evidence_card_id: EC1 } },
  "messenger.free_line": {
    agent: "conversion_messenger",
    inputs: {
      draft_id: D1,
      play_id: "activation-nudge",
      step_id: "step-1",
      evidence_card_id: EC1,
      account_tier: "B",
      has_offer_price_or_trust_slot: false
    }
  },
  "critic.review": {
    agent: "critic",
    inputs: {
      draft_id: D1,
      evidence_card_id: EC1,
      writer_alias: "small",
      writer_model_id: "fake:small",
      is_template: false,
      has_trust_pricing_or_credit_claim: false,
      account_tier: "B"
    }
  }
} as const satisfies Record<keyof typeof VALID, { agent: AgentName; inputs: unknown }>;

export type PromptKey = keyof typeof VALID;
export const PROMPT_KEYS = Object.keys(VALID) as PromptKey[];

export function stepNames(h: Harness, outcome: RunOutcome): string[] {
  return h.ledger.stepNames(outcome.run_id);
}

/** The first receipt_id a request shows (a context block or a tool result): the card cites it. */
export function firstReceipt(req: LlmRequest): string {
  const text = JSON.stringify([req.system, req.messages]);
  return /receipt_id\\*"\s*:\s*\\*"([0-9a-f-]{36})/.exec(text)?.[1] ?? "";
}

/** A valid decide output that cites the first receipt visible in the request. */
export function decideStep(over: Record<string, unknown> = {}): FakeStep {
  return (req) => ({
    json: { ...VALID["orchestrator.decide"], ...over, grounds: { judgement: "Top ranked and measurable", receipt_ids: [firstReceipt(req)] } }
  });
}

/** The scripted step that makes the prompt's valid output (decide cites a receipt). */
export function stepFor(key: PromptKey): FakeStep {
  return key === "orchestrator.decide" ? decideStep() : { json: VALID[key] };
}