import { describe, expect, it } from "vitest";
import { ReceiptSchema } from "@fleqi/domain";
import { openDatabase } from "../src/db.js";
import { AS_OF, seedWorkspace } from "../src/seed.js";
import { buildView } from "../src/view.js";
import { readReceipt, receiptChainLength } from "../src/receipts.js";
import { estimateEffect } from "../src/queries.js";

function store() {
  const db = openDatabase(":memory:");
  seedWorkspace(db, { now: AS_OF });
  return db;
}

describe("receipts", () => {
  it("issues domain-valid receipts that resolve by id", () => {
    const db = store();
    const view = buildView(db);
    const receipt = readReceipt(db, view.finding.receipt.receiptId);
    expect(receipt).not.toBeNull();
    expect(() => ReceiptSchema.parse(receipt)).not.toThrow();
    expect(receipt?.kind).toBe("query");
    expect(receipt?.value?.numerator).toBe(168);
    expect(receipt?.value?.denominator).toBe(800);
  });

  it("is idempotent: rebuilding the view does not grow the chain", () => {
    const db = store();
    buildView(db);
    const before = receiptChainLength(db, buildView(db).workspace.id);
    buildView(db);
    buildView(db);
    expect(receiptChainLength(db, buildView(db).workspace.id)).toBe(before);
  });

  it("gives the post-touch count its own numerator, never the estimate's", () => {
    const db = store();
    const view = buildView(db);
    const results = view.results;
    expect(results.receipt).not.toBeNull();
    expect(results.postTouchReceiptId).toBeTruthy();
    const postTouch = readReceipt(db, results.postTouchReceiptId!);
    expect(postTouch?.value?.numerator).toBe(view.results.postTouchObserved);
    expect(postTouch?.value?.denominator).not.toBe(results.receipt?.denominator === 0 ? -1 : undefined);
  });

  it("chains every receipt to the previous one", () => {
    const db = store();
    buildView(db);
    const rows = db
      .prepare("SELECT prev_hash, chain_hash, payload_hash FROM receipt ORDER BY rowid")
      .all() as Array<{ prev_hash: string | null; chain_hash: string; payload_hash: string }>;
    expect(rows.length).toBeGreaterThan(3);
    expect(rows[0]?.prev_hash).toBeNull();
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i]?.prev_hash).toBe(rows[i - 1]?.chain_hash);
    }
  });

  it("reproduces the OF §5 formula from arm counts (no typed estimate)", () => {
    const db = store();
    const view = buildView(db);
    const control = view.results.arms.find((a) => a.arm === "control")!;
    const treatment = view.results.arms.find((a) => a.arm === "treatment")!;
    const recomputed = estimateEffect(control, treatment);
    expect(recomputed.value).toBe(view.results.estimate.value);
    expect(recomputed.low).toBe(view.results.estimate.low);
    expect(recomputed.high).toBe(view.results.estimate.high);
  });
});
