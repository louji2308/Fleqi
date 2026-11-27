import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SpendGuard, checkRunTokenBudget, type LedgerEntry } from "../src/spend.js";
import { tempDir } from "./helpers.js";

async function guardWith(spentUsd: number, options: { ceilingUsd?: number; env?: Record<string, string> } = {}) {
  const dir = await tempDir("fleqi-spend-");
  const ledgerPath = join(dir, "spend-ledger.jsonl");
  if (spentUsd > 0) {
    await writeFile(ledgerPath, `${JSON.stringify({ kind: "call", costUsd: spentUsd })}\n`, "utf8");
  }
  const guard = new SpendGuard({
    ledgerPath,
    env: options.env ?? {},
    now: () => new Date("2026-11-27T12:00:00.000Z"),
    ...(options.ceilingUsd !== undefined ? { ceilingUsd: options.ceilingUsd } : {})
  });
  return { guard, ledgerPath, dir };
}

const entry: LedgerEntry = {
  kind: "call",
  runId: "run-1",
  promptRef: "brain.section_builder@1.0.0",
  alias: "mid",
  modelId: "model-under-test",
  mode: "realtime",
  requestId: "req_1",
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  costUsd: 0.25
};

describe("SpendGuard stops (agent-build-plan §16.5)", () => {
  it("authorises below $60 with no flags", async () => {
    const { guard } = await guardWith(10);
    const result = await guard.authorize({ estimateUsd: 1, reference: "t" });
    expect(result.ok && result.value.flags).toEqual([]);
  });

  it("flags report_to_user once projected spend passes $60", async () => {
    const { guard } = await guardWith(59.5);
    const result = await guard.authorize({ estimateUsd: 1, reference: "t" });
    expect(result.ok && result.value.flags).toEqual(["report_to_user"]);
  });

  it("above $80 refuses non-gate-critical requests and admits gate-critical ones", async () => {
    const { guard } = await guardWith(79.5);
    const refused = await guard.authorize({ estimateUsd: 1, reference: "t" });
    expect(!refused.ok && refused.error.code).toBe("E_BUDGET_EXCEEDED");
    const admitted = await guard.authorize({ estimateUsd: 1, gateCritical: true, reference: "t" });
    expect(admitted.ok && admitted.value.flags).toEqual(["report_to_user", "gate_critical_only"]);
  });

  it("refuses everything that would cross the $95 hard stop, gate-critical included", async () => {
    const { guard } = await guardWith(94.5);
    const result = await guard.authorize({ estimateUsd: 1, gateCritical: true, reference: "t" });
    expect(!result.ok && result.error.code).toBe("E_BUDGET_EXCEEDED");
    expect(!result.ok && result.error.what_failed).toContain("hard stop");
  });

  it("refuses an estimate that would cross a lower configured ceiling (env)", async () => {
    const { guard } = await guardWith(0.6, { env: { FLEQI_LLM_SPEND_CEILING_USD: "1" } });
    expect(guard.ceilingUsd).toBe(1);
    const result = await guard.authorize({ estimateUsd: 0.5, reference: "t" });
    expect(!result.ok && result.error.what_failed).toContain("ceiling");
  });

  it("defaults the ceiling to $100 and fails closed on an invalid ceiling", async () => {
    expect((await guardWith(0)).guard.ceilingUsd).toBe(100);
    const { guard } = await guardWith(0, { env: { FLEQI_LLM_SPEND_CEILING_USD: "lots" } });
    const result = await guard.authorize({ estimateUsd: 0.01, reference: "t" });
    expect(!result.ok && result.error.code).toBe("E_BUDGET_EXCEEDED");
  });

  it("reads the ledger path from FLEQI_SPEND_LEDGER", async () => {
    const guard = new SpendGuard({ env: { FLEQI_SPEND_LEDGER: "X:/somewhere/ledger.jsonl" } });
    expect(guard.ledgerPath).toBe("X:/somewhere/ledger.jsonl");
  });

  it("counts in-flight reservations until released", async () => {
    const { guard } = await guardWith(0, { ceilingUsd: 1 });
    const first = await guard.authorize({ estimateUsd: 0.6, reference: "a" });
    expect(first.ok).toBe(true);
    const second = await guard.authorize({ estimateUsd: 0.6, reference: "b" });
    expect(second.ok).toBe(false);
    if (first.ok) guard.release(first.value.reservationId);
    const third = await guard.authorize({ estimateUsd: 0.6, reference: "c" });
    expect(third.ok).toBe(true);
  });

  it("fails closed when a ledger line is corrupt", async () => {
    const { guard, ledgerPath } = await guardWith(1);
    await writeFile(ledgerPath, "{not json\n", { flag: "a" });
    const result = await guard.authorize({ estimateUsd: 0.01, reference: "t" });
    expect(!result.ok && result.error.what_failed).toContain("not valid JSON");
  });
});

describe("spend ledger", () => {
  it("appends one JSON line per call with a running cumulative total", async () => {
    const { guard, ledgerPath } = await guardWith(1);
    const first = await guard.append(entry);
    const second = await guard.append({ ...entry, costUsd: 0.5 });
    expect(first.ok && first.value.cumulativeUsd).toBe(1.25);
    expect(second.ok && second.value.cumulativeUsd).toBe(1.75);
    const lines = (await readFile(ledgerPath, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(3);
    const last = JSON.parse(lines[2]!) as Record<string, unknown>;
    expect(last).toMatchObject({
      ts: "2026-11-27T12:00:00.000Z",
      runId: "run-1",
      promptRef: "brain.section_builder@1.0.0",
      alias: "mid",
      modelId: "model-under-test",
      costUsd: 0.5,
      cumulativeUsd: 1.75
    });
    expect(last.usage).toEqual(entry.usage);
  });

  it("creates the ledger directory and file on first append", async () => {
    const dir = await tempDir("fleqi-spend-");
    const guard = new SpendGuard({ ledgerPath: join(dir, "nested", "ledger.jsonl"), env: {} });
    const result = await guard.append(entry);
    expect(result.ok).toBe(true);
    const total = await guard.cumulativeUsd();
    expect(total.ok && total.value).toBe(0.25);
  });

  it("tracks a batch hold until a release settles it", async () => {
    const { guard } = await guardWith(0);
    await guard.append({ ...entry, kind: "batch_hold", costUsd: 2, batchId: "b1" });
    const held = await guard.batchHoldOutstanding("b1");
    expect(held.ok && held.value).toMatchObject({ outstandingUsd: 2, settled: false });
    await guard.append({ ...entry, kind: "batch_release", costUsd: -2, batchId: "b1" });
    const settled = await guard.batchHoldOutstanding("b1");
    expect(settled.ok && settled.value).toMatchObject({ outstandingUsd: 0, settled: true });
    const total = await guard.cumulativeUsd();
    expect(total.ok && total.value).toBe(0);
  });
});

describe("checkRunTokenBudget", () => {
  it("passes inside the budget and fails closed beyond it", () => {
    expect(checkRunTokenBudget({ limit: 40_000, used: 10_000 }, 30_000, "r").ok).toBe(true);
    const over = checkRunTokenBudget({ limit: 40_000, used: 10_000 }, 30_001, "r");
    expect(!over.ok && over.error.code).toBe("E_BUDGET_EXCEEDED");
  });
});
