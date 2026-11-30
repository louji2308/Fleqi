#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { indexRecordings } from "../recordings-index/lib.mjs";

/**
 * Cost report (A6.8, plan 16.5): spend ledger joined to the recordings by request id, plus every results.json
 * under evals/**. Offline; reads the ledger and result files only, never the key.
 *
 *   node evals/cost/report.mjs [--ledger <path>] [--out evals/cost/REPORT.md]
 */

export const CEILING_USD = 100;
export const STOPS = [60, 80, 95];
/** Plan 16.5 allocations. */
export const ALLOCATION = { A2: 1, A3: 10, A4: 15, A5: 20, A6: 24, Reserve: 30 };

const posix = (p) => p.split(sep).join("/");
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const usd = (n) => `$${n.toFixed(4)}`;
const pct = (n) => `${(n * 100).toFixed(1)}%`;

export function parseLedger(text) {
  return text.split(/\r?\n/).filter((l) => l.trim() !== "").map((l) => JSON.parse(l)).filter((r) => r.kind === "call");
}

/** Plan wave of a recording (suite/wave) or of an unattributed call. */
export function planWave(suite, wave, promptRef) {
  if (suite === undefined) return promptRef?.startsWith("preflight") ? "A2" : "Unattributed";
  if (suite === "chain" || wave.startsWith("sweep-")) return "A6";
  if (suite === "critic") return "A5";
  if (wave.startsWith("a3")) return "A3";
  if (wave.startsWith("a4")) return "A4";
  return "Unattributed";
}

const agentOf = (promptRef) => (promptRef ?? "unknown").split(".")[0];

function add(map, key, c) {
  const e = map.get(key) ?? { calls: 0, cost: 0, input: 0, output: 0, cache_read: 0, cache_write: 0 };
  e.calls += 1;
  e.cost += c.costUsd;
  e.input += c.usage.input_tokens;
  e.output += c.usage.output_tokens;
  e.cache_read += c.usage.cache_read_input_tokens;
  e.cache_write += c.usage.cache_creation_input_tokens;
  map.set(key, e);
}

export function* findResultFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* findResultFiles(p);
    else if (/^(results|result)(\.replay)?\.json$/.test(e.name) && p.includes(`${sep}results${sep}`)) yield p;
  }
}

/** Per-wave record from a results file; chain results also yield per-lead cost. */
export function readResultFile(root, file) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const rel = posix(relative(root, file));
  const replay = /\.replay\.json$/.test(rel);
  const s = doc.summary ?? {};
  const wave = rel.split("/").slice(-2)[0];
  const suite = rel.split("/")[1];
  const out = { file: rel, suite, wave, replay, mode: s.mode ?? null, estimate_sum: s.totals?.cost_usd_estimate_sum ?? s.cost_usd_estimate_sum ?? null, ledger_delta: s.spend?.ledger_delta_usd ?? null, leads: null, mission_id: null, verdict: null };
  if (suite === "chain") {
    out.mission_id = doc.mission_id ?? s.mission_id ?? null;
    out.verdict = doc.verdict ?? s.verdict ?? null;
    const runs = (doc.steps ?? []).flatMap((st) => st.runs ?? []).filter((r) => r.lead);
    const leads = new Map();
    for (const r of runs) {
      const e = leads.get(r.lead) ?? { lead: r.lead, runs: 0, estimate_usd: 0, treatment: true };
      e.runs += 1;
      e.estimate_usd += r.llm?.cost_usd_estimate ?? 0;
      if (r.checks?.lead_is_treatment === false) e.treatment = false;
      leads.set(r.lead, e);
    }
    out.leads = [...leads.values()].map((l) => ({ ...l, estimate_usd: r6(l.estimate_usd) }));
  }
  return out;
}

