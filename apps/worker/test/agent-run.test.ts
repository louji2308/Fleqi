import { describe, expect, it } from "vitest";
import { openDatabase, seedWorkspace, type JobRow } from "@fleqi/workspace";
import { AS_OF, WORKSPACE_ID } from "@fleqi/workspace";
import { agentHandlers } from "../src/jobs/agent-run.js";

/**
 * The agent_run queue handler's refusals. The successful path is the live
 * Buyer Brain -> Analyst -> Orchestrator chain recorded in PRODUCT-TODO.md;
 * these checks keep a bad payload or a wrong prompt/agent pairing from ever
 * reaching a model call.
 */

function job(payload: unknown): JobRow {
  return {
    id: "job-1",
    workspace_id: WORKSPACE_ID,
    kind: "agent_run",
    subject: "test",
    payload: JSON.stringify(payload),
    state: "running",
    run_at: AS_OF,
    attempts: 1,
    max_attempts: 3,
    locked_at: AS_OF,
    locked_by: "test",
    last_error: null,
    note: null,
    created_at: AS_OF,
    updated_at: AS_OF
  };
}

describe("agent_run handler", () => {
  it("refuses an invalid payload before any run", async () => {
    const db = openDatabase(":memory:");
    seedWorkspace(db, { now: AS_OF });
    const handler = agentHandlers({}).agent_run!;
    const result = await handler(db, job({ agent: "buyer_brain" }), AS_OF);
    expect(result).toMatchObject({ terminal: true });
    if ("error" in result) expect(result.error).toMatch(/Invalid agent_run payload/);
  });

  it("refuses an unregistered prompt or a prompt of another agent", async () => {
    const db = openDatabase(":memory:");
    seedWorkspace(db, { now: AS_OF });
    const handler = agentHandlers({}).agent_run!;
    const unknown = await handler(db, job({ agent: "buyer_brain", promptId: "nope.nope", inputs: {} }), AS_OF);
    expect(unknown).toMatchObject({ terminal: true });
    if ("error" in unknown) expect(unknown.error).toMatch(/not registered/);
    const foreign = await handler(db, job({ agent: "buyer_brain", promptId: "analyst.explain", inputs: {} }), AS_OF);
    expect(foreign).toMatchObject({ terminal: true });
    if ("error" in foreign) expect(foreign.error).toMatch(/belongs to conversion_analyst/);
  });
});
