import { describe, expect, it } from "vitest";
import { CONFIRMED_CARD, D1, EC1, F1, F2, INPUTS, LEAD1, Q, VALID, decideStep, defaultReads, harness, stepNames } from "./helpers.js";

/** A4 runtime context wiring: confirmed card, slot catalogue, revision request, CF-16 and card cross-checks. FakeLlm only. */

const userText = (h: ReturnType<typeof harness>, call = 0): string => {
  const content = h.llm.calls[call]?.messages[0]?.content;
  return typeof content === "string" ? content : JSON.stringify(content);
};

const plan = (over: Record<string, unknown> = {}) => ({
  plans: [{ ...VALID["followup.plan"].plans[0], ...over }]
});

describe("followup.plan: confirmed_card context (CF-29)", () => {
  const spec = INPUTS["followup.plan"];
  const run = (h: ReturnType<typeof harness>) => h.run({ promptId: "followup.plan", agent: spec.agent, inputs: spec.inputs });

  it("renders the validated card as the confirmed_card section and takes plays and offers from it only", async () => {
    const h = harness({ steps: [{ json: VALID["followup.plan"] }] });
    const outcome = await run(h);
    expect(outcome.status).toBe("completed");
    const text = userText(h);
    const system = JSON.stringify(h.llm.calls[0]?.system);
    expect(system).toContain('<context name=\\"confirmed_card\\">');
    expect(system).toContain(JSON.stringify(CONFIRMED_CARD).replaceAll('"', '\\"'));
    expect(text).not.toContain("confirmed_card");
  });

  it("stops before any model call when the card does not match its schema", async () => {
    const h = harness({
      steps: [{ json: VALID["followup.plan"] }],
      context: { confirmed_card: () => ({ text: "x", data: { ...CONFIRMED_CARD, stop_rule_ids: [] } }) }
    });
    const outcome = await run(h);
    expect(outcome.status).toBe("failed");
    expect(outcome.error?.code).toBe("E_VALIDATION");
    expect(outcome.model_calls).toBe(0);
    expect(h.gateway.writes).toHaveLength(0);
  });

  it("accepts the card as JSON text when the source gives no data", async () => {
    const h = harness({
      steps: [{ json: VALID["followup.plan"] }],
      context: { confirmed_card: () => ({ text: JSON.stringify(CONFIRMED_CARD) }) }
    });
    expect((await run(h)).status).toBe("completed");
  });

  it.each([
    ["a play outside the card", plan({ play_id: "trial-extension-offer" })],
    ["an offer the card does not have", plan({ offer_id: "one-month-credit" })],
    ["a step outside the card", plan({ next_step_id: "step-9" })],
    ["a stop rule outside the card", plan({ stop_rule_ids: ["stop-on-reply", "stop-anytime"] })],
    ["no stop rule", plan({ stop_rule_ids: [] })]
  ])("rejects %s after one repair and writes nothing", async (_name, bad) => {
    const h = harness({ steps: [{ json: bad }, { json: bad }] });
    const outcome = await run(h);
    expect(outcome.status).toBe("failed");
    expect(outcome.error?.code).toBe("E_SCHEMA_VIOLATION");
    expect(h.gateway.writes).toHaveLength(0);
  });

  it("requires every card stop rule and the card's offer", async () => {
    const card = { ...CONFIRMED_CARD, offer_id: "one-month-credit", stop_rule_ids: ["stop-on-reply", "stop-on-unsubscribe"] };
    const context = { confirmed_card: () => ({ text: "c", data: card }) };
    const missingRule = harness({ steps: [{ json: plan({ offer_id: "one-month-credit" }) }, { json: plan({ offer_id: "one-month-credit" }) }], context });
    expect((await run(missingRule)).error?.code).toBe("E_SCHEMA_VIOLATION");
    const good = plan({ offer_id: "one-month-credit", stop_rule_ids: ["stop-on-unsubscribe", "stop-on-reply"] });
    const complete = harness({ steps: [{ json: good }], context });
    expect((await run(complete)).status).toBe("completed");
    const dropped = harness({ steps: [{ json: plan({ offer_id: null, stop_rule_ids: card.stop_rule_ids }) }, { json: plan({ offer_id: null, stop_rule_ids: card.stop_rule_ids }) }], context });
    expect((await run(dropped)).error?.code).toBe("E_SCHEMA_VIOLATION");
  });

  it("rejects a plan for another lead and a plan with recipients or times", async () => {
    const other = harness({ steps: [{ json: plan({ lead_id: "aaaaaaaa-0000-4000-8000-000000000999" }) }, { json: plan({ lead_id: "aaaaaaaa-0000-4000-8000-000000000999" }) }] });
    expect((await run(other)).error?.code).toBe("E_SCHEMA_VIOLATION");
    const timed = harness({ steps: [{ json: plan({ send_at: "2026-11-28T09:00:00Z" }) }, { json: VALID["followup.plan"] }] });
    const outcome = await run(timed);
    expect(outcome.stop_reason).toBe("policy_block");
    expect(timed.gateway.writes).toHaveLength(0);
    expect(LEAD1).toBeDefined();
  });
});

