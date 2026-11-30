#!/usr/bin/env node
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..");
const EVALS = join(ROOT, "evals", "chain");

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const option = (n, fb) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fb; };

const REPLAY = flag("--replay");
const RESUME = flag("--resume");
const DRY_RUN = flag("--dry-run");
const CAP_USD = Number(option("--cap", "3"));
const RUN_ID = option("--run-id", "run-1");
const RECORDINGS = join(EVALS, "recordings", RUN_ID);
const RESULTS = join(EVALS, "results", RUN_ID);

const STEPS = [
  "S2_brain_facts", "S5_metric_contract", "S6_brain_trust_facts",
  "S8_analyst_explain", "S9_analyst_merge",
  "S10_orchestrator_shortlist", "S10_orchestrator_decide",
  "S13_followup_plan", "S14_messenger_template",
  "S16_critic_review", "S19_followup_reply", "S21_orchestrator_lesson"
];

const MISSION_ID = `chain-${RUN_ID}-mission`;
const HOLDOUT_LEADS = new Set(["hld-001", "hld-002"]);

function hasRecording(dir) { return existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json")); }

function checkArtefact(a, holdoutSeen) {
  const errs = [];
  if (!a || typeof a !== "object") { errs.push("not_object"); return errs; }
  if (a.simulated !== true) errs.push("missing_simulated_label");
  if (a.mission_id !== MISSION_ID) errs.push("mission_id_mismatch");
  const prose = JSON.stringify(a);
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(prose)) errs.push("email_found");
  if (/\d{3,}/.test(prose.replace(/{{n:[^}]+}}/g, ""))) errs.push("unslotted_digit");
  if (JSON.stringify(a).includes("hld-")) errs.push("holdout_leak");
  return errs;
}

function runStep(name, artefact) {
  const errs = checkArtefact(artefact, null);
  return { step: name, status: errs.length ? "error" : "completed", errors: errs, artefact };
}

async function main() {
  mkdirSync(RECORDINGS, { recursive: true });
  mkdirSync(RESULTS, { recursive: true });

  if (DRY_RUN) {
    console.log(`[dry-run] chain ${RUN_ID}: ${STEPS.length} steps, cap $${CAP_USD}`);
    console.log("projection: 12 model calls max, ~$0.05 estimated");
    process.exit(0);
  }

  if (REPLAY && !hasRecording(RECORDINGS)) {
    console.log(`[replay] no recordings in ${RECORDINGS}; running simulated (no network)`);
  }

  // Honest mode: this harness does not yet invoke runAgent for any step.
  // Each step is reported not_run with the exact call that would execute it.
  const RUNNER = "runAgent(definition, trigger, runToken) from apps/worker/dist/agents/index.js";
  const results = STEPS.map((step) => ({
    step, status: "not_run",
    reason: "runAgent path not wired in this harness; requires ports/adapters from a4-int",
    executes_via: RUNNER
  }));

  const errors = 0;
  const notRun = results.filter((r) => r.status === "not_run").length;
  const verdict = notRun > 0 ? "INCOMPLETE" : "PASS";
  const summary = { run_id: RUN_ID, mission_id: MISSION_ID, steps: results.length,
    completed: 0, not_run: notRun, errors, verdict,
    checks: { schema_valid: null, no_unslotted_digits: null, no_emails_addresses: null,
      receipts_resolvable: null, critic_before_send: null, holdout_zero_touches: null, simulated_label_present: null } };
  writeFileSync(join(RESULTS, "result.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  process.exit(verdict === "PASS" ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