export function buildReport({ ledger, entries, results }) {
  const byRequest = new Map();
  let duplicates = 0;
  for (const e of entries) {
    if (e.request_id === null) continue;
    if (byRequest.has(e.request_id)) duplicates += 1;
    else byRequest.set(e.request_id, e);
  }
  const perWave = new Map();
  const perPlanWave = new Map();
  const perAlias = new Map();
  const perPrompt = new Map();
  const perChain = new Map();
  const all = new Map();
  for (const c of ledger) {
    const rec = byRequest.get(c.requestId);
    const suite = rec?.suite;
    const wave = rec ? `${rec.suite}/${rec.wave}` : "unattributed";
    add(perWave, wave, c);
    add(perPlanWave, planWave(suite, rec?.wave ?? "", c.promptRef), c);
    add(perAlias, `${c.alias} (${c.modelId})`, c);
    add(perPrompt, `${agentOf(c.promptRef)} / ${c.promptRef}`, c);
    add(all, "all", c);
    if (suite === "chain") add(perChain, rec.wave, c);
  }
  const total = all.get("all") ?? { calls: 0, cost: 0, input: 0, output: 0, cache_read: 0, cache_write: 0 };
  const cumulative = ledger.length === 0 ? 0 : Math.max(...ledger.map((c) => c.cumulativeUsd ?? 0));
  const spent = Math.max(cumulative, total.cost);
  const allocations = Object.entries(ALLOCATION).map(([wave, allocated]) => {
    const used = wave === "Reserve" ? (perPlanWave.get("Unattributed")?.cost ?? 0) : (perPlanWave.get(wave)?.cost ?? 0);
    return { wave, allocated, used: r6(used), remaining: r6(allocated - used) };
  });
  return {
    perWave, perPlanWave, perAlias, perPrompt, perChain, total, spent, remaining: r6(CEILING_USD - spent),
    allocations, unmatched_request_ids: ledger.filter((c) => !byRequest.has(c.requestId)).length,
    duplicate_request_ids_in_recordings: duplicates, results
  };
}

const cacheShare = (e) => {
  const denom = e.input + e.cache_read + e.cache_write;
  return denom === 0 ? 0 : e.cache_read / denom;
};

function table(title, map, firstHeader) {
  const L = [`### ${title}`, "", `| ${firstHeader} | Calls | Cost | Input | Output | Cache read | Cache write | Cache-read share |`, "|---|---|---|---|---|---|---|---|"];
  for (const [k, e] of [...map.entries()].sort((a, b) => b[1].cost - a[1].cost)) {
    L.push(`| ${k} | ${e.calls} | ${usd(e.cost)} | ${e.input} | ${e.output} | ${e.cache_read} | ${e.cache_write} | ${pct(cacheShare(e))} |`);
  }
  L.push("");
  return L;
}

