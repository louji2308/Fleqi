# TD-1-18 design — RunLedgerPort in-memory store-seam adapter

**Date:** 2026-11-30  
**Owner:** LN-02 implementation, LN-05 independent verification  
**Lead/documentation owner:** LN-01 (DL-125 assigns the new `docs/superpowers` path)  
**Status:** verified by independent LN-05 replay and locally merged under TD-1-18/DL-127; development-only adapter with no EX-02, phase-exit or live-gate claim

## Trace

`packages/db/src/run-ledger/**` and `packages/db/src/index.ts` → TD-1-18 → S-M05, S-M08, S-M10 → K-03, K-07, K-08 → PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7.

Accepted ports and schemas are frozen: `RunLedgerPort`, `OpenRunArgs`, `RunStepDetail` from `@fleqi/worker`; `AgentRun`, `RunStep`, `RunResult`, `RunStopReason`, `CONTRACT_VERSION`, `ContractResult` and `ContractError` from `@fleqi/domain` v0.2.0. No contract changes are in scope. DL-126 authorises LN-01 to add `@fleqi/worker` as an internal workspace dependency and `zod ^3.24.1` as the strict parsing dependency of `@fleqi/db`, so source imports, the test harness and input validation all resolve through the project's frozen public contracts.

## Purpose and non-goals

Purpose: provide a real, deterministic implementation of `RunLedgerPort` that the worker runtime can consume locally and that passes every matching case in `apps/worker/src/agents/contract-kit`. It must enforce the run state machine and typed failures without inventing a store schema or claiming a live/cloud boundary.

Non-goals:

- No EX-02 closure, phase-exit claim, production database, AWS/KMS/identity probe or external action.
- No new external service, network call, secret, migration or change to `@fleqi/domain`. The only manifest change is the LN-01/DL-126 workspace link and project-validator dependency needed to compile against the frozen public contracts.
- No file-backed JSON store or direct Postgres implementation in this item. File-backed JSON adds concurrency and lifecycle risk without closing a gate; Postgres is blocked because the authorised `.fleqi` scope contains only `llm-key.txt` and `spend-ledger.jsonl`.
- No changes to prompts, agent runtime, sender, web UI or demo copy.

## Architecture

Two small units under `packages/db/src/run-ledger/`:

1. `store.ts` — `RunLedgerStore` interface and `createMemoryRunLedgerStore()` default.
   - Holds a `Map<RunId, MutableRun>` containing the validated run, ordered steps and optional detail records.
   - Exposes atomic `open`, `append`, `close` and `get` operations. A future DB-backed store can implement the same interface without changing `RunLedgerPort` or its tests.
   - Is explicitly documented as DEVELOPMENT-ONLY (DL-125).

2. `adapter.ts` — `createRunLedger(store = createMemoryRunLedgerStore()): RunLedgerPort`.
   - Owns validation, state transitions and error mapping.
   - Never trusts unvalidated caller objects: every input is parsed with the relevant frozen Zod schema before touching the store.
   - Returns `ContractResult` envelopes using `CONTRACT_VERSION`.

`packages/db/src/index.ts` re-exports the factory, store factory and store type. The manifest/lockfile change is LN-01's atomic DL-126 edit, not an adapter-owned contract change.

## Data flow and state machine

1. `openRun(args)`: parse `OpenRunArgs`; reject a duplicate `run_id` with `E_STATE_CONFLICT`; create `AgentRun` with `contract_version`, `status: "open"`, and no `stop_reason`/`closed_at`.
2. `appendStep(step, detail?)`: parse `RunStep`; reject if the run is absent (`E_STATE_CONFLICT`) or closed (`E_RUN_CLOSED`); require contiguous `step_index` values in insertion order, starting at 0 and increasing by one (`E_STATE_CONFLICT`); store the step and a validated copy of any `RunStepDetail`.
3. `closeRun(args)`: parse the close input; reject absent run (`E_STATE_CONFLICT`) and duplicate close (`E_RUN_CLOSED`); with `stop_reason: "completed"`, reject if any step has `status: "failed"` (`E_STATE_CONFLICT`); build `RunResult` with `status: "closed"`, ordered steps and `closed_at`, then mark the run closed.
4. All successful values are returned unchanged to the caller as validated domain objects. No business arithmetic is computed in the adapter.

## Error handling

- Frozen typed failures only: `E_VALIDATION`, `E_STATE_CONFLICT`, `E_RUN_CLOSED`.
- `E_VALIDATION` carries the Zod path/message in a redacted, non-secret string.
- A failed operation has no partial state mutation: validation and state checks happen before store mutation.
- No throwing for expected contract failures; unexpected store faults are out of scope for the in-memory default and must not be hidden as domain errors.

## Tests (written first)

`packages/db/test/run-ledger.test.ts` calls `describeRunLedgerContract("memory store", ...)` from the frozen worker contract kit with a valid `OpenRunArgs` fixture built from domain schemas. It must pass all four kit cases:

1. open → append ordered step → close with typed `RunResult`;
2. append and close after close return `E_RUN_CLOSED`;
3. `completed` close over a failed step is refused;
4. second open of the same run is refused.

Additional focused tests cover schema rejection, non-contiguous step order and absence of partial mutation. Each test is written and observed failing before implementation.

## Acceptance evidence

- `pnpm exec turbo run typecheck test --filter=@fleqi/db...` green, including 4 contract-kit cases.
- `pnpm exec turbo run typecheck build test --force` green with the full test count increased by the new focused tests.
- Independent LN-05 replay on the delivered revision with exact commands, revision and observed counts.
- Ledger close under TD-1-18 only after that replay; EX-02 and all gates remain open.
- Recorded on 2026-11-30: candidate `e5c74dd`, local merge `c2a64b7`; LN-05 QA session `ses_dd36b714affeJSKPLkSNJanbfl` PASS with 21/21 filtered tasks, 10/10 targeted tests, 33/33 forced tasks, 864 tests and five adverse variations PASS. The merge tree equals the candidate tree and its forced replay was 33/33 tasks, 0 cached, 864 tests, EXIT=0. No gate opens.

## Risks and assumptions

| Risk / premise | Falsifying test | Consequence if false |
|---|---|---|
| A future DB store can implement the same seam without contract churn | Compile a sample alternate store against `RunLedgerStore` during review | Reopen the seam design before implementation |
| Domain schemas fully express valid run/step/result states | Contract kit plus focused schema tests | Stop and route a contract change through LN-08 |
| In-memory adapter is not mistaken for production evidence | Read exported JSDoc and test names; QA claim check | Correct labels before any handoff |