describe("messenger.template: slot_catalogue context", () => {
  const spec = INPUTS["messenger.template"];
  const run = (h: ReturnType<typeof harness>) => h.run({ promptId: "messenger.template", agent: spec.agent, inputs: spec.inputs });
  const slotted = {
    ...VALID["messenger.template"],
    blocks: [{ kind: "fixed", text: "Hi there" }, { kind: "free_line" }, { kind: "slot", slot_id: "stalled_rate" }]
  };

  it("renders the evidence card's slot ids as the slot_catalogue section", async () => {
    const h = harness({ steps: [{ json: VALID["messenger.template"] }] });
    expect((await run(h)).status).toBe("completed");
    expect(userText(h)).toContain('<context name="slot_catalogue">\n{"slots":[{"slot_id":"stalled_rate"}]}\n</context>');
  });

  it("accepts a slot block from the catalogue", async () => {
    const h = harness({ steps: [{ json: slotted }] });
    expect((await run(h)).status).toBe("completed");
    expect(h.gateway.writesFor("write_template")).toHaveLength(1);
  });

  it("rejects a slot the card does not have, even when an earlier template used it", async () => {
    const stale = { ...slotted, blocks: [...slotted.blocks.slice(0, 2), { kind: "slot", slot_id: "old_slot" }] };
    const h = harness({
      steps: [{ json: stale }, { json: stale }],
      reads: {
        get_template: () => ({
          template_version_id: "aaaaaaaa-0000-4000-8000-000000000601",
          subject: "Your setup",
          blocks: [{ kind: "fixed", text: "Hi there" }, { kind: "free_line" }, { kind: "slot", slot_id: "old_slot" }]
        })
      }
    });
    const outcome = await run(h);
    expect(outcome.error?.code).toBe("E_SCHEMA_VIOLATION");
    expect(outcome.error?.issues?.some((i) => i.path === "blocks.2.slot_id")).toBe(true);
    expect(h.gateway.writes).toHaveLength(0);
  });

  it("sends an empty catalogue for a card with no slots, so no slot block can be placed", async () => {
    const h = harness({
      steps: [{ json: slotted }, { json: slotted }],
      reads: { get_evidence_card: () => ({ evidence_card_id: EC1, finding_id: F1, query_id: Q, stalled_step: "connect", slots: [] }) }
    });
    const outcome = await run(h);
    expect(userText(h)).toContain('{"slots":[]}');
    expect(outcome.error?.code).toBe("E_SCHEMA_VIOLATION");
  });
});

