import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FB01_LABEL, checkDemoPaths, directories, fb01Label, indexRecordings } from "./lib.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "rec-index-"));
  const dir = join(root, "evals", "chain", "recordings", "run-9", "S16_critic_review");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, "evals", "chain", "results", "run-9"), { recursive: true });
  writeFileSync(join(root, "evals", "chain", "results", "run-9", "result.json"), JSON.stringify({ mission_id: "m-9" }));
  writeFileSync(join(dir, "abc.json"), JSON.stringify({ format: "fleqi.llm.replay@1", key: "abc", promptRef: "critic.review@1.4.0", alias: "critic", result: { ok: true, value: { kind: "complete", modelId: "claude-sonnet-5-5", effort: "medium", requestId: "req_1", evidenceMode: "live" } } }));
  writeFileSync(join(dir, "count-abc.json"), JSON.stringify({ format: "fleqi.llm.replay@1", key: "count-abc", result: { ok: true, value: { inputTokens: 5 } } }));
  return root;
}

test("indexes completions with prompt ref, model, request id, wave and mission", () => {
  const { entries, count_files } = indexRecordings(fixture());
  assert.equal(count_files, 1);
  assert.equal(entries.length, 1);
  const e = entries[0];
  assert.deepEqual([e.prompt_ref, e.served_model, e.request_id, e.wave, e.mission_id, e.run_id], ["critic.review@1.4.0", "claude-sonnet-5-5", "req_1", "run-9", "m-9", "run-9"]);
  assert.equal(directories(entries).length, 1);
  assert.equal(fb01Label(e).label, FB01_LABEL);
  assert.equal(FB01_LABEL, "Recorded fallback \u2022 model call");
});

test("demo-path check passes with the label and fails without it, with a wrong one or for an unknown recording", () => {
  const { entries } = indexRecordings(fixture());
  const use = (over) => ({ paths: [{ id: "BT-6", uses: [{ recording: "evals/chain/recordings/run-9/S16_critic_review", label: FB01_LABEL, ...over }] }] });
  assert.equal(checkDemoPaths(entries, use({})).ok, true);
  assert.match(checkDemoPaths(entries, use({ label: undefined })).failures[0].problem, /no label/);
  assert.match(checkDemoPaths(entries, use({ label: "Live model call" })).failures[0].problem, /expected/);
  assert.match(checkDemoPaths(entries, use({ recording: "evals/chain/recordings/run-9/nope" })).failures[0].problem, /not in the index/);
});
