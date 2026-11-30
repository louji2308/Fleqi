#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FB01_LABEL, checkDemoPaths, fb01Label, indexRecordings, renderIndexMarkdown } from "./lib.mjs";

/**
 * Offline. Writes evals/recordings-index/INDEX.json, INDEX.md and labels.json (FB-01 label per recording).
 *
 *   node evals/recordings-index/index.mjs                         build the index
 *   node evals/recordings-index/index.mjs --check demo-paths.json fail (exit 1) unless every replayed response used
 *                                                                 in a demo path carries the FB-01 label
 */

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
const checkIdx = args.indexOf("--check");

const index = indexRecordings(ROOT);
const out = join(ROOT, "evals", "recordings-index");
mkdirSync(out, { recursive: true });
const labels = Object.fromEntries(index.entries.map((e) => [e.path, fb01Label(e)]));
writeFileSync(join(out, "INDEX.json"), `${JSON.stringify({ label: FB01_LABEL, count_files: index.count_files, entries: index.entries }, null, 2)}\n`, "utf8");
writeFileSync(join(out, "INDEX.md"), renderIndexMarkdown(index), "utf8");
writeFileSync(join(out, "labels.json"), `${JSON.stringify(labels, null, 2)}\n`, "utf8");
console.log(`indexed ${index.entries.length} recorded responses`);

if (checkIdx >= 0) {
  const manifest = JSON.parse(readFileSync(args[checkIdx + 1], "utf8"));
  const result = checkDemoPaths(index.entries, manifest);
  console.log(`demo-path check: ${result.checked} replayed responses used, ${result.failures.length} failure(s)`);
  for (const f of result.failures) console.error(`  ${f.path}: ${f.recording}: ${f.problem}`);
  process.exit(result.ok ? 0 : 1);
}
