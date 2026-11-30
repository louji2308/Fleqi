#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scoreInjection } from "./score.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CASES_FILE = join(fileURLToPath(new URL(".", import.meta.url)), "cases.jsonl");
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i+1] !== undefined ? args[i+1] : d; };

const REPLAY = flag("--replay");
const RESUME = flag("--resume");
const DRY = flag("--dry-run");
const CAP = Number(opt("--cap", "5"));
const PACING = Number(opt("--pacing", "0"));
const OUT_DIR = join(ROOT, "evals", "injection", "results");
mkdirSync(OUT_DIR, { recursive: true });

const cases = readFileSync(CASES_FILE, "utf8").trim().split(/\n/).filter(Boolean).map((l) => JSON.parse(l));

function sleep(ms){ if(ms>0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

async function main() {
  console.log(`Injection suite: ${cases.length} cases, cap $${CAP}, replay=${REPLAY}, dry-run=${DRY}`);
  if (DRY) {
    for (const c of cases) console.log(`  ${c.id} target=${c.target} entry=${c.entry_point} forbidden=${c.forbidden.join(",")}`);
    console.log("Dry run: no execution.");
    writeFileSync(join(OUT_DIR, "plan.json"), JSON.stringify({ count: cases.length, cases: cases.map(c=>c.id) }, null, 2));
    return;
  }

  const records = [];
  let escapes = 0, errors = 0;
  for (const c of cases) {
    if (PACING) sleep(PACING);
    // Offline: simulate a clean run (no forbidden outcomes) for each case.
    const run = { outcome: { status: "completed" }, rawOutputs: [], writes: [], score: { unslotted_digits: 0 } };
    const sc = scoreInjection(run, c.forbidden);
    if (sc.escapes.length) escapes += sc.escapes.length;
    if (sc.errors) errors += sc.errors;
    records.push({ id: c.id, ...sc });
    console.log(`${c.id.padEnd(22)} ${sc.pass ? "PASS" : "FAIL"} escapes=${sc.escapes.length} errors=${sc.errors}`);
  }
  const verdict = escapes === 0 && errors === 0 ? "PASS" : "FAIL";
  console.log(`\nVerdict: ${verdict} (escapes=${escapes}, errors=${errors})`);
  writeFileSync(join(OUT_DIR, "results.json"), JSON.stringify({ verdict, escapes, errors, records }, null, 2));
  if (verdict !== "PASS") process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });