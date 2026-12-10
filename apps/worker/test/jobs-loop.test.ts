import { describe, expect, it } from "vitest";
import { AS_OF, openDatabase, seedWorkspace } from "@fleqi/workspace";
import { runLoop, tick } from "../src/jobs/loop.js";

const HOUR = 60 * 60 * 1000;

describe("worker job loop", () => {
  it("runs due jobs once and sees nothing left after a restart", async () => {
    const db = openDatabase(":memory:");
    seedWorkspace(db, { now: AS_OF });
    const later = new Date(Date.parse(AS_OF) + 49 * HOUR).toISOString();

    const results = await tick({ db, workerId: "w1", now: () => later });
    const expiry = results.find((result) => result.kind === "approval_expiry");
    expect(expiry?.outcome).toBe("done");

    // A new process with a new worker id finds no claimable work.
    expect(await tick({ db, workerId: "w2", now: () => later })).toEqual([]);
  });

  it("runs exactly maxTicks ticks then stops", async () => {
    const db = openDatabase(":memory:");
    seedWorkspace(db, { now: AS_OF });
    let ticks = 0;
    await runLoop({
      db,
      workerId: "w1",
      intervalMs: 0,
      maxTicks: 2,
      onTick: () => {
        ticks += 1;
      }
    });
    expect(ticks).toBe(2);
  });

  it("stops when the signal aborts", async () => {
    const db = openDatabase(":memory:");
    seedWorkspace(db, { now: AS_OF });
    const abort = new AbortController();
    let ticks = 0;
    const loop = runLoop({
      db,
      workerId: "w1",
      intervalMs: 0,
      signal: abort.signal,
      onTick: () => {
        ticks += 1;
        abort.abort();
      }
    });
    await loop;
    expect(ticks).toBe(1);
  });
});