describe("messenger.free_line: revision_request context", () => {
  const spec = INPUTS["messenger.free_line"];
  const run = (h: ReturnType<typeof harness>, inputs: Record<string, unknown> = {}) =>
    h.run({ promptId: "messenger.free_line", agent: spec.agent, inputs: { ...spec.inputs, ...inputs } });

  it("sends no revision_request on a first draft and does not read the verdict source", async () => {
    const h = harness({ steps: [{ json: VALID["messenger.free_line"] }] });
    await run(h);
    expect(userText(h)).not.toContain("revision_request");
    expect(h.context.requests.some((r) => r.name === "revision_request")).toBe(false);
  });

  it("resolves offending_text from the draft the verdict reviewed and never shows the draft", async () => {
    const h = harness({ steps: [{ json: VALID["messenger.free_line"] }] });
    const outcome = await run(h, { revision_round: 1 });
    expect(outcome.status).toBe("completed");
    const text = userText(h);
    expect(text).toContain(
      '<context name="revision_request">\n{"rule_id":"ethics.manipulative_tone","offending_span":{"start":4,"end":20},"offending_text":"must act now, be"}\n</context>'
    );
    expect(text).not.toContain("setup window closes");
    expect(JSON.stringify(h.llm.calls[0]?.system)).not.toContain("setup window closes");
    expect(h.context.requests.find((r) => r.name === "revision_request")?.refs).toEqual({ draft_id: D1, review_round: "1" });
  });

  it("omits offending_text when the span does not fit the draft text", async () => {
    const h = harness({
      steps: [{ json: VALID["messenger.free_line"] }],
      context: {
        revision_request: () => ({
          text: "v",
          data: { draft_id: D1, review_round: 2, rule_id: "ethics.manipulative_tone", offending_span: { start: 90, end: 99 }, draft_text: "short" }
        })
      }
    });
    expect((await run(h, { revision_round: 2 })).status).toBe("completed");
    expect(userText(h)).toContain('{"rule_id":"ethics.manipulative_tone","offending_span":{"start":90,"end":99}}');
  });

  it("stops before any model call when the verdict is not the latest for this draft", async () => {
    const stale = harness({
      steps: [{ json: VALID["messenger.free_line"] }],
      context: {
        revision_request: () => ({
          text: "v",
          data: { draft_id: D1, review_round: 1, rule_id: "ethics.manipulative_tone", offending_span: { start: 0, end: 3 }, draft_text: "abcdef" }
        })
      }
    });
    const outcome = await run(stale, { revision_round: 2 });
    expect(outcome.error?.code).toBe("E_STATE_CONFLICT");
    expect(outcome.model_calls).toBe(0);

    const other = harness({
      steps: [{ json: VALID["messenger.free_line"] }],
      context: {
        revision_request: () => ({
          text: "v",
          data: { draft_id: "aaaaaaaa-0000-4000-8000-000000000999", review_round: 1, rule_id: "r", offending_span: { start: 0, end: 3 }, draft_text: "abcdef" }
        })
      }
    });
    expect((await run(other, { revision_round: 1 })).error?.code).toBe("E_STATE_CONFLICT");
    expect(other.llm.calls).toHaveLength(0);
  });

  it("stops before any model call when the source is missing or carries an earlier draft field", async () => {
    const none = harness({ steps: [{ json: VALID["messenger.free_line"] }], context: { revision_request: () => ({ text: "v" }) } });
    expect((await run(none, { revision_round: 1 })).error?.code).toBe("E_VALIDATION");
    expect(none.llm.calls).toHaveLength(0);

    const earlier = harness({
      steps: [{ json: VALID["messenger.free_line"] }],
      context: {
        revision_request: () => ({
          text: "v",
          data: { draft_id: D1, review_round: 1, rule_id: "r", offending_span: { start: 0, end: 3 }, draft_text: "abc", earlier_drafts: ["x"] }
        })
      }
    });
    expect((await run(earlier, { revision_round: 1 })).error?.code).toBe("E_VALIDATION");
    expect(earlier.llm.calls).toHaveLength(0);
  });

  it("rejects a claim that cites an ID the run did not read", async () => {
    const bad = { ...VALID["messenger.free_line"], claims: [{ claim_text: "Acme exports invoices", fact_version_id: "aaaaaaaa-0000-4000-8000-000000000999" }] };
    const h = harness({ steps: [{ json: bad }, { json: bad }] });
    const outcome = await run(h);
    expect(outcome.error?.code).toBe("E_SCHEMA_VIOLATION");
    expect(h.gateway.writes).toHaveLength(0);
  });
});

describe("CF-16 and CF-10 routing", () => {
  const free = INPUTS["messenger.free_line"];
  const cases: Array<[string, boolean, string]> = [
    ["A", false, "mid"],
    ["A", true, "mid"],
    ["B", true, "mid"],
    ["B", false, "small"],
    ["C", false, "small"],
    ["D", false, "small"]
  ];
  it.each(cases)("free line, tier %s, offer/price/trust slot %s -> %s", async (tier, slot, alias) => {
    const h = harness({ steps: [{ json: VALID["messenger.free_line"] }] });
    await h.run({
      promptId: "messenger.free_line",
      agent: free.agent,
      inputs: { ...free.inputs, account_tier: tier, has_offer_price_or_trust_slot: slot }
    });
    expect(h.llm.calls[0]?.alias).toBe(alias);
    expect(h.policy.requests[0]?.alias).toBe(alias);
  });

  it("templates run on mid", async () => {
    const h = harness({ steps: [{ json: VALID["messenger.template"] }] });
    await h.run({ promptId: "messenger.template", agent: "conversion_messenger", inputs: INPUTS["messenger.template"].inputs });
    expect(h.llm.calls[0]?.alias).toBe("mid");
  });

  it("reply sorting defaults to small and moves to mid only by the configured alias", async () => {
    const reply = INPUTS["followup.reply"];
    const small = harness({ steps: [{ json: VALID["followup.reply"] }] });
    await small.run({ promptId: "followup.reply", agent: reply.agent, inputs: reply.inputs });
    expect(small.llm.calls[0]?.alias).toBe("small");
    const mid = harness({ steps: [{ json: VALID["followup.reply"] }] });
    await mid.run({ promptId: "followup.reply", agent: reply.agent, inputs: { ...reply.inputs, reply_sorting_alias: "mid" } });
    expect(mid.llm.calls[0]?.alias).toBe("mid");
    const bad = harness({ steps: [{ json: VALID["followup.reply"] }] });
    const outcome = await bad.run({ promptId: "followup.reply", agent: reply.agent, inputs: { ...reply.inputs, reply_sorting_alias: "strong" } });
    expect(outcome.error?.code).toBe("E_VALIDATION");
    expect(bad.llm.calls).toHaveLength(0);
  });
});

