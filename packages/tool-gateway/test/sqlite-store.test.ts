import { describe, expect, it } from "vitest";
import { openDatabase } from "@fleqi/workspace";
import { AS_OF, WORKSPACE_ID, seedWorkspace } from "@fleqi/workspace";
import { createSqliteToolStore } from "../src/sqlite-store.js";
import type { ToolExecutionContext } from "../src/gateway.js";

/**
 * The product tool store is exercised directly here (the gateway's own tests
 * cover authorisation). Every check is about real rows: workspace scoping,
 * stored writes, and the isolated query sandbox.
 */

const OTHER_WS = "22222222-2222-4222-8222-222222222222";

function context(workspaceId: string, tool: string, input: unknown): ToolExecutionContext {
  return { claims: { workspace_id: workspaceId } as ToolExecutionContext["claims"], tool, input } as ToolExecutionContext;
}

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  db.prepare(
    `INSERT INTO workspace (id, name, founder, plan, mode, as_of, revision, fixture_id, rng_seed, fixture_sha256, database_path, created_at)
     VALUES (?, 'Other', 'other@acme.test', 'pro', 'live', ?, 0, 'other', '1', ?, 'other.db', ?)`
  ).run(OTHER_WS, AS_OF, "0".repeat(64), AS_OF);
  db.prepare(
    `INSERT INTO account (id, workspace_id, alias, seats, signed_up_at, activated_at, cohort, source_as_of)
     VALUES ('other-account', ?, 'other@elsewhere.test', 1, ?, NULL, 'window', ?)`
  ).run(OTHER_WS, AS_OF, AS_OF);
  return { db, tools: createSqliteToolStore(db) };
}

describe("product tool store", () => {
  it("searches only this workspace's rows", async () => {
    const { tools } = store();
    const result = await tools.execute(context(WORKSPACE_ID, "search_sources", { query: "account", limit: 50 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const page = result.value as { items: Array<{ excerpt: string }>; total: number };
    expect(page.total).toBeGreaterThan(0);
    expect(page.items.some((item) => item.excerpt.includes("other@elsewhere.test"))).toBe(false);
  });

  it("writes proposed facts in the workspace and returns inferred ids", async () => {
    const { db, tools } = store();
    const result = await tools.execute(
      context(WORKSPACE_ID, "propose_fact", {
        section: "facts",
        kind: "fact",
        statement: "Accounts activate after connecting a dashboard.",
        citations: [
          {
            source_document_id: "11111111-1111-4111-8111-111111111111",
            chunk_id: "33333333-3333-4333-8333-333333333333",
            quote_start: 0,
            quote_end: 5
          }
        ],
        from_third_party_text: false,
        simulated: false
      })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const value = result.value as { fact_version_id: string; state: string };
    expect(value.state).toBe("inferred");
    const row = db
      .prepare("SELECT workspace_id, state FROM agent_brain_fact WHERE id = ?")
      .get(value.fact_version_id) as { workspace_id: string; state: string };
    expect(row).toEqual({ workspace_id: WORKSPACE_ID, state: "inferred" });
  });

  it("runs a stored query in isolation: own rows only, read-only", async () => {
    const { db, tools } = store();
    const ownAlias = (db.prepare("SELECT alias FROM account WHERE workspace_id = ? LIMIT 1").get(WORKSPACE_ID) as { alias: string }).alias;
    const safe = "a".repeat(64);
    db.prepare(
      `INSERT INTO agent_saved_query (query_id, proposal_id, workspace_id, diagnostic_id, title, rationale, sql, params_schema_json, state, created_at)
       VALUES (?, ?, ?, 'C01', 'Accounts', 'test', 'SELECT alias FROM account', '{}', 'approved', ?)`
    ).run(safe, "p-1", WORKSPACE_ID, AS_OF);

    const run = await tools.execute(context(WORKSPACE_ID, "run_saved_query", { query_id: safe }));
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    const rows = (run.value as { rows: Array<{ alias: string }> }).rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.alias !== "other@elsewhere.test")).toBe(true);
    expect(rows.some((row) => row.alias === ownAlias)).toBe(true);

    // A query that tries to write fails; the product database is never touched.
    db.prepare("UPDATE agent_saved_query SET sql = ? WHERE query_id = ?").run("DELETE FROM account", safe);
    const denied = await tools.execute(context(WORKSPACE_ID, "run_saved_query", { query_id: safe }));
    expect(denied.ok).toBe(false);
    expect((db.prepare("SELECT COUNT(*) AS n FROM account").get() as { n: number }).n).toBeGreaterThan(1);
  });

  it("turns a written finding into ranked findings, measurability and a mission card", async () => {
    const { db, tools } = store();
    const q = "b".repeat(64);
    const finding = await tools.execute(
      context(WORKSPACE_ID, "write_finding", {
        diagnostic_id: "C01",
        query_id: q,
        explanation: "Accounts stall after signup because activation needs a project. Most never create one.",
        slots: [],
        simulated: false
      })
    );
    expect(finding.ok).toBe(true);
    if (!finding.ok) return;
    const findingId = (finding.value as { finding_id: string }).finding_id;

    const ranked = await tools.execute(context(WORKSPACE_ID, "get_ranked_findings", {}));
    expect(ranked.ok && (ranked.value as { items: Array<{ finding_id: string }> }).items[0]?.finding_id).toBe(findingId);

    const measurability = await tools.execute(context(WORKSPACE_ID, "get_measurability", { finding_id: findingId }));
    expect(measurability.ok).toBe(true);
    if (!measurability.ok) return;
    const band = (measurability.value as { forecast_bands: Array<{ forecast_band_id: string }> }).forecast_bands[0]!.forecast_band_id;

    const menu = await tools.execute(context(WORKSPACE_ID, "get_offer_menu", {}));
    expect(menu.ok && (menu.value as { plays: unknown[] }).plays.length).toBeGreaterThan(0);

    const card = await tools.execute(
      context(WORKSPACE_ID, "create_mission_card", {
        type: "execute",
        finding_id: findingId,
        hypothesis: "A setup nudge lifts activation.",
        conversion_state: "new",
        play_id: "activation-nudge",
        offer_id: null,
        metric_id: "activation-rate",
        segment_id: "window",
        forecast_band_id: band,
        plan: { runs_planned: 1 },
        skip_reason: null,
        grounds: { judgement: "The finding and the band support one run.", receipt_ids: [] }
      })
    );
    expect(card.ok).toBe(true);
    if (!card.ok) return;
    const missionId = (card.value as { mission_id: string }).mission_id;
    const status = await tools.execute(context(WORKSPACE_ID, "get_mission_status", { mission_id: missionId }));
    expect(status.ok).toBe(true);
    if (!status.ok) return;
    expect((status.value as { missions: Array<{ mission_id: string; play_id: string }> }).missions[0]).toMatchObject({
      mission_id: missionId,
      play_id: "activation-nudge"
    });
    expect((db.prepare("SELECT COUNT(*) AS n FROM mission WHERE id = ?").get(missionId) as { n: number }).n).toBe(1);
  });

  it("refuses a write tool it does not serve instead of pretending", async () => {
    const { tools } = store();
    const result = await tools.execute(context(WORKSPACE_ID, "write_template", { play_id: "activation-nudge", step_id: "step-1", subject: "Hi", blocks: [{ kind: "free_line" }] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("E_SCOPE_DENIED");
  });
});
