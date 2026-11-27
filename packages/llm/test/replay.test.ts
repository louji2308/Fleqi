import { readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createReplayAdapter, replayKey } from "../src/replay.js";
import { FakeLlm } from "../src/testing/fake.js";
import { makeRequest, tempDir } from "./helpers.js";

describe("replay adapter (agent-build-plan §8.5)", () => {
  it("records through the inner port and replays the same request as recorded_fallback", async () => {
    const dir = await tempDir("fleqi-replay-");
    const inner = new FakeLlm([{ json: { facts: ["a"] } }]);
    const recorder = createReplayAdapter({ mode: "record", dir, inner });
    const req = makeRequest({ outputJsonSchema: { type: "object" } });
    const recorded = await recorder.complete(req);
    expect(recorded.ok && recorded.value.origin).toBe("fake");
    expect(await readdir(dir)).toEqual([`${replayKey(req)}.json`]);

    const player = createReplayAdapter({ mode: "replay", dir });
    const replayed = await player.complete({ ...req, runId: "33333333-3333-4333-8333-333333333333" as typeof req.runId });
    expect(replayed.ok).toBe(true);
    if (replayed.ok) {
      expect(replayed.value.evidenceMode).toBe("recorded_fallback");
      expect(replayed.value.origin).toBe("replay");
      expect(replayed.value.costUsdEstimate).toBe(0);
      expect(replayed.value.parsedJson).toEqual({ facts: ["a"] });
    }
  });

  it("a miss is a typed error and never reaches a live port", async () => {
    const dir = await tempDir("fleqi-replay-");
    const player = createReplayAdapter({ mode: "replay", dir, inner: new FakeLlm() });
    const result = await player.complete(makeRequest({ messages: [{ role: "user", content: "never recorded" }] }));
    expect(!result.ok && result.error.code).toBe("E_ENVIRONMENT_NOT_APPROVED");
    expect(!result.ok && result.error.what_was_protected).toContain("never makes a live call");
  });

  it("keys on content, not on run identity", () => {
    const a = makeRequest();
    const b = makeRequest({ runId: "44444444-4444-4444-8444-444444444444" as typeof a.runId, countedInputTokens: 9 });
    const c = makeRequest({ effort: "high" });
    expect(replayKey(a)).toBe(replayKey(b));
    expect(replayKey(a)).not.toBe(replayKey(c));
  });

  it("records and replays a refusal so failure paths are deterministic", async () => {
    const dir = await tempDir("fleqi-replay-");
    const recorder = createReplayAdapter({ mode: "record", dir, inner: new FakeLlm([{ refusal: true }]) });
    await recorder.complete(makeRequest());
    const replayed = await createReplayAdapter({ mode: "replay", dir }).complete(makeRequest());
    expect(!replayed.ok && replayed.error.code).toBe("E_REFUSAL");
  });

  it("replays batches from per-item recordings", async () => {
    const dir = await tempDir("fleqi-replay-");
    const items = [
      { customId: "a", request: makeRequest({ mode: "batch" }) },
      { customId: "b", request: makeRequest({ mode: "batch", messages: [{ role: "user", content: "second" }] }) }
    ];
    const recorder = createReplayAdapter({ mode: "record", dir, inner: new FakeLlm([{ text: "one" }, { text: "two" }]) });
    const handle = await recorder.batch.submit(items);
    expect(handle.ok).toBe(true);
    if (!handle.ok) return;
    await recorder.batch.fetch(handle.value.batchId, items);

    const player = createReplayAdapter({ mode: "replay", dir });
    const replayHandle = await player.batch.submit(items);
    expect(replayHandle.ok).toBe(true);
    if (!replayHandle.ok) return;
    const results = await player.batch.fetch(replayHandle.value.batchId);
    expect(results.ok && results.value.map((r) => r.result.ok && r.result.value.evidenceMode)).toEqual([
      "recorded_fallback",
      "recorded_fallback"
    ]);
  });
});
