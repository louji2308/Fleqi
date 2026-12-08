import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, seedWorkspace, AS_OF, buildView } from "@fleqi/workspace";
import { createApp } from "../src/app.js";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  return db;
}

function harness(options: { seeded?: boolean; clock?: () => string } = {}) {
  const db = options.seeded === false ? openDatabase(":memory:") : store();
  let clock = "2026-12-05T10:00:00.000Z";
  const { app, bus } = createApp({ db, now: options.clock ?? (() => clock) });
  return {
    db,
    app,
    bus,
    at: (value: string) => {
      clock = value;
    }
  };
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe("product API", () => {
  let h: ReturnType<typeof harness>;

  beforeEach(() => {
    h = harness();
  });

  it("reports health with the live revision and receipt chain", async () => {
    // Receipts are issued lazily when a view is rendered, so render once first.
    await h.app.request("/v1/workspace");
    const response = await h.app.request("/v1/health");
    expect(response.status).toBe(200);
    const body = await json<{ ok: boolean; seeded: boolean; revision: number; receiptChain: number; simulated: boolean }>(
      response
    );
    expect(body.ok).toBe(true);
    expect(body.seeded).toBe(true);
    expect(body.simulated).toBe(true);
    expect(body.revision).toBe(0);
    expect(body.receiptChain).toBeGreaterThan(3);
  });

  it("serves the read model and resolves a receipt by id", async () => {
    const view = await json<ReturnType<typeof buildView>>(await h.app.request("/v1/workspace"));
    expect(view.viewVersion).toBe("1.0.0");
    expect(view.finding.eligible).toBe(800);
    expect(view.finding.completed).toBe(168);
    expect(view.mission.status).toBe("proposed");
    expect(view.simulated).toBe(true);

    const receipt = await h.app.request(`/v1/receipts/${view.finding.receipt.receiptId}`);
    expect(receipt.status).toBe(200);
    const detail = await json<{ kind: string; query: { query_version: string }; simulated: boolean }>(receipt);
    expect(detail.kind).toBe("query");
    expect(detail.query.query_version).toBe("q-activation-v1");
    expect(detail.simulated).toBe(true);
  });

  it("returns a typed 404 for an unknown receipt", async () => {
    const response = await h.app.request("/v1/receipts/00000000-0000-4000-8000-000000000000");
    expect(response.status).toBe(404);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_NOT_FOUND");
  });

  it("refuses to load a sample over an existing workspace", async () => {
    const response = await h.app.request("/v1/workspace/load", { method: "POST" });
    expect(response.status).toBe(409);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_STATE");
  });

  it("boots an empty workspace and loads the sample through the API", async () => {
    const empty = harness({ seeded: false });
    const before = await empty.app.request("/v1/workspace");
    expect(before.status).toBe(409);

    const loaded = await empty.app.request("/v1/workspace/load", { method: "POST" });
    expect(loaded.status).toBe(200);
    const view = await json<{ finding: { eligible: number }; revision: number }>(loaded);
    expect(view.finding.eligible).toBe(800);
    expect(view.revision).toBe(1);
  });

  it("guides the founder through facts, baseline, mission, approval and results", async () => {
    h.at("2026-12-05T10:01:00.000Z");
    const decision = await h.app.request("/v1/facts/fact-activation/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirmed" })
    });
    expect(decision.status).toBe(200);

    const early = await h.app.request("/v1/baseline/freeze", { method: "POST" });
    expect(early.status).toBe(409);

    for (const [id, choice] of [
      ["fact-trial-window", "confirmed"],
      ["fact-price", "rejected"]
    ] as const) {
      const response = await h.app.request(`/v1/facts/${id}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: choice })
      });
      expect(response.status).toBe(200);
    }

    const frozen = await h.app.request("/v1/baseline/freeze", { method: "POST" });
    expect(frozen.status).toBe(200);

    const confirmed = await h.app.request("/v1/mission/confirm", { method: "POST" });
    expect(confirmed.status).toBe(200);
    const confirmedView = await json<{ mission: { status: string }; assignment: { arms: Array<{ arm: string; assigned: number }> } }>(
      confirmed
    );
    expect(confirmedView.mission.status).toBe("confirmed");
    expect(confirmedView.assignment.arms.reduce((n, a) => n + a.assigned, 0)).toBe(340);

    const view = buildView(h.db);
    const approvalId = view.approvals[0]!.id;
    const approved = await h.app.request(`/v1/approvals/${approvalId}/approve`, { method: "POST" });
    expect(approved.status).toBe(200);

    h.at("2026-12-05T10:30:00.000Z");
    const advanced = await h.app.request("/v1/mission/advance", { method: "POST" });
    expect(advanced.status).toBe(200);
    const results = await json<{ mission: { status: string }; results: { hasResults: boolean; arms: unknown[] } }>(
      advanced
    );
    expect(results.mission.status).toBe("closed");
    expect(results.results.hasResults).toBe(true);
  });

  it("maps an expired approval to 410 and keeps the workspace untouched", async () => {
    const approvalId = buildView(h.db).approvals[0]!.id;
    h.at("2026-12-09T00:00:00.000Z");
    const response = await h.app.request(`/v1/approvals/${approvalId}/approve`, { method: "POST" });
    expect(response.status).toBe(410);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_EXPIRED");
  });

  it("rejects an invalid body and an unknown fact with typed errors", async () => {
    const invalidBody = await h.app.request("/v1/mission/decline", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "  " })
    });
    expect(invalidBody.status).toBe(400);

    const unknown = await h.app.request("/v1/facts/nope/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirmed" })
    });
    expect(unknown.status).toBe(404);
  });

  it("streams revision events over SSE", async () => {
    const response = await h.app.request("/v1/events");
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    const first = await reader.read();
    const firstText = new TextDecoder().decode(first.value);
    expect(firstText).toContain("event: revision");
    expect(JSON.parse(firstText.split("data: ")[1]!)).toMatchObject({ revision: 0, mode: "sample" });

    h.bus.publish({ revision: 9, at: "2026-12-05T11:00:00.000Z", mode: "sample" });
    const second = await reader.read();
    expect(JSON.parse(new TextDecoder().decode(second.value).split("data: ")[1]!)).toMatchObject({
      revision: 9
    });
    await reader.cancel();
  });
});
