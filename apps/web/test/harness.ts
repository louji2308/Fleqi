import {
  advanceMission,
  approveDraft,
  buildView,
  confirmMission,
  createEmptyWorkspace,
  decideFact,
  declineMission,
  editFact,
  freezeBaseline,
  loadSample,
  openDatabase,
  resetWorkspace,
  secondIntent,
  undoApproval,
  WORKSPACE_ID
} from "@fleqi/workspace";
import type { WorkspaceView } from "@fleqi/workspace/contract";
import type { CommandOutcome, WorkspaceClient, WorkspaceCommand } from "../src/data/client";

/**
 * Screen-test harness: the SPA is exercised against the real command layer and
 * the real SQLite store, not a hand-written fixture. Nothing touches the
 * network, and every command runs through the same validation the API calls.
 *
 * The clock is pinned inside the seeded approval window so the queued draft can
 * be approved, undone and re-authorised deterministically.
 */
export const TEST_NOW = "2026-12-05T10:00:00.000Z";

export type Harness = {
  client: WorkspaceClient;
  view: WorkspaceView;
};

export function createHarness(): Harness {
  const db = openDatabase(":memory:");
  createEmptyWorkspace(db, { workspaceId: WORKSPACE_ID, name: "Kestrel", founder: "Priya", now: TEST_NOW });
  const seeded = loadSample(db, { now: TEST_NOW });
  if (!seeded.ok) throw new Error(seeded.error.message);

  let latest = seeded.value;

  const run = async (command: WorkspaceCommand): Promise<CommandOutcome> => {
    const result = (() => {
      switch (command.type) {
        case "loadSample":
          return loadSample(db, { now: TEST_NOW });
        case "resetWorkspace":
          return resetWorkspace(db, { now: TEST_NOW });
        case "clearSample":
          // The provider resolves this through `WorkspaceClient.clearSample`;
          // the harness has no empty read model to return.
          return {
            ok: false,
            error: { code: "E_STATE", message: "clearSample is resolved by the provider." }
          } as const;
        case "importSource":
          // The screen harness has no connector; the API tests cover real imports.
          return {
            ok: false,
            error: { code: "E_STATE", message: "The test harness has no connector." }
          } as const;
        case "runAnalysis":
          // The screen harness has no model; the analysis package tests cover it.
          return {
            ok: false,
            error: { code: "E_STATE", message: "The test harness has no model." }
          } as const;
        case "reviewDraft":
          return {
            ok: false,
            error: { code: "E_STATE", message: "The test harness has no model." }
          } as const;
        case "decideFact":
          return decideFact(db, command.id, command.decision, { now: TEST_NOW });
        case "editFact":
          return editFact(db, command.id, command.statement, { now: TEST_NOW });
        case "freezeBaseline":
          return freezeBaseline(db, { now: TEST_NOW });
        case "confirmMission":
          return confirmMission(db, { now: TEST_NOW });
        case "declineMission":
          return declineMission(db, command.reason, { now: TEST_NOW });
        case "advanceMission":
          return advanceMission(db, { now: TEST_NOW });
        case "approve":
          return approveDraft(db, command.id, { now: TEST_NOW });
        case "sendApproval":
          // Delivery is covered by @fleqi/sender and @fleqi/api tests.
          return {
            ok: false,
            error: { code: "E_STATE", message: "The harness does not script live sends." }
          } as const;
        case "undo":
          return undoApproval(db, command.id, { now: TEST_NOW });
        case "secondIntent":
          return secondIntent(db, command.id, { now: TEST_NOW });
      }
    })();
    if (!result.ok) return { ok: false, error: result.error };
    latest = result.value;
    return { ok: true, view: result.value };
  };

  return {
    client: {
      initial: async () => buildView(db),
      run,
      subscribe: () => () => {}
    },
    get view() {
      return latest;
    }
  };
}
