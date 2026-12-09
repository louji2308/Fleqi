import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.js";
import { AS_OF, CURRENT_APPROVAL_ID, seedWorkspace } from "../src/seed.js";
import {
  advanceMission,
  approveDraft,
  clearSample,
  confirmMission,
  decideFact,
  declineMission,
  editFact,
  freezeBaseline,
  loadSample,
  resetWorkspace,
  secondIntent,
  undoApproval
} from "../src/commands.js";
import { armTotals, countTouches, holdoutAggregate } from "../src/queries.js";
import { buildView } from "../src/view.js";
import { readPolicy } from "../src/policy.js";
import { capUsage, one } from "../src/queries.js";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  return db;
}

function decideAll(db: ReturnType<typeof store>) {
  db.prepare("UPDATE fact SET status = 'confirmed' WHERE id IN ('fact-activation','fact-trial-window')").run();
  db.prepare("UPDATE fact SET status = 'rejected' WHERE id = 'fact-price'").run();
}

describe("command layer", () => {
  it("refuses to freeze the baseline while a fact is undecided", () => {
    const db = store();
    const result = freezeBaseline(db, { now: AS_OF });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("E_STATE");
  });

  it("freezes only after every fact is decided, and edit requires re-confirmation", () => {
    const db = store();
    decideAll(db);
    expect(freezeBaseline(db, { now: AS_OF }).ok).toBe(true);

    const edited = editFact(db, "fact-activation", "Activation means opening the first project.", { now: AS_OF });
    expect(edited.ok).toBe(false);
  });

  it("confirms a proposed mission into a real assignment and refuses a second confirmation", () => {
    const db = store();
    decideAll(db);
    freezeBaseline(db, { now: AS_OF });
    const confirmed = confirmMission(db, { now: "2026-12-05T09:10:00.000Z" });
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.value.mission.status).toBe("confirmed");
      const arms = confirmed.value.assignment.arms;
      expect(arms.reduce((n, a) => n + a.assigned, 0)).toBe(340);
      expect(confirmed.value.assignment.holdoutCheck.holdoutAssigned).toBe(68);
    }
    const again = confirmMission(db, { now: "2026-12-05T09:11:00.000Z" });
    expect(again.ok).toBe(false);
  });

  it("requires the baseline before a mission can be confirmed", () => {
    const db = store();
    const result = confirmMission(db, { now: AS_OF });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(/baseline/i);
  });

  it("approves within the 48 hour window and refuses after expiry", () => {
    const db = store();
    const ok = approveDraft(db, CURRENT_APPROVAL_ID, { now: "2026-12-05T10:00:00.000Z" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.approvals[0]?.state).toBe("approved");

    const lateDb = store();
    const late = approveDraft(lateDb, CURRENT_APPROVAL_ID, { now: "2026-12-09T00:00:00.000Z" });
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.error.code).toBe("E_EXPIRED");
  });

  it("undo revokes before pickup and a second intent re-approves", () => {
    const db = store();
    approveDraft(db, CURRENT_APPROVAL_ID, { now: "2026-12-05T10:00:00.000Z" });
    const undone = undoApproval(db, CURRENT_APPROVAL_ID, { now: "2026-12-05T10:05:00.000Z" });
    expect(undone.ok).toBe(true);
    if (undone.ok) expect(undone.value.approvals[0]?.state).toBe("revoked");

    const second = secondIntent(db, CURRENT_APPROVAL_ID, { now: "2026-12-05T10:10:00.000Z" });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.value.approvals[0]?.state).toBe("approved");
  });

  it("declines a mission only with a reason", () => {
    const db = store();
    const empty = declineMission(db, "   ", { now: AS_OF });
    expect(empty.ok).toBe(false);
    const declined = declineMission(db, "Forecast below detectable lift.", { now: AS_OF });
    expect(declined.ok).toBe(true);
    if (declined.ok) expect(declined.value.mission.status).toBe("declined");
  });

  it("runs the window: sends to treatment only, closes the mission, derives results", () => {
    const db = store();
    decideAll(db);
    freezeBaseline(db, { now: AS_OF });
    confirmMission(db, { now: "2026-12-05T09:10:00.000Z" });
    approveDraft(db, CURRENT_APPROVAL_ID, { now: "2026-12-05T10:00:00.000Z" });

    const advanced = advanceMission(db, { now: "2026-12-05T10:30:00.000Z" });
    expect(advanced.ok).toBe(true);
    if (!advanced.ok) return;

    const view = advanced.value;
    expect(view.mission.status).toBe("closed");
    expect(view.results.hasResults).toBe(true);
    const treatment = view.assignment.arms.find((a) => a.arm === "treatment");
    expect(countTouches(db, view.mission.id)).toBe(treatment?.assigned);
    const holdout = holdoutAggregate(db, view.mission.id);
    expect(holdout.messages).toBe(0);

    const missionId = view.mission.id;
    const missionWindow = one<{ window_start: string; window_end: string }>(
      db,
      "SELECT window_start, window_end FROM mission WHERE id = ?",
      missionId
    )!;
    // The window is the mission's real dates, not a hand-typed label.
    expect(view.results.window).toBe(
      `${missionWindow.window_start.slice(0, 10)} → ${missionWindow.window_end.slice(0, 10)}`
    );
    const arms = armTotals(db, missionId, missionWindow.window_start, missionWindow.window_end);
    expect(arms.find((a) => a.arm === "treatment")?.paid).toBeGreaterThan(0);
    expect(view.results.estimate.value).not.toBe(0);
  });

  it("refuses to advance without an approval", () => {
    const db = store();
    decideAll(db);
    freezeBaseline(db, { now: AS_OF });
    confirmMission(db, { now: "2026-12-05T09:10:00.000Z" });
    const result = advanceMission(db, { now: "2026-12-05T10:30:00.000Z" });
    expect(result.ok).toBe(false);
  });

  it("caps a contact at one send per seven days", () => {
    const db = store();
    const workspace = buildView(db).workspace.id;
    const touched = one<{ account_id: string; sent_at: string }>(
      db,
      `SELECT t.account_id, t.sent_at FROM touch t
       WHERE t.workspace_id = ? ORDER BY t.sent_at DESC LIMIT 1`,
      workspace
    )!;
    const usage = capUsage(db, touched.account_id, "2026-12-05T09:00:00.000Z");
    expect(usage.last7Days).toBe(1);
    expect(usage.last30Days).toBe(2);
  });

  it("reset returns a fresh sample with the same numbers", () => {
    const db = store();
    decideAll(db);
    freezeBaseline(db, { now: AS_OF });
    const before = buildView(db).finding.eligible;
    const reset = resetWorkspace(db, { now: AS_OF });
    expect(reset.ok).toBe(true);
    if (reset.ok) {
      expect(reset.value.finding.eligible).toBe(before);
      expect(reset.value.workspace.baselineFrozen).toBe(false);
      expect(reset.value.facts.some((f) => f.status === "proposed")).toBe(true);
    }
  });

  it("clears only the sample, leaving an empty live workspace, and refuses on live data", () => {
    const db = store();
    const cleared = clearSample(db, { now: AS_OF });
    expect(cleared.ok).toBe(true);
    const workspace = one<{ mode: string }>(db, "SELECT mode FROM workspace");
    expect(workspace?.mode).toBe("live");
    expect(Number((one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM account"))?.n)).toBe(0);
    expect(Number((one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM fact"))?.n)).toBe(0);

    const again = clearSample(db, { now: AS_OF });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("E_STATE");

    // The labelled sample can be loaded again explicitly after clearing.
    const reloaded = loadSample(db, { now: AS_OF });
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) expect(reloaded.value.mode).toBe("sample");
  });
});
