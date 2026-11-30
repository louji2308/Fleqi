#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENTS, DEFAULTS, LEVELS, loadRows, pinLevel, renderTable } from "./lib.mjs";

/**
 * A6.8 effort sweep: critic.review and orchestrator.decide at low / medium / high.
 *
 *   node evals/sweep/run.mjs --dry-run           token-count projection per level (count_tokens only, no completion)
 *   node evals/sweep/run.mjs --cap 12 [--resume]  live: one wave per (agent, level), recorded; the lead runs this
 *   node evals/sweep/run.mjs --report-only       rebuild the table from existing results, no network
 *
 * Each level is a separate wave (sweep-critic-<level>, sweep-orch-<level>) driven by the existing runners with
 * --effort-override, so every call still goes through runAgent. Options: --agent critic|orchestrator|both,
 * --levels low,medium,high, --subset 40, --seed 1, --orch-runs 3, --pace-ms 4000, --cap (total, split evenly per wave).
 */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const option = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};

const DRY = flag("--dry-run");
const REPORT_ONLY = flag("--report-only");
const RESUME = flag("--resume");
const CAP = Number(option("--cap", "12"));
const SUBSET = option("--subset", "40");
const SEED = option("--seed", "1");
const ORCH_RUNS = option("--orch-runs", "3");
const PACE = option("--pace-ms", "4000");
const which = option("--agent", "both");
const levels = option("--levels", LEVELS.join(",")).split(",").filter((l) => LEVELS.includes(l));
const agents = which === "both" ? ["critic", "orchestrator"] : [which];
if (!agents.every((a) => a in AGENTS)) throw new Error("--agent must be critic, orchestrator or both");

function criticBudget() {
  const p = join(ROOT, "evals", "critic", "results", "a5-v1.6", "results.json");
  if (!existsSync(p)) return "16000";
  return String(JSON.parse(readFileSync(p, "utf8")).summary.critic_run_token_budget?.eval ?? 16000);
}

function commandFor(agent, level, cap) {
  const common = ["--wave", AGENTS[agent].wave(level), "--effort-override", level, "--cap", String(cap), "--pace-ms", PACE];
  if (agent === "critic") {
    return ["evals/critic/run/run.mjs", ...common, "--subset", SUBSET, "--seed", SEED, "--critic-budget", criticBudget(), "--max-misses", "200", ...(RESUME ? ["--resume"] : []), ...(DRY ? ["--dry-run"] : [])];
  }
  return ["evals/agents/run/run.mjs", ...common, "--orch-runs", ORCH_RUNS, ...(RESUME ? ["--resume"] : []), ...(DRY ? ["--dry-run"] : [])];
}

function runChild(cmd) {
  const r = spawnSync(process.execPath, cmd, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  return { code: r.status ?? 1, out: r.stdout ?? "" };
}

const money = (s) => Number(s);
function parseProjection(agent, out) {
  if (agent === "critic") {
    const m = /projected total \$([\d.]+).*?worst case \$([\d.]+)/.exec(out);
    return m ? { projected_usd: money(m[1]), worst_case_usd: money(m[2]), note: "400 output tokens assumed per call; higher effort emits more" } : null;
  }
  const m = /projected total \$([\d.]+); max-output worst case: planned \$([\d.]+), strict \$([\d.]+)/.exec(out);
  return m ? { projected_usd: money(m[1]), worst_case_usd: money(m[2]), strict_worst_case_usd: money(m[3]), note: "whole orchestrator run (shortlist + decide) at 3000 output tokens per call" } : null;
}

function main() {
  const outDir = join(ROOT, "evals", "sweep", "results");
  if (!REPORT_ONLY) {
    const waves = agents.length * levels.length;
    const perWave = Math.round((CAP / waves) * 10000) / 10000;
    const projections = [];
    for (const agent of agents) {
      for (const level of levels) {
        console.log(`\n== ${agent} @ ${level} (wave ${AGENTS[agent].wave(level)}, cap $${perWave}) ==`);
        const { code, out } = runChild(commandFor(agent, level, perWave));
        if (code !== 0) {
          console.error(`ABORT: ${agent} @ ${level} exited ${code}; no further waves started.`);
          process.exit(code);
        }
        if (DRY) projections.push({ agent, level, wave: AGENTS[agent].wave(level), ...parseProjection(agent, out) });
      }
    }
    if (DRY) {
      console.log("\nSweep projection (count_tokens only, nothing completed):");
      console.log("| Agent | Level | Projected | Worst case |\n|---|---|---|---|");
      for (const p of projections) console.log(`| ${p.agent} | ${p.level} | $${(p.projected_usd ?? NaN).toFixed(4)} | $${(p.worst_case_usd ?? NaN).toFixed(4)} |`);
      const total = projections.reduce((a, p) => a + (p.projected_usd ?? 0), 0);
      const worst = projections.reduce((a, p) => a + (p.worst_case_usd ?? 0), 0);
      console.log(`Total projected $${total.toFixed(4)}; worst case $${worst.toFixed(4)}; cap $${CAP.toFixed(2)}`);
      return;
    }
  }
  const sections = [];
  const doc = {};
  for (const agent of agents) {
    const rows = loadRows(ROOT, agent);
    if (rows.length === 0) continue;
    const pin = pinLevel(rows, DEFAULTS[agent]);
    doc[agent] = { default_level: DEFAULTS[agent], rows, pin };
    sections.push(renderTable(agent, rows, pin, DEFAULTS[agent]));
  }
  mkdirSync(outDir, { recursive: true });
  const md = [
    "# Effort sweep (A6.8)",
    "",
    "Simulated Kestrel inputs only (ND-08). Evidence for the pin decision; Architecture 6.1 efforts are not edited by this tool.",
    `Critic: seeded stratified ${SUBSET}-draft subset of the DEV set (seed ${SEED}, model-stage drafts). Orchestrator: a4 fixtures, ${ORCH_RUNS} runs per level.`,
    "Pin rule: lowest level no worse than the default on every gate metric, with 0 errors. Cost and tokens for the orchestrator count the decide stage only.",
    "",
    ...sections.flatMap((s) => [s, ""])
  ].join("\n");
  writeFileSync(join(outDir, "SWEEP.md"), `${md}\n`, "utf8");
  writeFileSync(join(outDir, "sweep.json"), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  console.log(md);
}

main();
