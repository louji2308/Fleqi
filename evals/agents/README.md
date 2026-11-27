# Agent evals (A3)

Brain section builder and Conversion Analyst, scored against the simulated Kestrel fixtures in `fixtures/kestrel/` (fictional company, labelled Simulated, ND-08). Runs go through the real `runAgent` runtime with the test-only in-memory ports (`@fleqi/worker/agents/testing`) and the real Anthropic adapter behind the spend guard.

```
pnpm exec turbo run build                 # the runner imports built dist output
node evals/agents/run/run.mjs             # live: token-count estimate, abort above the cap, record every response
node evals/agents/run/run.mjs --replay    # re-score recordings/a3 with no network, no key, no spend
node --test evals/agents/run/             # scorer self-test with FakeLlm (zero spend)
```

Options: `--cap <usd>` (default 3), `--brain-runs <n>` (per section, default 2), `--analyst-runs <n>` (default 3).

- `recordings/a3/<run>/` holds the replay-adapter record of each run (one directory per run because identical requests share a replay key).
- `results/a3/results.json` and `summary.md` come from the live run; `*.replay.*` from `--replay`.
- Scoring is recomputed from the fixtures (`run/score.mjs`), independent of the runtime's own validation.
- Fixture caveat: `search_sources` returns all twelve chunks for every section, so the model must pick by section rules.
