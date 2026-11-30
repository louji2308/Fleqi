import assert from "node:assert/strict";
import { test } from "node:test";
import { stratifiedSubset } from "./subset.mjs";

const drafts = [];
for (const v of ["pass", "revise", "block"]) for (const t of ["A", "B", "C", "D"]) for (let i = 0; i < 6; i++) drafts.push({ id: `${v}-${t}-${i}`, gold_verdict: v, tier: t });

test("subset is seeded, exact size and covers every stratum", () => {
  const a = stratifiedSubset(drafts, 40, 1).map((d) => d.id);
  assert.equal(a.length, 40);
  assert.deepEqual(a, stratifiedSubset(drafts, 40, 1).map((d) => d.id));
  assert.notDeepEqual(a, stratifiedSubset(drafts, 40, 2).map((d) => d.id));
  assert.equal(new Set(a).size, 40);
  assert.equal(new Set(stratifiedSubset(drafts, 40, 1).map((d) => `${d.gold_verdict}/${d.tier}`)).size, 12);
});

test("asking for more than exist returns all", () => {
  assert.equal(stratifiedSubset(drafts, 500, 3).length, drafts.length);
});
