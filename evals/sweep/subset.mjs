/** Seeded stratified pick across gold verdict x tier of the drafts the model decides. */
export function stratifiedSubset(drafts, n, seed) {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const strata = new Map();
  for (const d of drafts) {
    const key = `${d.gold_verdict}/${d.tier}`;
    strata.set(key, [...(strata.get(key) ?? []), d]);
  }
  const lists = [...strata.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, list]) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  });
  const picked = [];
  while (picked.length < n && lists.some((l) => l.length > 0)) for (const l of lists) if (l.length > 0 && picked.length < n) picked.push(l.shift());
  return picked;
}
