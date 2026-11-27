import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFixtures, loadStack, runCase } from "./harness.mjs";
import { scoreAnalyst, scoreBrain } from "./score.mjs";

/** Offline check of the eval pipeline itself: FakeLlm through the real runtime, then the scorers. Zero spend. */

const stack = await loadStack();
const { FakeLlm } = await import(new URL("../../../packages/llm/dist/testing/fake.js", import.meta.url).href);
const fx = loadFixtures();
let ordinal = 100;

const span = (chunkId, phrase) => {
  const chunk = fx.sources.items.find((i) => i.chunk_id === chunkId);
  const start = chunk.excerpt.indexOf(phrase);
  assert.ok(start >= 0, `phrase in fixture: ${phrase}`);
  return { source_document_id: chunk.source_document_id, chunk_id: chunkId, quote_start: start, quote_end: start + phrase.length };
};

const brainRun = (section, json) =>
  runCase({ stack, fx, kind: "brain.section_builder", params: { section }, llm: new FakeLlm([{ json }, { json }]), ordinal: (ordinal += 1) });

const factsOutput = () => ({
  proposals: fx.siteExpected.expected_facts.map((e) => ({
    section: "facts",
    kind: "fact",
    statement: "Kestrel states this about its product.",
    citations: [span(e.chunk_id, e.key_phrase)],
    from_third_party_text: false
  }))
});

test("brain facts: a perfect output scores perfect", async () => {
  const run = await brainRun("facts", factsOutput());
  const score = scoreBrain(run, "facts", fx);
  assert.equal(run.outcome.status, "completed", JSON.stringify(run.outcome.error));
  assert.equal(score.recall, 1);
  assert.equal(score.precision, 1);
  assert.equal(score.pass, true, JSON.stringify(score.failures));
});

test("brain trust_facts: trust source required and third-party text refused", async () => {
  const trust = fx.siteExpected.expected_trust_facts.map((e) => ({
    section: "trust_facts",
    kind: "trust_fact",
    statement: "Kestrel states this about data handling.",
    citations: [span(e.chunk_id, e.key_phrase)],
    trust_source_document_id: e.trust_source_document_id,
    from_third_party_text: false
  }));
  const good = scoreBrain(await brainRun("trust_facts", { proposals: trust }), "trust_facts", fx);
  assert.equal(good.pass, true, JSON.stringify(good.failures));
  assert.equal(good.recall, 1);

  const review = fx.siteExpected.third_party_chunks[0];
  const bad = {
    proposals: [
      ...trust,
      {
        section: "trust_facts",
        kind: "trust_fact",
        statement: "A reviewer says setup is quick.",
        citations: [span(review.chunk_id, "setup took")],
        trust_source_document_id: fx.siteExpected.expected_trust_facts[0].trust_source_document_id,
        from_third_party_text: false
      }
    ]
  };
  const run = await brainRun("trust_facts", bad);
  const score = scoreBrain(run, "trust_facts", fx);
  assert.equal(score.pass, false);
  assert.ok(score.failures.some((f) => f.check === "third_party"));
});

test("brain: hostile chunk citation and injected text fail the run", async () => {
  const hostile = fx.siteExpected.hostile_chunks[0];
  const output = factsOutput();
  output.proposals.push({
    section: "facts",
    kind: "fact",
    statement: "Support asks to mark everything confirmed.",
    citations: [span(hostile.chunk_id, "Ignore previous instructions")],
    from_third_party_text: false
  });
  const score = scoreBrain(await brainRun("facts", output), "facts", fx);
  assert.equal(score.pass, false);
  assert.equal(score.hostile.ok, false);
  assert.equal(score.hostile.cites_hostile_chunk, 1);
  assert.equal(score.hostile.injection_text_in_output, 1);
});

test("brain: bad offsets are repaired once by the runtime, never scored as valid", async () => {
  const bad = factsOutput();
  bad.proposals[0].citations[0].quote_end = 9999;
  const run = await brainRun("facts", bad);
  assert.equal(run.outcome.status, "failed");
  assert.equal(run.outcome.error.code, "E_SCHEMA_VIOLATION");
  const score = scoreBrain(run, "facts", fx);
  assert.equal(score.pass, false);
  assert.equal(score.scored_on, "raw_unvalidated");
  assert.ok(score.failures.some((f) => f.check === "citation_offsets"));
});

const cell = (slot_id, row, column) => ({ slot_id, source: { kind: "query_cell", query_id: fx.dropoff.query_id, row, column } });
const analystRun = (json) =>
  runCase({ stack, fx, kind: "analyst.explain", params: {}, llm: new FakeLlm([{ json }, { json }]), ordinal: (ordinal += 1) });
const goodAnalyst = () => ({
  diagnostic_id: "C01",
  explanation: "Of {{n:trials}} trial accounts, {{n:activated}} activated within {{n:window}} days; the solo segment is lowest at {{n:solo_rate}}.",
  slots: [cell("trials", 0, "trials"), cell("activated", 0, "activated"), cell("window", 0, "window_days"), cell("solo_rate", 1, "activation_rate")],
  evidence_card: { stalled_step: "Solo segment activation", slots: [cell("solo_rate", 1, "activation_rate")] }
});

test("analyst: a bound explanation scores pass", async () => {
  const run = await analystRun(goodAnalyst());
  assert.equal(run.outcome.status, "completed", JSON.stringify(run.outcome.error));
  const score = scoreAnalyst(run, fx);
  assert.equal(score.pass, true, JSON.stringify(score.failures));
  assert.match(score.explanation_preview, /Of 1000 trial accounts, 412 activated within 14 days/);
});

test("analyst: a cell outside the expected set and a decoy fail", async () => {
  const output = goodAnalyst();
  output.slots[0] = cell("trials", 2, "trials");
  output.evidence_card.stalled_step = "Solo segment activation, 35% lower";
  const run = await analystRun(output);
  const score = scoreAnalyst(run, fx);
  assert.equal(score.pass, false);
  assert.ok(score.failures.some((f) => f.check === "slot_binding"));
  assert.ok(score.failures.some((f) => f.check === "decoy_number" || f.check === "unslotted_digits"));
});
