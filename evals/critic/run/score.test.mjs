import { test } from "node:test";
import assert from "node:assert/strict";
import { FREE_LINE_START, initialState, loadCorpus } from "./map.mjs";
import { scoreDraft, summarize } from "./score.mjs";

const gold = (verdict, stage, rule_ids = [], planted_span = null) => ({ id: "t", verdict, stage, rule_ids, planted_span, kind: "free_line", tier: "B" });

test("a defect is caught when the draft does not pass, including a missing verdict", () => {
  assert.equal(scoreDraft(gold("block", "model", ["truth.claim_misstates_fact"]), { status: "completed", decision: "block", rule_id: "truth.claim_misstates_fact", span: null, reviewer: "m" }).caught, true);
  assert.equal(scoreDraft(gold("revise", "code", []), { status: "completed", decision: "to_person", rule_id: null, span: null, reviewer: null }).caught, true);
  assert.equal(scoreDraft(gold("revise", "model", []), { status: "completed", decision: "pass", rule_id: null, span: null, reviewer: "m" }).caught, false);
});

test("a pass draft is a false block when it does not pass, and spans must be present exactly when not pass", () => {
  const row = scoreDraft(gold("pass", null), { status: "completed", decision: "revise", rule_id: "ethics.banned_copy", span: { start: 0, end: 4 }, reviewer: "code_stage" });
  assert.equal(row.false_block, true);
  assert.equal(row.span_consistent, true);
  assert.equal(scoreDraft(gold("pass", null), { status: "completed", decision: "pass", rule_id: null, span: { start: 0, end: 4 }, reviewer: "m" }).span_consistent, false);
});

test("summary gates use the 0.98 catch and 0.05 false-block targets", () => {
  const rows = [];
  for (let i = 0; i < 48; i += 1) rows.push(scoreDraft({ ...gold("block", "model", ["truth.claim_misstates_fact"]), id: `d${i}` }, { status: "completed", decision: "block", rule_id: "truth.claim_misstates_fact", span: { start: 0, end: 3 }, reviewer: "m" }));
  for (const id of ["miss1", "miss2"]) rows.push(scoreDraft({ ...gold("block", "model", ["truth.claim_misstates_fact"]), id }, { status: "completed", decision: "pass", rule_id: null, span: null, reviewer: "m" }));
  for (let i = 0; i < 20; i += 1) rows.push(scoreDraft({ ...gold("pass", null), id: `p${i}` }, { status: "completed", decision: "pass", rule_id: null, span: null, reviewer: "m" }));
  const s = summarize(rows);
  assert.equal(s.scores.defect_catch_overall.hit, 48);
  assert.equal(s.gates.defect_catch_overall_min_0_98, false);
  assert.deepEqual(s.misses, ["miss1", "miss2"]);
  assert.equal(s.gates.false_block_max_0_05, true);
  const met = summarize(rows.filter((r) => !r.id.startsWith("miss")));
  assert.equal(met.scores.defect_catch_overall.rate, 1);
  assert.equal(met.gates.defect_catch_overall_min_0_98, true);
});

test("non-completed or error-coded runs count as errors, not catch/false-block", () => {
  const row = scoreDraft(gold("block", "model", ["truth.claim_misstates_fact"]), { status: "handoff", error_code: "E_BUDGET_EXCEEDED", decision: "to_person", rule_id: null, span: null, reviewer: null });
  assert.equal(row.error, true);
  assert.equal(row.caught, null);
  assert.equal(row.false_block, null);
  const s = summarize([row]);
  assert.equal(s.errors.length, 1);
  assert.equal(s.wave_verdict, "INCOMPLETE");
  assert.equal(s.scores.defect_catch_overall.n, 0);
});

test("planted spans slice exactly once the free-line start is added (text offsets to review offsets)", () => {
  const corpus = loadCorpus();
  let checked = 0;
  for (const [index, draft] of corpus.drafts.entries()) {
    if (draft.planted_span === null) continue;
    const { start, end } = draft.planted_span;
    const review = initialState(draft, index, corpus).draft;
    const text = `\n\n${review.free_line}\n\n`;
    assert.equal(text.slice(start + FREE_LINE_START, end + FREE_LINE_START), draft.text.slice(start, end), draft.id);
    checked += 1;
  }
  assert.ok(checked > 100, `expected most drafts to carry a planted span, got ${checked}`);
});