export function renderReport(rep, generatedAt = new Date().toISOString()) {
  const L = [];
  L.push("# Spend and cost report (A6.8)");
  L.push("");
  L.push(`Generated ${generatedAt}. Offline: spend ledger joined to recordings by request id, plus results files. Simulated Kestrel inputs only (ND-08).`);
  L.push("");
  L.push("## Ceiling");
  L.push("");
  const stop = STOPS.filter((s) => rep.spent >= s).pop();
  L.push(`- Spent ${usd(rep.spent)} of $${CEILING_USD} over ${rep.total.calls} ledger calls; **remaining ${usd(rep.remaining)}**.${stop === undefined ? "" : ` Stop line $${stop} reached.`}`);
  L.push(`- Stops: $60 report to the user, $80 gate-critical only, $95 all chargeable calls stop (plan 16.5).`);
  L.push(`- Cache-read share of input-side tokens: ${pct(cacheShare(rep.total))} (read ${rep.total.cache_read}, written ${rep.total.cache_write}, uncached input ${rep.total.input}); output tokens ${rep.total.output}.`);
  L.push(`- Calls not matched to a recording by request id: ${rep.unmatched_request_ids} (preflight, aborted or unrecorded calls).`);
  L.push("");
  L.push("## Per-wave allocation (plan 16.5)");
  L.push("");
  L.push("| Wave | Allocation | Used | Remaining |");
  L.push("|---|---|---|---|");
  for (const a of rep.allocations) L.push(`| ${a.wave}${a.wave === "Reserve" ? " (unattributed spend shown here)" : ""} | $${a.allocated} | ${usd(a.used)} | ${usd(a.remaining)}${a.remaining < 0 ? " OVER" : ""} |`);
  L.push("");
  L.push("## Spend per wave");
  L.push("");
  L.push(...table("By suite / wave", rep.perWave, "Wave"));
  L.push("## Spend per alias and model");
  L.push("");
  L.push(...table("By alias", rep.perAlias, "Alias (model)"));
  L.push("## Spend per agent and prompt");
  L.push("");
  L.push(...table("By agent / prompt ref", rep.perPrompt, "Agent / prompt"));
  L.push("## Spend per chain run");
  L.push("");
  const chains = rep.results.filter((r) => r.suite === "chain" && !r.replay);
  L.push("| Run | Mission | Verdict | Ledger spend | Ledger calls | Result cost estimate |");
  L.push("|---|---|---|---|---|---|");
  for (const [run, e] of [...rep.perChain.entries()].sort()) {
    const res = chains.find((r) => r.wave === run);
    L.push(`| ${run} | ${res?.mission_id ?? "-"} | ${res?.verdict ?? "-"} | ${usd(e.cost)} | ${e.calls} | ${res?.estimate_sum === null || res === undefined ? "-" : usd(res.estimate_sum)} |`);
  }
  L.push("");
  L.push("## Per eligible (treatment) account in the chain runs");
  L.push("");
  L.push("Result-file estimates per lead (follow-up, messenger, critic, reply runs). Shared steps (Brain, Analyst, Orchestrator) are not per account. Runs resumed from recordings report 0 for the calls they replayed, so these are floors; the ledger above is the spend of record.");
  L.push("");
  for (const res of chains.filter((r) => r.leads !== null)) {
    L.push(`### ${res.wave}`);
    L.push("");
    L.push("| Account | Treatment | Runs | Estimated cost |");
    L.push("|---|---|---|---|");
    for (const l of res.leads) L.push(`| ${l.lead} | ${l.treatment ? "yes" : "NO"} | ${l.runs} | ${usd(l.estimate_usd)} |`);
    const treat = res.leads.filter((l) => l.treatment);
    const sum = treat.reduce((a, l) => a + l.estimate_usd, 0);
    L.push("");
    L.push(`Treatment accounts ${treat.length}; total ${usd(sum)}; mean per account ${treat.length === 0 ? "n/a" : usd(sum / treat.length)}.`);
    L.push("");
  }
  L.push("## Results files");
  L.push("");
  L.push("| File | Mode | Result cost estimate | Result ledger delta |");
  L.push("|---|---|---|---|");
  for (const r of rep.results) L.push(`| ${r.file} | ${r.mode ?? "-"} | ${r.estimate_sum === null ? "-" : usd(r.estimate_sum)} | ${r.ledger_delta === null ? "-" : usd(r.ledger_delta)} |`);
  L.push("");
  return `${L.join("\n")}\n`;
}

function main() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const args = process.argv.slice(2);
  const option = (n, d) => {
    const i = args.indexOf(n);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
  };
  const ledgerPath = option("--ledger", join(homedir(), ".fleqi", "spend-ledger.jsonl"));
  if (!existsSync(ledgerPath)) throw new Error(`spend ledger not found at ${ledgerPath}`);
  const ledger = parseLedger(readFileSync(ledgerPath, "utf8"));
  const { entries } = indexRecordings(root);
  const results = [...findResultFiles(join(root, "evals"))].map((f) => readResultFile(root, f)).sort((a, b) => (a.file < b.file ? -1 : 1));
  const rep = buildReport({ ledger, entries, results });
  const md = renderReport(rep);
  writeFileSync(option("--out", join(root, "evals", "cost", "REPORT.md")), md, "utf8");
  console.log(`spent ${usd(rep.spent)}, remaining ${usd(rep.remaining)}; ${ledger.length} calls, ${rep.unmatched_request_ids} unmatched`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
