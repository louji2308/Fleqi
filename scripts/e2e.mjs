import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * End-to-end product walk, run against a real API process and a real SQLite
 * file: sign up → empty workspace → load labelled sample → decide facts →
 * freeze → confirm mission → approve exact email → run the simulated window →
 * assert the derived results.
 *
 * Run twice from a clean database to prove the walk is repeatable:
 *   node scripts/e2e.mjs
 */

const PORT = Number(process.env.FLEQI_E2E_PORT ?? 4180);
const BASE = `http://127.0.0.1:${PORT}`;
const START_TIMEOUT_MS = 20_000;
const OWNER = {
  email: "e2e-owner@fleqi.test",
  name: "E2E Owner",
  password: "e2e-correct-horse-battery",
  workspaceName: "E2E workspace"
};
let cookie = "";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function call(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const setCookies = response.headers.getSetCookie?.() ?? [];
  for (const value of setCookies) {
    const pair = value.split(";")[0];
    if (pair.startsWith("fq_session=")) {
      cookie = pair.endsWith("=") ? "" : pair;
    }
  }
  const text = await response.text();
  const payload = text.trim().length > 0 ? JSON.parse(text) : null;
  return { status: response.status, payload };
}

async function expectOk(method, path, body) {
  const { status, payload } = await call(method, path, body);
  if (status >= 400) {
    throw new Error(`${method} ${path} → ${status} ${JSON.stringify(payload)}`);
  }
  return payload;
}

async function waitForHealth(child) {
  const started = Date.now();
  while (Date.now() - started < START_TIMEOUT_MS) {
    if (child.exitCode !== null) throw new Error(`API exited early with code ${child.exitCode}`);
    try {
      const { status } = await call("GET", "/v1/health");
      if (status === 200) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("API did not become healthy in time");
}

function recomputeEstimate(arms) {
  const control = arms.find((arm) => arm.arm === "control");
  const treatment = arms.find((arm) => arm.arm === "treatment");
  assert(control && treatment, "both assigned arms must be present");
  assert(control.assigned > 0 && treatment.assigned > 0, "both arms must be assigned");
  const pc = control.paid / control.assigned;
  const pt = treatment.paid / treatment.assigned;
  const se = Math.sqrt((pc * (1 - pc)) / control.assigned + (pt * (1 - pt)) / treatment.assigned);
  const margin = 1.96 * se;
  const scale = control.assigned + treatment.assigned;
  return {
    value: Math.round((pt - pc) * scale),
    low: Math.round((pt - pc - margin) * scale),
    high: Math.round((pt - pc + margin) * scale)
  };
}

async function runOnce(label, databasePath) {
  cookie = "";
  const child = spawn(process.execPath, ["apps/api/dist/server.js"], {
    env: {
      ...process.env,
      FLEQI_DB_PATH: databasePath,
      FLEQI_PORT: String(PORT),
      FLEQI_ORIGIN: "http://localhost:5173"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });

  try {
    await waitForHealth(child);

    await expectOk("POST", "/v1/auth/signup", OWNER);
    const empty = await call("GET", "/v1/workspace");
    assert(empty.status === 409, "a fresh workspace must hold no data and refuse the read model");
    assert(empty.payload.error.code === "E_STATE", "the empty workspace must answer E_STATE");

    const seeded = await expectOk("POST", "/v1/workspace/load");
    assert(seeded.manifest.isSimulated === true, "workspace must be labelled simulated");
    assert(seeded.mission.status === "proposed", "sample must start with a proposed mission");
    const revisionAfterSeed = seeded.revision;

    const reset = await expectOk("POST", "/v1/workspace/reset");
    assert(reset.revision === revisionAfterSeed + 1, "reset must advance the revision");

    let view = reset;
    for (const fact of view.facts.filter((item) => item.status === "proposed")) {
      const decision = fact.id === "fact-price" ? "rejected" : "confirmed";
      view = await expectOk("POST", `/v1/facts/${fact.id}/decision`, { decision });
    }
    assert(view.capabilities.canFreezeBaseline, "baseline must be freezable after every fact is decided");

    view = await expectOk("POST", "/v1/baseline/freeze");
    assert(view.workspace.baselineFrozen === true, "baseline must be frozen");

    view = await expectOk("POST", "/v1/mission/confirm");
    assert(view.mission.status === "confirmed", "mission must be confirmed");
    assert(view.assignment.arms.length === 3, "confirmation must create three arms");
    assert(
      view.assignment.arms.every((arm) => arm.assigned > 0),
      "every arm must hold at least one account"
    );

    const approval = view.approvals.find((item) => item.state === "queued");
    assert(approval, "a queued approval must exist");
    view = await expectOk("POST", `/v1/approvals/${approval.id}/approve`);
    const approved = view.approvals.find((item) => item.id === approval.id);
    assert(approved?.state === "approved", "approval must move to approved");

    view = await expectOk("POST", "/v1/mission/advance");
    assert(view.results.hasResults, "advancing must produce results");
    const estimate = recomputeEstimate(view.results.arms);
    assert(
      view.results.estimate.value === estimate.value &&
        view.results.estimate.low === estimate.low &&
        view.results.estimate.high === estimate.high,
      `estimate must be derived from arm counts: ${JSON.stringify(view.results.estimate)} vs ${JSON.stringify(estimate)}`
    );
    assert(view.results.estimate.label === "Directional • not proven", "sample cannot claim a win");
    assert(view.results.postTouchObserved >= 0, "post-touch count must be derived");

    const receipt = view.results.receipt;
    assert(receipt, "results must carry a query receipt");
    const resolved = await expectOk("GET", `/v1/receipts/${receipt.receiptId}`);
    assert(resolved.receipt_id === receipt.receiptId, "receipt endpoint must resolve the same receipt");
    assert(resolved.query?.query_version === receipt.queryId, "resolved receipt must name the same query");

    const health = await expectOk("GET", "/v1/health");
    assert(health.ok === true, "health must report the API is up");
    assert(health.viewVersion === "1.0.0", "health must name the read-model version");
    assert(!("simulated" in health) && !("receiptChain" in health), "public health must not leak tenant state");

    console.log(
      JSON.stringify(
        {
          run: label,
          revision: view.revision,
          arms: view.results.arms,
          estimate: view.results.estimate,
          check: estimate,
          postTouchObserved: view.results.postTouchObserved
        },
        null,
        2
      )
    );
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      child.once("exit", resolve);
      setTimeout(resolve, 3000);
    });
    if (stderr.trim().length > 0) console.error(stderr.trim());
  }
}

const dir = mkdtempSync(join(tmpdir(), "fleqi-e2e-"));
try {
  for (const run of [1, 2]) {
    const databasePath = join(dir, `workspace-${run}.db`);
    await runOnce(`clean-${run}`, databasePath);
    rmSync(databasePath, { force: true });
    rmSync(`${databasePath}-wal`, { force: true });
    rmSync(`${databasePath}-shm`, { force: true });
  }
  console.log("E2E passed twice from a clean database.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
