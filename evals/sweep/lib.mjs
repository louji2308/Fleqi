import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Effort sweep (A6.8) helpers: wave naming, per-level metrics from the existing runners' results.json,
 * the pin rule and the markdown table. Pure and offline; the runners do all execution.
 */

export const LEVELS = ["low", "medium", "high"];
/** Pinned defaults the sweep is compared against (Architecture 6.1; the sweep never edits them). */
export const DEFAULTS = { critic: "medium", orchestrator: "high" };
export const AGENTS = {
  critic: { wave: (level) => `sweep-critic-${level}`, results: (root, level) => join(root, "evals", "critic", "results", `sweep-critic-${level}`, "results.json") },
  orchestrator: { wave: (level) => `sweep-orch-${level}`, results: (root, level) => join(root, "evals", "agents", "results", `sweep-orch-${level}`, "results.json") }
};

const round = (n, d = 4) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const mean = (xs) => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);

export function summarizeCritic(level, doc) {
  const s = doc.summary;
  const calls = doc.drafts.flatMap((d) => d.llm_calls).filter((c) => c.agent === "critic");
  const errors = doc.drafts.filter((d) => d.run.status !== "completed" || d.run.error_code !== null).length;
  return {
    agent: "critic",
    level,
    n: s.totals.drafts,
    gate: { catch_rate: s.scores.defect_catch_overall.rate, false_block_rate: s.scores.false_block_pass_drafts.rate },
    gate_text: `catch ${s.scores.defect_catch_overall.hit}/${s.scores.defect_catch_overall.n}, false blocks ${s.scores.false_block_pass_drafts.hit}/${s.scores.false_block_pass_drafts.n}`,
    absolute_gates_met: Boolean(s.gates.defect_catch_overall_min_0_98 && s.gates.false_block_max_0_05),
    errors,
    calls: calls.length,
    mean_output_tokens: round(mean(calls.map((c) => c.usage.output_tokens)), 1),
    cost_usd: round(calls.reduce((a, c) => a + c.cost_usd_estimate, 0), 6),
    effort_seen: [...new Set(calls.map((c) => c.effort))],
    effort_override: s.effort_override ?? null
  };
}

export function summarizeOrchestrator(level, rawDoc) {
  const doc = { ...rawDoc, runs: rawDoc.runs.filter((r) => r.group === "orchestrator") };
  const stages = doc.runs.flatMap((r) => r.stages);
  const decide = stages.filter((s) => s.prompt === "orchestrator.decide");
  const decideCalls = decide.flatMap((s) => s.llm_calls);
  const errors = stages.filter((s) => s.status !== "completed" || s.error !== undefined).length;
  const sum = (calls) => round(calls.reduce((a, c) => a + c.cost_usd_estimate, 0), 6);
  return {
    agent: "orchestrator",
    level,
    n: doc.runs.length,
    gate: { passed: doc.runs.filter((r) => r.score.pass).length, pipeline_completed: doc.runs.filter((r) => r.score.pipeline_completed).length },
    gate_text: `passed ${doc.runs.filter((r) => r.score.pass).length}/${doc.runs.length}, pipeline completed ${doc.runs.filter((r) => r.score.pipeline_completed).length}/${doc.runs.length}`,
    absolute_gates_met: doc.runs.every((r) => r.score.pass),
    errors,
    calls: decideCalls.length,
    mean_output_tokens: round(mean(decideCalls.map((c) => c.usage.output_tokens)), 1),
    cost_usd: sum(decideCalls),
    cost_usd_incl_shortlist: sum(stages.flatMap((s) => s.llm_calls)),
    effort_seen: [...new Set(decideCalls.map((c) => c.effort))],
    effort_override: doc.summary.effort_override?.level ?? null
  };
}

/** No worse than the reference on every gate metric of the same corpus. */
export function noWorse(row, ref) {
  if (row.n !== ref.n) return false;
  if (row.agent === "critic") return row.gate.catch_rate >= ref.gate.catch_rate && row.gate.false_block_rate <= ref.gate.false_block_rate;
  return row.gate.passed >= ref.gate.passed && row.gate.pipeline_completed >= ref.gate.pipeline_completed;
}

/**
 * Pin rule: the lowest level that passes the same gates as the default (no worse on every gate metric)
 * with 0 errors. Undetermined when the default row is missing or itself has errors; the sweep is evidence only.
 */
export function pinLevel(rows, defaultLevel) {
  const ref = rows.find((r) => r.level === defaultLevel);
  if (ref === undefined) return { pin: null, reason: `default level ${defaultLevel} has no results` };
  if (ref.errors > 0) return { pin: null, reason: `default level ${defaultLevel} has ${ref.errors} error(s); not comparable` };
  const ordered = [...rows].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  const hit = ordered.find((r) => r.errors === 0 && noWorse(r, ref));
  return { pin: hit.level, reason: hit.level === defaultLevel ? "no lower level matched the default's gates with 0 errors" : `${hit.level} matches the ${defaultLevel} default's gates with 0 errors` };
}

export function loadRows(root, agent) {
  const rows = [];
  for (const level of LEVELS) {
    const path = AGENTS[agent].results(root, level);
    if (!existsSync(path)) continue;
    const doc = JSON.parse(readFileSync(path, "utf8"));
    rows.push(agent === "critic" ? summarizeCritic(level, doc) : summarizeOrchestrator(level, doc));
  }
  return rows;
}

const usd = (n) => (n === null ? "n/a" : `$${n.toFixed(4)}`);

export function renderTable(agent, rows, pin, defaultLevel) {
  const L = [];
  L.push(`### ${agent === "critic" ? "critic.review" : "orchestrator.decide"} (default ${defaultLevel})`);
  L.push("");
  L.push("| Level | Runs | Gate metrics | Absolute gates | Errors | Mean output tokens | Cost |");
  L.push("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    L.push(`| ${r.level}${r.level === defaultLevel ? " (default)" : ""} | ${r.n} | ${r.gate_text} | ${r.absolute_gates_met ? "met" : "NOT met"} | ${r.errors} | ${r.mean_output_tokens ?? "n/a"} | ${usd(r.cost_usd)} |`);
  }
  L.push("");
  L.push(`Pin: ${pin.pin ?? "undetermined"} (${pin.reason}).`);
  return L.join("\n");
}
