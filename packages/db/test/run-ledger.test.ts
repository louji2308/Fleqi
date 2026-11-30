import { describe, expect, it } from "vitest";
import {
  CONTRACT_VERSION,
  type AgentName,
  type MissionId,
  type ReceiptId,
  type RunId,
  type WorkspaceId
} from "@fleqi/domain";
import type { OpenRunArgs } from "@fleqi/worker";
import { describeRunLedgerContract } from "@fleqi/worker/agents/contract-kit";
import { createMemoryRunLedgerStore, createRunLedger } from "../src/index.js";

const WORKSPACE = "018f4c1e-0000-7000-8000-000000000001" as WorkspaceId;
const MISSION = "018f4c1e-0000-7000-8000-000000000002" as MissionId;
const AGENT: AgentName = "conversion_messenger";
const at = (n: number) => new Date(Date.parse("2026-11-30T12:00:00.000Z") + n).toISOString();
const runId = (n: number) =>
  `018f4c1e-0000-7000-8000-${String(n).padStart(12, "0")}` as RunId;

function openArgs(id: RunId = runId(10)): OpenRunArgs {
  return {
    run_id: id,
    workspace_id: WORKSPACE,
    mission_id: MISSION,
    agent: AGENT,
    trigger: { kind: "human_confirmation", ref: "td-1-18-contract" },
    jti: "jtd-1-18",
    build_id: "build-td-1-18",
    started_at: at(0)
  };
}

function harness() {
  const store = createMemoryRunLedgerStore();
  return { store, ledger: createRunLedger(store) };
}

function expectCode(result: { ok: boolean; error?: { code: string } }, code: string): void {
  expect(result.ok).toBe(false);
  expect(result.error?.code).toBe(code);
}

describeRunLedgerContract("memory store", () => {
  let counter = 0;
  return {
    ledger: createRunLedger(),
    newRun: () => openArgs(runId(100 + counter++))
  };
});

describe("RunLedgerPort local development adapter", () => {
  it("refuses an invalid open payload and leaves no stored run", async () => {
    const { store, ledger } = harness();
    const bad = { ...openArgs(), run_id: "not-a-uuid" as RunId };

    expectCode(await ledger.openRun(bad), "E_VALIDATION");
    expect(store.get(openArgs().run_id)).toBeUndefined();
  });

  it("refuses a non-contiguous step index without mutating the run", async () => {
    const { store, ledger } = harness();
    const run = openArgs(runId(20));
    await ledger.openRun(run);
    const first = await ledger.appendStep({
      run_id: run.run_id,
      step_index: 0,
      name: "gates",
      status: "ok",
      started_at: at(1)
    });
    expect(first.ok).toBe(true);

    expectCode(
      await ledger.appendStep({
        run_id: run.run_id,
        step_index: 2,
        name: "late",
        status: "ok",
        started_at: at(2)
      }),
      "E_STATE_CONFLICT"
    );
    expect(store.get(run.run_id)?.steps).toHaveLength(1);

    const second = await ledger.appendStep({
      run_id: run.run_id,
      step_index: 1,
      name: "delivery",
      status: "ok",
      started_at: at(3)
    });
    expect(second.ok).toBe(true);
  });

  it("refuses an append to an unknown run", async () => {
    const { ledger } = harness();
    expectCode(
      await ledger.appendStep({
        run_id: runId(30),
        step_index: 0,
        name: "orphan",
        status: "ok",
        started_at: at(1)
      }),
      "E_STATE_CONFLICT"
    );
  });

  it("records a validated step detail for a granted read tool", async () => {
    const { store, ledger } = harness();
    const run = openArgs(runId(40));
    await ledger.openRun(run);
    const detail = {
      tool: "get_facts" as const,
      input_hash: "a".repeat(64),
      receipt_id: "018f4c1e-0000-7000-8000-000000000041" as ReceiptId,
      note: "local fixture"
    };

    const appended = await ledger.appendStep(
      {
        run_id: run.run_id,
        step_index: 0,
        name: "facts",
        status: "ok",
        started_at: at(1),
        ended_at: at(2)
      },
      detail
    );
    expect(appended.ok).toBe(true);
    expect(store.get(run.run_id)?.details[0]).toEqual(detail);
  });

  it("refuses an invalid step detail without appending a step", async () => {
    const { store, ledger } = harness();
    const run = openArgs(runId(50));
    await ledger.openRun(run);

    expectCode(
      await ledger.appendStep(
        {
          run_id: run.run_id,
          step_index: 0,
          name: "facts",
          status: "ok",
          started_at: at(1)
        },
        { input_hash: "not-a-sha256" }
      ),
      "E_VALIDATION"
    );
    expect(store.get(run.run_id)?.steps).toHaveLength(0);
  });

  it("uses the frozen contract version on every success", async () => {
    const { ledger } = harness();
    const run = openArgs(runId(60));
    const opened = await ledger.openRun(run);
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(opened.contract_version).toBe(CONTRACT_VERSION);
  });
});