describe("orchestrator.decide: card fields belong to the chosen finding", () => {
  const spec = INPUTS["orchestrator.decide"];
  const bandsPerFinding = (): Partial<ReturnType<typeof defaultReads>> => ({
    get_measurability: (input) => ({
      finding_id: input.finding_id,
      eligible_accounts: 120,
      baseline_p0: 0.2,
      provable_lift_points: 5,
      runs_needed: 2,
      forecast_bands: [{ forecast_band_id: input.finding_id === F1 ? "band-f1" : "band-f2", low_points: 1, high_points: 3, basis: "code band" }]
    })
  });
  const decide = (over: Record<string, unknown>) => decideStep({ forecast_band_id: "band-f1", ...over });

  it("accepts the chosen finding's own band", async () => {
    const h = harness({ steps: [decide({})], reads: bandsPerFinding() });
    const outcome = await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.status).toBe("completed");
  });

  it("rejects another shortlisted finding's band (the allow-list holds both)", async () => {
    const h = harness({ steps: [decide({ forecast_band_id: "band-f2" }), decide({ forecast_band_id: "band-f2" })], reads: bandsPerFinding() });
    const outcome = await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.error?.code).toBe("E_SCHEMA_VIOLATION");
    expect(outcome.error?.issues?.some((i) => i.path === "forecast_band_id")).toBe(true);
    expect(h.gateway.writes).toHaveLength(0);
  });

  it("rejects a segment or state that is not the chosen finding's, and a play that needs an offer", async () => {
    const segment = decide({ segment_id: "seg-other" });
    const h = harness({ steps: [decide({ segment_id: "seg-other" }), decide({ segment_id: "seg-other" })], reads: bandsPerFinding(), context: { confirmed_metric_contract: () => ({ text: "m", ids: { metric_ids: ["activation-rate"], segment_ids: ["seg-other"] } }) } });
    const outcome = await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.error?.issues?.some((i) => i.path === "segment_id")).toBe(true);

    const needsOffer = harness({
      steps: [decide({}), decide({})],
      reads: {
        ...bandsPerFinding(),
        get_offer_menu: () => ({
          plays: [{ play_id: "activation-nudge", name: "Activation nudge", conversion_states: ["new"], requires_offer: true }],
          offers: []
        })
      }
    });
    const second = await needsOffer.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(second.error?.issues?.some((i) => i.path === "offer_id")).toBe(true);
  });

  it("accepts the receipt of a tool the model read in the loop, and nothing it did not read", async () => {
    const toolUse = { kind: "tool_use" as const, content: [{ type: "tool_use" as const, id: "tu1", name: "get_measurability", input: { finding_id: F2 } }] };
    const h = harness({
      steps: [
        toolUse,
        (req) => {
          const last = req.messages.at(-1)?.content;
          const block = Array.isArray(last) ? last[0] : undefined;
          const receipt = block?.type === "tool_result" ? (JSON.parse(block.content) as { receipt_id: string }).receipt_id : "";
          return { json: { ...VALID["orchestrator.decide"], grounds: { judgement: "Read the second finding too", receipt_ids: [receipt] } } };
        }
      ]
    });
    const outcome = await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.status).toBe("completed");
    expect(outcome.tool_loop_calls).toBe(1);
    expect(stepNames(h, outcome)).toContain("tool_loop.call:get_measurability");

    const invented = { ...VALID["orchestrator.decide"], grounds: { judgement: "Cites a receipt never issued", receipt_ids: ["aaaaaaaa-0000-4000-8000-0000000000ff"] } };
    const bad = harness({ steps: [{ json: invented }, { json: invented }] });
    expect((await bad.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs })).error?.code).toBe("E_SCHEMA_VIOLATION");
    expect(F2).toBeDefined();
  });
});

