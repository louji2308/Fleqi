# UsageSink adapter design (TD-1-19, LN-02)

**Status:** closed under DL-130. Candidate `c1d1734` passed independent LN-05 replay (`ses_dd350e86affeZHf49WpS3iQJi4`, no findings) and merged locally as `e149634`; forced replay on the merge returned 33/33 tasks, 0 cached, 877 tests. Independent LN-05 documentation verification (session `ses_dd3483100ffezeOEt0m1iOtDUu`) returned PASS at close revision `2982734` with 6/6 sealed hashes and no finding; a later cosmetic ledger-label correction was reopened under DL-131 and independently re-verified PASS in session `ses_dd343997dffe1IlMxWb69tHu0J` at `7b9aa00` with 6/6 sealed hashes and no finding. The opening, candidate, merge and close commits were pushed on fresh user authorisation under DL-132 and verified at `origin/main` = `13a1951902669141c590f7878d1348464d3a71be`. The post-push reconciliation was independently re-verified PASS in session `ses_dd33009c8ffe8cDYxnZ9aRwrY0` at `c50ce19` with 6/6 sealed hashes and no finding.
**Owner:** LN-01 owns this spec path and the ledger; LN-02 owns `packages/db/src/usage-sink/**` and `packages/db/test/usage-sink.test.ts`.
**Base:** `453a3e5e9b965308eae900498bbf69de41518ded` (pushed `main`).

## Intent and trace

The founder needs model-call and verdict recording that cannot accept malformed usage or a verdict whose reviewer is the writer. The adapter is a local, development-only implementation of the already frozen `UsageSink` port; it is replaceable by a database-backed store without changing port consumers.

`packages/db/src/usage-sink/{store,errors,adapter}.ts` + `packages/db/src/index.ts` exports + `packages/db/test/usage-sink.test.ts` → TD-1-19 → S-M05, S-M08, S-M10 → K-03, K-07, K-08 → PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7.

## Frozen inputs (read-only)

- `apps/worker/src/agents/ports/index.ts`: `UsageSink.recordLlmCall(call: LlmCall)` and `recordVerdict(record: VerdictRecord, meta: { run_id: RunId })`, both returning `ContractResult`.
- `apps/worker/src/agents/contract-kit/index.ts`: `describeUsageSinkContract` with two cases — accept a valid call / refuse negative usage, and accept a verdict with independence fields / refuse `reviewer_model_id === writer_model_id` (INV-15).
- `packages/domain/src/contracts/llm.ts`: `LlmCallSchema` (strict; non-negative integer usage fields), `packages/domain/src/contracts/verdict.ts`: `VerdictRecordSchema` (strict; reviewer aliases `critic`/`critic-strong`, writer aliases `mid`/`small`, reviewer model must differ from writer model).
- `@fleqi/db` already depends on `@fleqi/worker`, `@fleqi/domain` and `zod` under DL-126. No manifest or lockfile change is in scope.

## Design

1. **Store seam** — `UsageSinkStore` exposes `recordLlmCall`, `recordVerdict` and a read-only snapshot. The memory implementation keeps calls and verdicts in insertion order, copies objects on write and read, and is explicitly labelled DEVELOPMENT-ONLY and non-durable. A future Postgres store implements the same seam.
2. **Validation before write** — every input is parsed with the frozen schema through the local `parseSchema` helper, which preserves branded ID output types and maps zod issues to typed `E_VALIDATION` failures carrying the frozen contract version. A rejected payload never reaches the store.
3. **Idempotency and immutability** — a repeated identical call identity with the same `request_id` is a no-op success; reusing a call id or request id for different data, or reusing a verdict id for different data, is a typed `E_STATE_CONFLICT`. Verdicts are append-only. `meta.run_id` is validated with the frozen `RunIdSchema` and stored beside the verdict.
4. **No extra authority** — the adapter writes only to its injected store. It never sends mail, starts a run, invokes an agent, reads holdout data or touches a real database. The `UsageSink` port and domain contracts are not edited.

## Test plan

- Run `describeUsageSinkContract` against a fresh harness; supply valid `LlmCall` and `VerdictRecord` fixtures that satisfy every superRefine rule.
- Local adverse cases: malformed call identity, negative/non-integer usage, invalid verdict aliases or decision/rule pairing, reviewer equal to writer, invalid `meta.run_id`, conflicting reuse of call/request/verdict identity, and contract-version check on success. Each refusal must leave the store unchanged.
- RED first: tests are expected to fail with missing exports before implementation is added.

## Verification and close

1. Fresh `pnpm exec vitest run test/usage-sink.test.ts` in `packages/db`.
2. `pnpm exec turbo run typecheck test --filter=@fleqi/db...` (note whether cached).
3. Commit the immutable candidate, then `pnpm exec turbo run typecheck build test --force` from the repo root on that revision.
4. Hand off item, trace, changed files, fixtures, exact commands, evidence path and expected counts to a different-lane LN-05 verifier; record its independent verdict.
5. Merge locally into `main`, verify the merge tree equals the candidate tree, rerun forced verification, reconcile the ledger and fingerprint, and request explicit authority before any push.

## Non-goals

This item does not close EX-02, a phase exit, a production/durable store, a spend-ceiling check, a live gate, or any cloud, identity, KMS, sender or database probe. Passing the local contract kit is not evidence for any of those.
