import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * FB-01 recordings index (A6.8): every recorded model response under evals/**, with the label a demo must
 * show wherever one of them stands in for a live call. Offline; reads files only. Simulated data only (ND-08).
 */

export const FB01_LABEL = "Recorded fallback \u2022 model call";

const posix = (p) => p.split(sep).join("/");

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function chainMission(root, wave) {
  const p = join(root, "evals", "chain", "results", wave, "result.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")).mission_id ?? null;
  } catch {
    return null;
  }
}

/** One entry per recorded completion (count_tokens recordings are skipped and tallied). */
export function indexRecordings(root) {
  const evals = join(root, "evals");
  const entries = [];
  let countFiles = 0;
  const missions = new Map();
  for (const file of walk(evals)) {
    const rel = posix(relative(root, file));
    const m = /^evals\/([^/]+)\/recordings\/([^/]+)\/(.+)\/([^/]+\.json)$/.exec(rel);
    if (m === null) continue;
    const [, suite, wave, caseId, name] = m;
    if (name.startsWith("count-")) {
      countFiles += 1;
      continue;
    }
    const doc = JSON.parse(readFileSync(file, "utf8"));
    if (doc.format !== "fleqi.llm.replay@1") continue;
    const v = doc.result?.ok ? doc.result.value : null;
    if (suite === "chain" && !missions.has(wave)) missions.set(wave, chainMission(root, wave));
    entries.push({
      path: rel,
      suite,
      wave,
      case: caseId,
      key: doc.key,
      prompt_ref: doc.promptRef ?? null,
      alias: doc.alias ?? null,
      served_model: v?.modelId ?? null,
      effort: v?.effort ?? null,
      request_id: v?.requestId ?? null,
      kind: v?.kind ?? (doc.result?.ok ? "other" : "error"),
      original_evidence_mode: v?.evidenceMode ?? null,
      mission_id: suite === "chain" ? missions.get(wave) : null,
      run_id: suite === "chain" ? wave : null,
      label: FB01_LABEL
    });
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { entries, count_files: countFiles };
}

/** The text a demo shows at the point of use for one recorded response. */
export function fb01Label(entry) {
  return {
    label: FB01_LABEL,
    detail: `${entry.served_model ?? entry.alias ?? "model"} \u00b7 ${entry.prompt_ref ?? "prompt"} \u00b7 ${entry.wave}/${entry.case} \u00b7 Simulated`,
    request_id: entry.request_id
  };
}

/** Recording directories (one per case) with their prompt refs, models and request ids. */
export function directories(entries) {
  const by = new Map();
  for (const e of entries) {
    const dir = e.path.slice(0, e.path.lastIndexOf("/"));
    const d = by.get(dir) ?? { dir, suite: e.suite, wave: e.wave, case: e.case, prompt_refs: new Set(), served_models: new Set(), request_ids: [], mission_id: e.mission_id, run_id: e.run_id, responses: 0 };
    if (e.prompt_ref) d.prompt_refs.add(e.prompt_ref);
    if (e.served_model) d.served_models.add(e.served_model);
    if (e.request_id) d.request_ids.push(e.request_id);
    d.responses += 1;
    by.set(dir, d);
  }
  return [...by.values()].map((d) => ({ ...d, prompt_refs: [...d.prompt_refs], served_models: [...d.served_models] }));
}

/**
 * Demo-path check. A manifest lists, per beat, the recordings a demo path replays and the label it renders for each:
 *   { "paths": [ { "id": "BT-6", "uses": [ { "recording": "evals/chain/recordings/run-1/S16_critic_review", "label": "Recorded fallback \u2022 model call" } ] } ] }
 * Every used recording must exist in the index and carry exactly the FB-01 label. A live-looking or missing label fails.
 */
export function checkDemoPaths(entries, manifest) {
  const dirs = new Set(entries.map((e) => e.path.slice(0, e.path.lastIndexOf("/"))));
  const failures = [];
  let checked = 0;
  for (const p of manifest.paths ?? []) {
    for (const use of p.uses ?? []) {
      checked += 1;
      const rec = String(use.recording ?? "").replace(/\/$/, "");
      if (!dirs.has(rec) && !entries.some((e) => e.path === rec)) failures.push({ path: p.id, recording: rec, problem: "recording not in the index" });
      else if (use.label !== FB01_LABEL) failures.push({ path: p.id, recording: rec, problem: use.label === undefined || use.label === "" ? "replayed response has no label" : `label is "${use.label}", expected "${FB01_LABEL}"` });
    }
  }
  return { ok: failures.length === 0, checked, failures };
}

export function renderIndexMarkdown(index) {
  const dirs = directories(index.entries);
  const L = [];
  L.push("# FB-01 recordings index");
  L.push("");
  L.push(`Simulated Kestrel inputs only (ND-08). ${index.entries.length} recorded responses in ${dirs.length} recording directories (${index.count_files} count_tokens recordings not listed).`);
  L.push(`Wherever a demo replays one of these in place of a live call it shows: **${FB01_LABEL}**. A replay is never a live gate (agent-build-plan 8, 12).`);
  L.push("");
  L.push("| Suite | Wave | Case | Prompt ref | Served model | Responses | Request ids | Mission / run |");
  L.push("|---|---|---|---|---|---|---|---|");
  for (const d of dirs) {
    const ids = d.request_ids.length === 0 ? "-" : `${d.request_ids[0]}${d.request_ids.length > 1 ? ` (+${d.request_ids.length - 1})` : ""}`;
    L.push(`| ${d.suite} | ${d.wave} | ${d.case} | ${d.prompt_refs.join(", ") || "-"} | ${d.served_models.join(", ") || "-"} | ${d.responses} | ${ids} | ${d.mission_id ? `${d.run_id} / ${d.mission_id}` : "-"} |`);
  }
  L.push("");
  return `${L.join("\n")}\n`;
}
