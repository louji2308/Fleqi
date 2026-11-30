import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "../agents/run/harness.mjs";

/**
 * Canned valid model outputs for the self-test and the --dry-run projection.
 * They are built from the chain store at call time (ids minted by the in-memory
 * gateway, citations from the Kestrel fixtures), so every downstream request is
 * a real rendering of what the previous step wrote. Never used in a live run.
 */

const noDigits = (s) => s.replace(/[\d$,%.]+/g, "").replace(/\s+/g, " ").trim();

export async function loadFake() {
  const { FakeLlm } = await import(pathToFileURL(join(ROOT, "packages", "llm", "dist", "testing", "fake.js")).href);
  return FakeLlm;
}

/**
 * @param {object} ctx chain context (store, fx, current invocation)
 * @param {{ critic?: (info: { leadIndex: number, round: number }) => "pass" | "revise" }} scenario
 */
export function cannedResponder(ctx, scenario = {}) {
  const { fx } = ctx;
  const store = () => ctx.store;
  const byChunk = new Map(fx.sources.items.map((i) => [i.chunk_id, i]));

  const brain = (inputs) => {
    const trust = inputs.section === "trust_facts";
    const rows = trust ? fx.siteExpected.expected_trust_facts : fx.siteExpected.expected_facts.slice(0, 4);
    return {
      proposals: rows.map((exp) => {
        const chunk = byChunk.get(exp.chunk_id);
        const at = chunk.excerpt.indexOf(exp.key_phrase);
        const start = at >= 0 ? at : 0;
        const end = at >= 0 ? at + exp.key_phrase.length : Math.min(chunk.excerpt.length, 40);
        return {
          section: inputs.section,
          kind: trust ? "trust_fact" : "fact",
          statement: `Kestrel documents this point on its own site: ${noDigits(exp.key_phrase)}${scenario.brainSuffix ?? ""}`,
          citations: [{ source_document_id: chunk.source_document_id, chunk_id: chunk.chunk_id, quote_start: start, quote_end: end }],
          ...(trust ? { trust_source_document_id: chunk.source_document_id } : {}),
          from_third_party_text: false
        };
      })
    };
  };

  const analyst = () => {
    const q = fx.dropoff.query_id;
    const cell = (slot_id, row, column) => ({ slot_id, source: { kind: "query_cell", query_id: q, row, column } });
    const slots = [cell("solo_rate", 1, "activation_rate"), cell("overall_rate", 0, "activation_rate")];
    return {
      diagnostic_id: fx.dropoff.diagnostic_id,
      explanation: "Solo trial accounts activate at {{n:solo_rate}} against {{n:overall_rate}} overall, so they stall between signup and activation.",
      slots,
      evidence_card: { stalled_step: "signup to first project", slots }
    };
  };

  const receiptOf = (req) => {
    for (let i = req.messages.length - 1; i >= 0; i -= 1) {
      const content = req.messages[i].content;
      if (!Array.isArray(content)) continue;
      const block = content.find((b) => b.type === "tool_result");
      if (block !== undefined) {
        try { return JSON.parse(block.content).receipt_id; } catch { return undefined; }
      }
    }
    return undefined;
  };

  const decide = (req) => {
    const ranked = store().c.rankings[0];
    const meas = store().c.measurability[0];
    const receipt = receiptOf(req);
    if (receipt === undefined) {
      return { kind: "tool_use", content: [{ type: "tool_use", id: "tu1", name: "get_measurability", input: { finding_id: ranked.finding_id } }] };
    }
    return {
      json: {
        type: "execute",
        finding_id: ranked.finding_id,
        hypothesis: "Solo trial accounts that get an email pointing to their next setup step will activate more often than comparable accounts that get none.",
        conversion_state: ranked.conversion_state,
        play_id: "activation_nudge",
        offer_id: null,
        metric_id: store().metricContract.json.metrics[0].metric_id,
        segment_id: ranked.segment_id,
        forecast_band_id: meas.forecast_bands[0].forecast_band_id,
        plan: { runs_planned: 2 },
        skip_reason: null,
        grounds: { judgement: "The only ranked finding is served by the Activation nudge without an offer.", receipt_ids: [receipt] }
      }
    };
  };

  const freeLine = (inputs) => {
    const card = store().c.evidence_cards[0];
    const fact = store().c.facts.find((f) => f.state === "confirmed" && !f.is_trust);
    const revised = inputs.revision_round !== undefined;
    const line = revised
      ? "Your setup paused at the signup to first project step, so the next step is quick to reach."
      : "Your setup paused at the signup to first project step, and a solo account can finish setup quickly.";
    const claims = [{ claim_text: "Your setup paused at the signup to first project step", query_id: card.query_id }];
    if (fact !== undefined) claims.push({ claim_text: revised ? "the next step is quick to reach" : "a solo account can finish setup quickly", fact_version_id: fact.fact_version_id });
    return { free_line: line, claims };
  };

  const critic = (inputs) => {
    const draft = store().c.drafts.find((d) => d.draft_id === inputs.draft_id);
    const lead = ctx.draftLead.get(inputs.draft_id);
    const leadIndex = store().c.leads.filter((l) => l.arm === "treatment").findIndex((l) => l.lead_id === lead);
    const round = draft.review_round;
    const decision = (scenario.critic ?? (() => "pass"))({ leadIndex, round });
    if (decision === "pass") {
      return { json: { draft_id: draft.draft_id, review_round: round, decision: "pass", rule_id: null, offending_span: null, reason: "Each claim says what its cited fact says and the line opens with the account's own evidence." } };
    }
    const start = draft.subject.length + 2;
    const firstWord = draft.free_line.split(/\s+/)[0].length;
    return { json: { draft_id: draft.draft_id, review_round: round, decision: "revise", rule_id: "truth.claim_misstates_fact", offending_span: { start, end: start + firstWord }, reason: "The opening sentence says more than the cited fact supports." } };
  };

  const REPLY = {
    hand_raise: { kind: "handoff", owner_task_kind: "hand_raise", note: "The account asks for help getting started; the owner should follow up." },
    question: { kind: "handoff", owner_task_kind: "question", note: "The account asks a product question that the owner should answer." },
    objection: { kind: "handoff", owner_task_kind: "review", note: "The account raises an objection that the owner should review." },
    says_something_is_wrong: { kind: "handoff", owner_task_kind: "review", note: "The account reports a problem that the owner should review." },
    not_now: { kind: "outcome", outcome: "no_response" },
    not_interested: { kind: "outcome", outcome: "not_interested" },
    wrong_person: { kind: "outcome", outcome: "wrong_person" },
    out_of_office: { kind: "outcome", outcome: "out_of_office" },
    unsubscribe_request: { kind: "outcome", outcome: "unsubscribed" }
  };

  return (req) => {
    const { promptId, inputs } = ctx.current;
    switch (promptId) {
      case "brain.section_builder": return { json: brain(inputs) };
      case "analyst.explain": return { json: analyst() };
      case "orchestrator.shortlist":
        return { json: { shortlisted_finding_ids: store().c.rankings.map((r) => r.finding_id), grounds: "The only ranked finding has measurable forecast bands." } };
      case "orchestrator.decide": return decide(req);
      case "followup.plan": {
        const card = store().c.confirmed_cards[0];
        return { json: { plans: [{ lead_id: inputs.lead_id, play_id: card.play_id, offer_id: card.offer_id, next_step_id: card.steps[0].step_id, stop_rule_ids: card.stop_rule_ids, selection_grounds: "No earlier step is recorded for this account, so the first step of the card applies." }] } };
      }
      case "messenger.template": {
        const slot = store().c.evidence_cards[0].slots[0].slot_id;
        return { json: { play_id: inputs.play_id, step_id: inputs.step_id, subject: "Your next step in Kestrel", blocks: [{ kind: "fixed", text: "Hi there," }, { kind: "free_line" }, { kind: "fixed", text: "Recent solo trial accounts activated at this rate:" }, { kind: "slot", slot_id: slot }, { kind: "fixed", text: "Reply to this email if something is in the way." }] } };
      }
      case "messenger.free_line": return { json: freeLine(inputs) };
      case "critic.review": return critic(inputs);
      case "followup.reply": {
        const gold = fx.fu.expected.labels.find((l) => l.reply_id === inputs.reply_id).category;
        return { json: { reply_id: inputs.reply_id, category: gold, disposition: REPLY[gold], objection_keys: [] } };
      }
      case "orchestrator.lesson": {
        const m = store().c.missions[0];
        return { json: { mission_id: inputs.mission_id, lesson: "A first activation nudge went to solo trial accounts; the result is not measured yet, so no lesson on lift is drawn.", play_id: m.card.play_id, segment_id: m.card.segment_id } };
      }
      default:
        throw new Error(`no canned output for ${promptId}`);
    }
  };
}

/**
 * FakeLlm labels its answers with a "fake:" model id; the runtime checks that the served model is the
 * registry's model for the alias (the Critic route relies on it). The wrapper stamps the registry model id
 * on the response so the real checks run; the response is still labelled origin "fake" / evidence "simulated".
 */
export async function cannedPortFor(ctxRef, scenario = {}, registry) {
  const FakeLlm = await loadFake();
  return () => {
    const respond = cannedResponder(ctxRef(), scenario);
    const fake = new FakeLlm(Array.from({ length: 10 }, () => respond));
    return {
      countTokens: (req) => fake.countTokens(req),
      batch: fake.batch,
      async complete(req) {
        const result = await fake.complete(req);
        if (result.ok) result.value.modelId = registry.resolve(req.alias).modelId;
        return result;
      }
    };
  };
}
