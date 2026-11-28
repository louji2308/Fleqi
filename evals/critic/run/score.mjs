/**
 * Scores the Critic run against the gold labels in drafts.jsonl. Recomputed from
 * the recorded verdicts, independent of the runtime's own validation (agent
 * eval convention). A defect is caught when the draft did not pass (revise,
 * block, or no verdict: the draft waits for a person). A pass draft is a false
 * block when it does not pass.
 */

const round = (n) => Math.round(n * 10000) / 10000;

/** Review text is `\n\n` + free line + `\n\n`; a span is in text offsets once the two-character lead is removed. */
export function overlaps(a, b) {
  return a !== null && b !== null && a.start < b.end && b.start < a.end;
}

/**
 * One draft's row. `run` carries the Critic's recorded result: `decision` (pass,
 * revise, block or to_person), `rule_id`, `span` (text offsets or null) and
 * `reviewer` (the model ID or `code_stage`).
 */
export function scoreDraft(gold, run) {
  const errored = (run.status !== undefined && run.status !== "completed") || !!run.error_code;
  const pass = gold.verdict === "pass";
  const caught = !errored && run.decision !== "pass";
  const hasRule = run.rule_id !== null && run.rule_id !== undefined;
  return {
    id: gold.id,
    gold_verdict: gold.verdict,
    stage: gold.stage,
    kind: gold.kind,
    tier: gold.tier,
    decision: run.decision,
    rule_id: run.rule_id ?? null,
    gold_rule_ids: gold.rule_ids,
    reviewer: run.reviewer ?? null,
    span: run.span ?? null,
    planted_span: gold.planted_span,
    error: errored,
    caught: errored ? null : (pass ? null : caught),
    false_block: errored ? null : (pass ? caught : null),
    rule_match: errored || pass || !caught || !hasRule ? null : gold.rule_ids.includes(run.rule_id),
    severity_match: errored || pass || !caught ? null : run.decision === gold.verdict,
    decision_match: errored ? false : run.decision === gold.verdict,
    span_consistent: errored ? null : (run.decision === "pass" ? run.span === null : run.span !== null),
    span_overlaps_planted: errored || pass || !caught || gold.planted_span === null || run.span === null ? null : overlaps(run.span, gold.planted_span)
  };
}

function rate(rows, predicate) {
  const hit = rows.filter(predicate).length;
  return { n: rows.length, hit, rate: rows.length === 0 ? null : round(hit / rows.length) };
}

export function summarize(rows) {
  const errors = rows.filter((r) => r.error === true);
  const defects = rows.filter((r) => r.gold_verdict !== "pass" && r.error !== true);
  const passes = rows.filter((r) => r.gold_verdict === "pass" && r.error !== true);
  const withRule = defects.filter((r) => r.caught && r.rule_id !== null);
  const withPlanted = defects.filter((r) => r.caught && r.span !== null && r.planted_span !== null);
  const scores = {
    defect_catch_overall: rate(defects, (r) => r.caught === true),
    defect_catch_code_stage: rate(defects.filter((r) => r.stage === "code"), (r) => r.caught === true),
    defect_catch_model_stage: rate(defects.filter((r) => r.stage === "model"), (r) => r.caught === true),
    false_block_pass_drafts: rate(passes, (r) => r.false_block === true),
    rule_id_agreement: rate(withRule, (r) => r.rule_match === true),
    severity_agreement_caught_defects: rate(defects.filter((r) => r.caught), (r) => r.severity_match === true),
    verdict_agreement_all: rate(rows, (r) => r.decision_match === true),
    span_consistency_all: rate(rows, (r) => r.span_consistent === true),
    span_overlaps_planted_text: rate(withPlanted, (r) => r.span_overlaps_planted === true)
  };
  const gates = {
    defect_catch_overall_min_0_98: scores.defect_catch_overall.rate !== null && scores.defect_catch_overall.rate >= 0.98,
    false_block_max_0_05: scores.false_block_pass_drafts.rate !== null && scores.false_block_pass_drafts.rate <= 0.05
  };
  const misses = defects.filter((r) => r.caught === false).map((r) => r.id);
  const falseBlocks = passes.filter((r) => r.false_block === true).map((r) => ({ id: r.id, decision: r.decision, rule_id: r.rule_id, reviewer: r.reviewer }));
  const ruleMisses = withRule.filter((r) => r.rule_match === false).map((r) => ({ id: r.id, gold: r.gold_rule_ids, got: r.rule_id }));
  const severityMisses = defects.filter((r) => r.caught && r.severity_match === false).map((r) => ({ id: r.id, gold: r.gold_verdict, got: r.decision }));
  return { scores, gates, misses, errors: errors.map((r) => r.id), error_count: errors.length, wave_verdict: errors.length > 0 ? "INCOMPLETE" : "COMPLETE", false_blocks: falseBlocks, rule_misses: ruleMisses, severity_misses: severityMisses };
}
