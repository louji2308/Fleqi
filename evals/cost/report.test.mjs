import assert from "node:assert/strict";
import { test } from "node:test";
import { ALLOCATION, buildReport, parseLedger, planWave, renderReport } from "./report.mjs";

const call = (requestId, cost, over = {}) => ({ kind: "call", requestId, promptRef: "critic.review@1.0.0", alias: "critic", modelId: "m", costUsd: cost, cumulativeUsd: cost, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 30, cache_creation_input_tokens: 10 }, ...over });
const rec = (request_id, suite, wave) => ({ request_id, suite, wave, case: "c", path: `evals/${suite}/recordings/${wave}/c/k.json` });

test("allocations sum to the ceiling", () => {
  assert.equal(Object.values(ALLOCATION).reduce((a, b) => a + b, 0), 100);
});

test("plan wave mapping", () => {
  assert.equal(planWave("critic", "a5-v1.2", "x"), "A5");
  assert.equal(planWave("agents", "a4-v1.1", "x"), "A4");
  assert.equal(planWave("agents", "sweep-orch-low", "x"), "A6");
  assert.equal(planWave("chain", "run-1", "x"), "A6");
  assert.equal(planWave(undefined, "", "preflight.ping@1.0.0"), "A2");
});

test("report attributes by request id and computes remaining and cache share", () => {
  const ledger = [call("r1", 2), call("r2", 3, { cumulativeUsd: 5 }), call("r3", 1, { promptRef: "preflight.ping@1.0.0", cumulativeUsd: 6 })];
  const rep = buildReport({ ledger, entries: [rec("r1", "critic", "a5"), rec("r2", "chain", "run-1")], results: [] });
  assert.equal(rep.perWave.get("critic/a5").cost, 2);
  assert.equal(rep.perChain.get("run-1").cost, 3);
  assert.equal(rep.perPlanWave.get("A2").cost, 1);
  assert.equal(rep.remaining, 94);
  assert.equal(rep.unmatched_request_ids, 1);
  const md = renderReport(rep, "t");
  assert.match(md, /remaining \$94\.0000/);
  assert.match(md, /Cache-read share of input-side tokens: 60\.0%/);
});

test("cost changes when the ledger changes", () => {
  const a = buildReport({ ledger: [call("r1", 2)], entries: [], results: [] });
  const b = buildReport({ ledger: [call("r1", 7, { cumulativeUsd: 7 })], entries: [], results: [] });
  assert.notEqual(a.remaining, b.remaining);
});

test("ledger parser keeps only call rows", () => {
  assert.equal(parseLedger(`${JSON.stringify(call("r", 1))}\n\n${JSON.stringify({ kind: "note" })}\n`).length, 1);
});
