import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.js";
import { AS_OF, PRIOR_MISSION_ID, seedWorkspace } from "../src/seed.js";
import { activationStats, armTotals, holdoutAggregate, segmentAccounts, sourceRowCounts } from "../src/queries.js";
import { buildView, latestAssignedMission } from "../src/view.js";
import { readPolicy } from "../src/policy.js";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  return db;
}

describe("Kestrel seed", () => {
  it("produces exactly 800 eligible trials with 168 activated", () => {
    const db = store();
    const stats = activationStats(
      db,
      buildView(db).workspace.id,
      readPolicy(db, "finding.window_start"),
      readPolicy(db, "finding.window_end")
    );
    expect(stats.eligible).toBe(800);
    expect(stats.completed).toBe(168);
    expect(stats.soloEligible).toBe(400);
    expect(stats.soloCompleted).toBe(60);
    expect(stats.teamEligible).toBe(400);
    expect(stats.teamCompleted).toBe(108);
  });

  it("derives the two mission segments from the same rows", () => {
    const db = store();
    const start = readPolicy(db, "finding.window_start");
    const end = readPolicy(db, "finding.window_end");
    const workspace = buildView(db).workspace.id;
    expect(segmentAccounts(db, workspace, "solo_stalled", start, end)).toHaveLength(340);
    // 292 team accounts stalled when the prior mission was confirmed; 14 of
    // them paid during its window, so the live query now returns 278.
    expect(segmentAccounts(db, workspace, "team_stalled", start, end)).toHaveLength(278);
  });

  it("splits the prior mission into holdout/control/treatment with no holdout contact", () => {
    const db = store();
    const view = buildView(db);
    // The read model's assignment belongs to the current mission, which is
    // still proposed; the prior closed mission keeps its immutable split.
    expect(view.assignment.arms).toEqual([]);
    expect(latestAssignedMission(db)?.id).toBe(PRIOR_MISSION_ID);
    const start = readPolicy(db, "finding.window_start");
    const end = readPolicy(db, "finding.window_end");
    const prior = armTotals(db, PRIOR_MISSION_ID, start, end);
    expect(prior).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ arm: "holdout", assigned: 58 }),
        expect.objectContaining({ arm: "control", assigned: 117 }),
        expect.objectContaining({ arm: "treatment", assigned: 117 })
      ])
    );
    const holdout = holdoutAggregate(db, PRIOR_MISSION_ID);
    expect(holdout.messages).toBe(0);
    expect(holdout.tasks).toBe(0);
  });

  it("reports source row counts from the tables, not from a typed label", () => {
    const db = store();
    const counts = sourceRowCounts(db, buildView(db).workspace.id);
    expect(counts.crm).toBe(1240);
    expect(counts.billing).toBe(310);
    expect(counts.usage).toBeGreaterThan(1240);
  });

  it("is deterministic: two seeds produce identical view numbers", () => {
    const a = buildView(store());
    const b = buildView(store());
    expect(a.finding.eligible).toBe(b.finding.eligible);
    expect(a.results.arms).toEqual(b.results.arms);
    expect(a.results.estimate).toEqual(b.results.estimate);
  });

  it("does not let a holdout account receive a touch", () => {
    const db = store();
    const mission = buildView(db);
    const holdout = holdoutAggregate(db, mission.finding.missionId);
    expect(holdout.messages).toBe(0);
  });
});
