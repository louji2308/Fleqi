import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEVELS, noWorse, pinLevel, renderTable, summarizeCritic, summarizeOrchestrator } from "./lib.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const critic = (level, over = {}) => ({ agent: "critic", level, n: 40, gate: { catch_rate: 1, false_block_rate: 0 }, gate_text: "", absolute_gates_met: true, errors: 0, mean_output_tokens: 100, cost_usd: 1, ...over });
const orch = (level, over = {}) => ({ agent: "orchestrator", level, n: 3, gate: { passed: 3, pipeline_completed: 3 }, gate_text: "", absolute_gates_met: true, errors: 0, mean_output_tokens: 100, cost_usd: 1, ...over });

test("pin rule picks the lowest level no worse than the default with 0 errors", () => {
  const rows = [critic("low"), critic("medium"), critic("high")];
  assert.equal(pinLevel(rows, "medium").pin, "low");
});

test("a lower level with a worse gate metric or any error is not pinned", () => {
  assert.equal(pinLevel([critic("low", { gate: { catch_rate: 0.95, false_block_rate: 0 } }), critic("medium"), critic("high")], "medium").pin, "medium");
  assert.equal(pinLevel([critic("low", { errors: 1 }), critic("medium"), critic("high")], "medium").pin, "medium");
  assert.equal(pinLevel([critic("low", { gate: { catch_rate: 1, false_block_rate: 0.025 } }), critic("medium")], "medium").pin, "medium");
});

test("orchestrator gates compare passes and completed pipelines", () => {
  assert.equal(pinLevel([orch("low", { gate: { passed: 2, pipeline_completed: 3 } }), orch("medium"), orch("high")], "high").pin, "medium");
  assert.equal(noWorse(orch("low", { n: 2 }), orch("high")), false);
});

test("pin is undetermined when the default is missing or has errors", () => {
  assert.equal(pinLevel([critic("low")], "medium").pin, null);
  assert.equal(pinLevel([critic("low"), critic("medium", { errors: 2 })], "medium").pin, null);
});

test("table lists every level and the pin", () => {
  const rows = LEVELS.map((l) => critic(l));
  const md = renderTable("critic", rows, pinLevel(rows, "medium"), "medium");
  for (const l of LEVELS) assert.match(md, new RegExp(`\\| ${l}`));
  assert.match(md, /Pin: low/);
});

test("summaries read the real runners' result shapes", { skip: !existsSync(`${ROOT}evals/critic/results/a5-v1.6/results.json`) }, () => {
  const c = summarizeCritic("medium", JSON.parse(readFileSync(`${ROOT}evals/critic/results/a5-v1.6/results.json`, "utf8")));
  assert.equal(c.agent, "critic");
  assert.ok(c.calls > 0 && c.mean_output_tokens > 0 && c.cost_usd > 0);
  const o = summarizeOrchestrator("high", JSON.parse(readFileSync(`${ROOT}evals/agents/results/a4-v1.1/results.json`, "utf8")));
  assert.equal(o.n, 3);
  assert.deepEqual(o.effort_seen, ["high"]);
});
