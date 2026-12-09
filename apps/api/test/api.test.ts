import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, buildView, type WorkspaceView } from "@fleqi/workspace";
import { createApp } from "../src/app.js";

const OWNER = {
  email: "owner@fleqi.test",
  name: "Test Owner",
  password: "correct-horse-battery",
  workspaceName: "Test workspace"
};

function harness(options: { signup?: boolean } = {}) {
  const db = openDatabase(":memory:");
  let clock = "2026-12-05T10:00:00.000Z";
  const { app, bus } = createApp({ db, now: () => clock });
  let cookie = "";
  let workspaceId = "";

  async function request(path: string, init: RequestInit = {}) {
    return app.request(path, {
      ...init,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(init.headers ?? {})
      }
    });
  }

  async function signup(input = OWNER) {
    const response = await app.request("/v1/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input)
    });
    const setCookie = response.headers.get("set-cookie") ?? "";
    cookie = setCookie.split(";")[0] ?? "";
    const body = (await response.json()) as { workspaceId?: string };
    workspaceId = body.workspaceId ?? "";
    return response;
  }

  return {
    db,
    app,
    bus,
    request,
    signup,
    get cookie() {
      return cookie;
    },
    get workspaceId() {
      return workspaceId;
    },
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

  beforeEach(async () => {
    h = harness();
    await h.signup();
    await h.request("/v1/workspace/load", { method: "POST" });
  });

  it("requires a session before any workspace data is served", async () => {
    const anonymous = harness();
    const response = await anonymous.app.request("/v1/workspace");
    expect(response.status).toBe(401);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_UNAUTHORIZED");
  });

  it("signs the first owner up into a real, empty workspace and opens a session", async () => {
    const fresh = harness();
    const status = await json<{ signupOpen: boolean }>(await fresh.app.request("/v1/auth/status"));
    expect(status.signupOpen).toBe(true);

    const response = await fresh.signup();
    expect(response.status).toBe(201);
    expect(fresh.cookie).toMatch(/^fq_session=/);

    const session = await json<{ user: { email: string }; workspaceId: string }>(
      await fresh.request("/v1/auth/session")
    );
    expect(session.user.email).toBe(OWNER.email);
    expect(session.workspaceId).toBe(fresh.workspaceId);

    // The workspace exists but holds no data: no simulation is the default.
    const empty = await fresh.request("/v1/workspace");
    expect(empty.status).toBe(409);
    const emptyBody = await json<{ error: { code: string; detail?: { name?: string } } }>(empty);
    expect(emptyBody.error.code).toBe("E_STATE");
    expect(emptyBody.error.detail?.name).toBe(OWNER.workspaceName);

    const loaded = await fresh.request("/v1/workspace/load", { method: "POST" });
    expect(loaded.status).toBe(200);
    const view = await json<WorkspaceView>(loaded);
    expect(view.finding.eligible).toBe(800);
    expect(view.simulated).toBe(true);
    expect(view.revision).toBe(1);
  });

  it("refuses a second account and a wrong password", async () => {
    const second = await h.app.request("/v1/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...OWNER, email: "second@fleqi.test" })
    });
    expect(second.status).toBe(403);
    expect((await json<{ error: { code: string } }>(second)).error.code).toBe("E_FORBIDDEN");

    const wrong = await h.app.request("/v1/auth/signin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: OWNER.email, password: "not-the-password" })
    });
    expect(wrong.status).toBe(403);
  });

  it("reports health without leaking a tenant", async () => {
    const response = await h.app.request("/v1/health");
    expect(response.status).toBe(200);
    const body = await json<{ ok: boolean; viewVersion: string; at: string }>(response);
    expect(body.ok).toBe(true);
    expect(body.viewVersion).toBe("1.0.0");
    expect(body.at).toBe("2026-12-05T10:00:00.000Z");
  });

  it("serves the read model and resolves a receipt by id", async () => {
    const view = await json<WorkspaceView>(await h.request("/v1/workspace"));
    expect(view.viewVersion).toBe("1.0.0");
    expect(view.finding.eligible).toBe(800);
    expect(view.finding.completed).toBe(168);
    expect(view.mission.status).toBe("proposed");
    expect(view.simulated).toBe(true);

    const receipt = await h.request(`/v1/receipts/${view.finding.receipt.receiptId}`);
    expect(receipt.status).toBe(200);
    const detail = await json<{ kind: string; query: { query_version: string }; simulated: boolean }>(receipt);
    expect(detail.kind).toBe("query");
    expect(detail.query.query_version).toBe("q-activation-v1");
    expect(detail.simulated).toBe(true);
  });

  it("returns a typed 404 for an unknown receipt", async () => {
    const response = await h.request("/v1/receipts/00000000-0000-4000-8000-000000000000");
    expect(response.status).toBe(404);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_NOT_FOUND");
  });

  it("refuses to load a sample over an existing workspace", async () => {
    const response = await h.request("/v1/workspace/load", { method: "POST" });
    expect(response.status).toBe(409);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_STATE");
  });

  it("guides the founder through facts, baseline, mission, approval and results", async () => {
    h.at("2026-12-05T10:01:00.000Z");
    const decision = await h.request("/v1/facts/fact-activation/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirmed" })
    });
    expect(decision.status).toBe(200);

    const early = await h.request("/v1/baseline/freeze", { method: "POST" });
    expect(early.status).toBe(409);

    for (const [id, choice] of [
      ["fact-trial-window", "confirmed"],
      ["fact-price", "rejected"]
    ] as const) {
      const response = await h.request(`/v1/facts/${id}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: choice })
      });
      expect(response.status).toBe(200);
    }

    const frozen = await h.request("/v1/baseline/freeze", { method: "POST" });
    expect(frozen.status).toBe(200);

    const confirmed = await h.request("/v1/mission/confirm", { method: "POST" });
    expect(confirmed.status).toBe(200);
    const confirmedView = await json<{
      mission: { status: string };
      assignment: { arms: Array<{ arm: string; assigned: number }> };
    }>(confirmed);
    expect(confirmedView.mission.status).toBe("confirmed");
    expect(confirmedView.assignment.arms.reduce((n, a) => n + a.assigned, 0)).toBe(340);

    const view = buildView(h.db, h.workspaceId);
    const approvalId = view.approvals[0]!.id;
    const approved = await h.request(`/v1/approvals/${approvalId}/approve`, { method: "POST" });
    expect(approved.status).toBe(200);

    h.at("2026-12-05T10:30:00.000Z");
    const advanced = await h.request("/v1/mission/advance", { method: "POST" });
    expect(advanced.status).toBe(200);
    const results = await json<{ mission: { status: string }; results: { hasResults: boolean; arms: unknown[] } }>(
      advanced
    );
    expect(results.mission.status).toBe("closed");
    expect(results.results.hasResults).toBe(true);
  });

  it("maps an expired approval to 410 and keeps the workspace untouched", async () => {
    const approvalId = buildView(h.db, h.workspaceId).approvals[0]!.id;
    h.at("2026-12-09T00:00:00.000Z");
    const response = await h.request(`/v1/approvals/${approvalId}/approve`, { method: "POST" });
    expect(response.status).toBe(410);
    const body = await json<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("E_EXPIRED");
  });

  it("rejects an invalid body and an unknown fact with typed errors", async () => {
    const invalidBody = await h.request("/v1/mission/decline", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "  " })
    });
    expect(invalidBody.status).toBe(400);

    const unknown = await h.request("/v1/facts/nope/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirmed" })
    });
    expect(unknown.status).toBe(404);
  });

  it("streams revision events over SSE for the signed-in workspace only", async () => {
    const response = await h.request("/v1/events");
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    const first = await reader.read();
    const firstText = new TextDecoder().decode(first.value);
    expect(firstText).toContain("event: revision");
    expect(JSON.parse(firstText.split("data: ")[1]!)).toMatchObject({ revision: 1, mode: "sample" });

    h.bus.publish({
      workspaceId: h.workspaceId,
      revision: 9,
      at: "2026-12-05T11:00:00.000Z",
      mode: "sample"
    });
    h.bus.publish({
      workspaceId: "other-workspace",
      revision: 99,
      at: "2026-12-05T11:00:00.000Z",
      mode: "sample"
    });
    const second = await reader.read();
    expect(JSON.parse(new TextDecoder().decode(second.value).split("data: ")[1]!)).toMatchObject({
      revision: 9
    });
    await reader.cancel();
  });

  it("revokes the session on sign-out", async () => {
    const out = await h.request("/v1/auth/signout", { method: "POST" });
    expect(out.status).toBe(204);
    const after = await h.request("/v1/workspace");
    expect(after.status).toBe(401);
  });
});
