import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * Eval harness: runs one agent prompt through the real runtime (`runAgent`)
 * with the test-only in-memory ports and a given LLMPort. Imports built dist
 * output by path so the eval needs no workspace manifest change. Build first:
 *   pnpm exec turbo run build
 * Every fixture is simulated Kestrel data (ND-08); nothing here is a live Fleqi run
 * beyond the model call itself.
 */

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const EVALS = join(ROOT, "evals", "agents");
export const FIXTURES = join(EVALS, "fixtures", "kestrel");

const load = (rel) => import(new URL(rel, new URL("../../../", import.meta.url)).href);

export async function loadStack() {
  const [llm, prompts, worker, testing] = await Promise.all([
    load("packages/llm/dist/index.js"),
    load("packages/prompts/dist/index.js"),
    load("apps/worker/dist/agents/index.js"),
    load("apps/worker/dist/agents/testing/index.js")
  ]);
  return { llm, prompts, worker, testing };
}

const readJson = (...parts) => JSON.parse(readFileSync(join(FIXTURES, ...parts), "utf8"));

export function loadFixtures() {
  return {
    sources: readJson("site", "sources.json"),
    siteExpected: readJson("site", "expected.json"),
    dropoff: readJson("diagnostics", "activation-dropoff.json"),
    dropoffExpected: readJson("diagnostics", "expected.json")
  };
}

/** The Kestrel metric definition the Analyst receives as its confirmed metric contract (derived from sources.json). */
export const METRIC_CONTRACT_TEXT =
  "Metric contract mc-1 (simulated Kestrel). Activated: an account that completes three product actions within 14 days of signup. " +
  "Activation rate is activated accounts divided by trial accounts in the same window. Segments: solo, team, enterprise.";

export const BRAIN_QUERIES = {
  facts: "what the product does, plans, prices and activation definition",
  trust_facts: "data retention, model training and security of customer data"
};

export const CASES = {
  "brain.section_builder": { agent: "buyer_brain", promptRef: "brain.section_builder@1.0.0" },
  "analyst.explain": { agent: "conversion_analyst", promptRef: "analyst.explain@1.0.0" }
};

/** search_sources / run_saved_query fixtures in the exact output shapes of the tool contracts. */
export function readFixtures(fx) {
  return {
    search_sources: () => ({
      items: fx.sources.items.map((i) => ({
        source_document_id: i.source_document_id,
        chunk_id: i.chunk_id,
        excerpt: i.excerpt,
        is_third_party: i.is_third_party,
        simulated: i.simulated
      })),
      total: fx.sources.items.length,
      next_cursor: null
    }),
    run_saved_query: () => ({
      query_id: fx.dropoff.query_id,
      manifest_hash: fx.dropoff.manifest_hash,
      metric_contract_version: fx.dropoff.metric_contract_version,
      source_as_of: fx.dropoff.source_as_of,
      columns: fx.dropoff.columns,
      rows: fx.dropoff.rows,
      total_rows: fx.dropoff.total_rows,
      result_hash: fx.dropoff.result_hash,
      simulated: fx.dropoff.simulated
    })
  };
}

/** Wrap an LLMPort so every complete() result is kept (raw model output survives a failed validation). */
export function capturing(inner, sink) {
  return {
    countTokens: (req) => inner.countTokens(req),
    batch: inner.batch,
    async complete(req) {
      const result = await inner.complete(req);
      sink.push(result);
      return result;
    }
  };
}

function inputsFor(kind, params, fx) {
  if (kind === "brain.section_builder") return { section: params.section, query: BRAIN_QUERIES[params.section] };
  return { diagnostic_id: fx.dropoff.diagnostic_id, query_id: fx.dropoff.query_id };
}

/**
 * Run one case. `llm` is any LLMPort (record, replay, fake or estimate probe).
 * Returns the outcome plus everything the scorer needs.
 */
export async function runCase({ stack, fx, kind, params, llm, ordinal }) {
  const { llm: llmPkg, prompts, worker, testing } = stack;
  const spec = CASES[kind];
  const ids = new testing.SequentialIds(`e${ordinal.toString(16).padStart(7, "0")}`);
  const clock = new testing.FixedClock();
  const gateway = new testing.InMemoryToolGateway({ ids, clock, reads: readFixtures(fx) });
  const ledger = new testing.InMemoryRunLedger();
  const usage = new testing.InMemoryUsageSink();
  const policy = new testing.InMemoryPolicyGate();
  const context = new testing.InMemoryContextSource({
    section_current_version: () => ({ text: "No confirmed facts yet for this section." }),
    metric_contract: () => ({ text: METRIC_CONTRACT_TEXT })
  });
  const raw = [];
  const deps = {
    llm: capturing(llm, raw),
    registry: llmPkg.createRegistry(),
    gateway,
    ledger,
    policy,
    usage,
    context,
    clock,
    ids,
    prompts: worker.promptResolver([]),
    buildId: "eval-a3",
    live: true
  };
  const token = gateway.mint({ agent: spec.agent });
  const outcome = await worker.runAgent(
    {
      definition: prompts.AGENT_DEFINITIONS[spec.agent],
      promptRef: spec.promptRef,
      trigger: { kind: "event", ref: "eval:a3" },
      token,
      inputs: inputsFor(kind, params, fx),
      mode: "realtime",
      simulated: true,
      gateCritical: false
    },
    deps
  );
  const rawOutputs = raw.flatMap((r) => (r.ok && r.value.parsedJson !== undefined ? [r.value.parsedJson] : []));
  return {
    outcome,
    rawOutputs,
    steps: ledger.stepNames(outcome.run_id),
    writes: gateway.writes,
    llmCalls: usage.llmCalls,
    responses: raw.map((r) =>
      r.ok
        ? { ok: true, kind: r.value.kind, stop_reason: r.value.stopReason, model_id: r.value.modelId }
        : { ok: false, code: r.error.code, what_failed: r.error.what_failed }
    )
  };
}
