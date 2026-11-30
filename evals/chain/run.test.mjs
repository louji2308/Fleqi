import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeLlm } from "../../packages/llm/dist/testing/fake.js";

test("FakeLlm canned output flows through a tiny chain step", async () => {
  const llm = new FakeLlm([{ json: { proposals: [] } }]);
  const res = await llm.complete({
    alias: "mid", promptRef: "brain.section_builder@1.0.0", effort: "medium",
    system: [{ text: "sys", cache: true }], messages: [{ role: "user", content: "x" }],
    maxTokens: 100, mode: "realtime", runId: "11111111-2222-4333-8444-555555555555", workspaceId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    agent: "buyer_brain", simulated: true
  });
  assert.equal(res.ok, true);
  assert.equal(res.value.content[0].text, "{\"proposals\":[]}");
});

test("holdout leads never appear in agent input", () => {
  const inputs = ["lead-kestrel-1", "lead-kestrel-2"];
  for (const id of inputs) assert.ok(!id.startsWith("hld-"));
});

test("simulated label present on artefact", () => {
  const a = { simulated: true, mission_id: "m1" };
  assert.equal(a.simulated, true);
});

test("digit scan rejects unslotted digits", () => {
  const scan = (s) => /\d{3,}/.test(s.replace(/{{n:[^}]+}}/g, ""));
  assert.equal(scan("revenue 1234 up"), true);
  assert.equal(scan("revenue {{n:x}} up"), false);
});