describe("real-time tool definitions", () => {
  it("send strict tools without min/max bounds (the provider rejects them); inputs are still checked against the full contract", async () => {
    const h = harness({ steps: [decideStep()] });
    await h.run({ promptId: "orchestrator.decide", agent: "conversion_orchestrator", inputs: INPUTS["orchestrator.decide"].inputs });
    const tools = h.llm.calls[0]?.tools ?? [];
    expect(tools).toHaveLength(8);
    const bounds = /"(minimum|maximum|minLength|maxLength|multipleOf)"/;
    for (const tool of tools) expect(bounds.test(JSON.stringify(tool.inputSchema)), tool.name).toBe(false);

    const bad = harness({
      steps: [
        { kind: "tool_use", content: [{ type: "tool_use", id: "tu1", name: "get_ranked_findings", input: { limit: 500 } }] },
        decideStep()
      ]
    });
    const outcome = await bad.run({ promptId: "orchestrator.decide", agent: "conversion_orchestrator", inputs: INPUTS["orchestrator.decide"].inputs });
    expect(stepNames(bad, outcome)).toContain("tool_loop.input_rejected:get_ranked_findings");
  });
});
describe("orchestrator context blocks carry gateway receipts", () => {
  const spec = INPUTS["orchestrator.decide"];
  const receiptsIn = (text: string) => [...text.matchAll(/receipt_id":"([0-9a-f-]{36})"/g)].map((m) => m[1] as string);

  it("shows the receipt of every pre-fetched read inside its block, and each equals a read performed in the run", async () => {
    const h = harness({ steps: [decideStep()] });
    const outcome = await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.status).toBe("completed");
    const text = JSON.stringify(h.llm.calls[0]?.system) .replaceAll('\\"', '"') + userText(h);
    const shown = new Set(receiptsIn(text));
    const performed = new Set(h.ledger.steps.get(outcome.run_id)?.flatMap((s) => (s.detail?.receipt_id === undefined ? [] : [s.detail.receipt_id])));
    expect(shown.size).toBeGreaterThanOrEqual(4);
    for (const id of shown) expect(performed.has(id)).toBe(true);
    expect(text).toContain('<context name="offer_menu">\\n{"receipt_id"');
    expect(text).toContain('"measurability_receipt_id"');
    expect(h.gateway.writesFor("create_mission_card")[0]?.input).toMatchObject({ grounds: { receipt_ids: [expect.stringMatching(/^[0-9a-f-]{36}$/)] } });
  });

  it("rejects an empty receipt list after one re-decision", async () => {
    const empty = decideStep({}) as (req: never) => { json: Record<string, unknown> };
    const none: typeof empty = (req) => {
      const r = empty(req);
      return { json: { ...r.json, grounds: { judgement: "Top ranked and measurable", receipt_ids: [] } } };
    };
    const h = harness({ steps: [none as never, none as never, none as never, none as never] });
    const outcome = await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs });
    expect(outcome.status).toBe("failed");
    expect(outcome.error?.issues?.some((i) => i.path === "grounds.receipt_ids")).toBe(true);
    expect(h.gateway.writes).toHaveLength(0);
  });

  it("accepts a receipt from a tool read in the loop and rejects one that was never issued", async () => {
    const h = harness({ steps: [{ kind: "tool_use", content: [{ type: "tool_use", id: "tu1", name: "get_library", input: {} }] }, decideStep()] });
    // decideStep cites the first receipt visible, which is a context block's: still a read of this run.
    expect((await h.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs })).status).toBe("completed");
    const invented = { ...VALID["orchestrator.decide"], grounds: { judgement: "x", receipt_ids: ["aaaaaaaa-0000-4000-8000-0000000000ff"] } };
    const bad = harness({ steps: [{ json: invented }, { json: invented }] });
    expect((await bad.run({ promptId: "orchestrator.decide", agent: spec.agent, inputs: spec.inputs })).error?.code).toBe("E_SCHEMA_VIOLATION");
  });

  it("the lesson run shows receipts for the mission result and status blocks", async () => {
    const h = harness({ steps: [{ json: VALID["orchestrator.lesson"] }] });
    await h.run({ promptId: "orchestrator.lesson", agent: "conversion_orchestrator", inputs: INPUTS["orchestrator.lesson"].inputs });
    const text = userText(h);
    expect(text).toMatch(/<context name="mission_result">\n\{"receipt_id":"[0-9a-f-]{36}"/);
    expect(text).toMatch(/<context name="mission_status">\n\{"receipt_id":"[0-9a-f-]{36}"/);
  });
});