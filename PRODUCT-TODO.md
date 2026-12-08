# PRODUCT-TODO — Fleqi product build (live checklist)

> **Status of this file:** execution plan + live checklist for the product backbone.
> It does **not** replace `TODO.md` (the sealed governance ledger); it is the
> product-lane plan the founder asked for. Every item is updated in place
> (`[ ]` → `[~]` → `[x]`) in the same commit as the work.

**Owner:** lead (product lane) · **Created:** 2026-12-08 · **Base revision:** `805e027`
**Companion docs:** `docs/04-delivery/implementation-plan.md` (waves), `docs/04-delivery/workflow-and-ui-demo.md` (screens), `docs/03-architecture/Architecture.md` (invariants).

## Trace line (DG-01)

`workspace read model + SQLite store + HTTP API + web wiring` → `TD-RULE-01 product path` → `S-M09/S-M10 (measurement, clean rerun)` → `K-02/K-05` → `PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7`.

## Ground rules for this build

1. **Numbers are queried, never typed** (ND-04 / DQD-03). Every displayed count comes from SQL over seeded rows.
2. **Labels survive rendering** (ND-08 / INV-29). Sample mode stays labelled at header + value.
3. **No agent starts a run** (ND-03 / INV-13). The API is the only initiator; the runtime stays untouched.
4. **One writer per table** (INV-19) — enforced in schema comments and command layer.
5. **Fail closed** (ND-05): approvals expire, caps block, holdout never enters a send path.
6. **No visual redesign in this phase.** Structure, states, semantics only; the Figma pass comes later.
7. **Commit + push each phase**, one combined command per phase.
8. **Honest status.** A phase is `[x]` only with a passing command attached.

---

## Phase P-0 — Foundations (contract, storage, seed)

- [x] **P-0.1** `packages/workspace` package scaffold (`package.json`, tsconfig, build/test scripts) — `pnpm --filter @fleqi/workspace build` + `test`
- [x] **P-0.2** Versioned workspace read-model contract (`WorkspaceView`, `WORKSPACE_VIEW_VERSION`) — single source of truth, consumed by API and web (kills the duplicated fixture types)
- [x] **P-0.3** Real SQLite schema + migration runner (`node:sqlite`): workspace, source, account, usage_event, invoice, fact, mission, assignment, task, draft, approval, approval_intent, touch, reply, receipt, policy_config, decision_log — `test/db.test.ts`
- [x] **P-0.4** Deterministic Kestrel seed: 1,240 accounts; 800 eligible trials in window; exactly 168 activated (solo 60/400, team 108/400); 632 stalled; prior closed mission splits the 292 stalled team accounts 58 holdout / 117 control / 117 treatment (14 convert during the window); current proposed mission segments the 340 stalled solo accounts; 310 invoices — `test/seed.test.ts`
- [x] **P-0.5** Query layer: activation rate, arm totals, paid conversion, difference-in-rates + 95 % Wald CI, post-touch count — all from rows — `test/receipts.test.ts`, `test/commands.test.ts`
- [x] **P-0.6** Receipt issuance with canonical payload hash + append-only hash chain per workspace — `test/receipts.test.ts` (idempotent, chained, domain-valid)
- [x] **P-0.7** Policy config seeded from Architecture: **48 h approval expiry (24 h reminder)**, **1 send / 7 days, 3 / 30 days per contact**, suppression, stale-hold — `src/policy.ts`
- [x] **P-0.8** Tests: migration idempotency + FK enforcement, seed determinism, query math vs OF §5 formula, receipt hash stability — 24 passing

## Phase P-1 — Command layer (real state transitions)

- [x] **P-1.1** `loadSample` / `resetWorkspace` (restricted, idempotent seed, refuses unknown mode)
- [x] **P-1.2** `decideFact` / `editFact` (edits require re-confirmation; baseline cannot freeze while a fact is undecided)
- [x] **P-1.3** `freezeBaseline` (requires every fact decided and ≥ 1 confirmed; refusal is typed, no partial write)
- [x] **P-1.4** `confirmMission` (requires frozen baseline; splits the segment into holdout/control/treatment once) / `declineMission(reason)`
- [x] **P-1.5** `approveDraft` (Check 3): binding hash over recipient/subject/body/footer/claim refs, 48 h expiry, per-contact cap check (1/7 d, 3/30 d)
- [x] **P-1.6** `undoApproval` (only before pickup) and `secondIntent` (separate review, same binding must still match)
- [x] **P-1.7** `advanceMission` (simulated send sink): sends to the treatment arm only, records touches, replies, payments, closes the window
- [x] **P-1.8** Invariant guards: holdout never receives a touch; expired approval refuses; cap overrun refuses; binding mismatch revokes; every refusal is a typed error with no partial write
- [x] **P-1.9** Tests: one test per transition + every refusal path (expired, capped, double-confirm, undo-then-second-intent, advance-without-approval) — 11 passing

## Phase P-2 — HTTP API (`apps/api`)

- [x] **P-2.1** Hono app + Node server, `GET /v1/health`, `GET /v1/meta`
- [x] **P-2.2** `GET /v1/workspace` returning the versioned read model
- [x] **P-2.3** Command routes with zod validation and a typed error envelope (`E_STATE`, `E_EXPIRED`, `E_CAPPED`, `E_HOLDOUT`, `E_NOT_FOUND`)
- [x] **P-2.4** `GET /v1/receipts/:id` receipt detail
- [x] **P-2.5** `GET /v1/events` SSE stream (workspace revision changes)
- [x] **P-2.6** CORS + dev proxy configuration; no wildcard in production mode
- [x] **P-2.7** Tests: route table, happy path per command, error codes, SSE emits on mutation

## Phase P-3 — Web wiring (structure and states, no visual redesign)

- [x] **P-3.1** Async `WorkspaceClient` (fetch) + typed errors; fixture file deleted
- [x] **P-3.2** `WorkspaceProvider` states: loading / error+retry / ready, with the existing `LoadingState` / `ErrorState` primitives
- [x] **P-3.3** Demo bootstrap: an empty server workspace is loaded once and always labelled; no client-side fixture fallback
- [x] **P-3.4** Screen actions call the API: load/reset, confirm/edit/reject fact, freeze, mission confirm/decline, approve/undo/second intent, advance mission
- [x] **P-3.5** Every displayed metric carries a real server-issued receipt; `GET /v1/receipts/:id` resolves the same receipt (E2E checked)
- [x] **P-3.6** Primary nav uses product language (Knowledge, Mission, Draft review, Approve email); Check labels removed from navigation
- [x] **P-3.7** Tests: real command layer in an in-memory store, action → state transition, receipt drawer, invariant labels

## Phase P-4 — Correctness fixes from the audit

- [x] **P-4.1** Approval expiry 48 h everywhere (seeded current window is relative to the boot clock)
- [x] **P-4.2** Send caps 1/7 d and 3/30 d (no 200/24 h constant)
- [x] **P-4.3** Critic rule IDs use the real rulebook (`ai_claims.unproven_capability`, `truth.*`, `compliance.*`)
- [x] **P-4.4** Post-touch receipt carries its own inputs/counts (derived), not the estimate's
- [x] **P-4.5** `postTouchObserved` derived from events, never a literal
- [x] **P-4.6** `@fleqi/domain` + `@fleqi/workspace` actually imported by the web app
- [x] **P-4.7** Mission trace fields open real receipts

## Phase P-5 — Verification and handoff

- [x] **P-5.1** Turbo `typecheck build test` green, 0 cached (45/45 tasks)
- [x] **P-5.2** End-to-end script `scripts/e2e.mjs`: reset → facts → freeze → mission → approve → advance → results, run twice from clean DB
- [x] **P-5.3** Independent replay of the E2E script with a fresh database file (run 2 of the same script)
- [x] **P-5.4** Update `README.md` code shape, `apps/web/README.md`, test counts
- [x] **P-5.5** Commit + push, record the run IDs here

## Evidence (final run, 2026-12-08)

| Check | Command | Result |
|---|---|---|
| Whole monorepo | `pnpm exec turbo run typecheck build test --force` | **45/45 tasks**, 0 cached |
| Workspace layer | `pnpm --filter @fleqi/workspace test` | 4 files / 24 tests |
| Product API | `pnpm --filter @fleqi/api test` | 1 file / 9 tests |
| Web screens | `pnpm --filter @fleqi/web test` | 1 file / 19 tests |
| End-to-end | `node scripts/e2e.mjs` | `clean-1` and `clean-2` identical: revision 7, estimate +6 (−8 → +20), post-touch 8, receipt chain 24 |
| Browser walk | API :4000 + Vite :5173 | reset → facts → freeze → confirm → approve exact email → run window → results, all labelled Simulated |

## Phase P-6 — Next, not built (honest backlog)

These are deliberately out of scope for the backbone and are listed so the plan
is complete rather than silently truncated:

- [ ] **P-6.1** `apps/sender` real adapter (SES sandbox first) behind the Tool Gateway; still test-inbox only, still one approval per send
- [ ] **P-6.2** `apps/crawler` real source capture with provenance hashing, replacing seeded `source` rows
- [ ] **P-6.3** Auth + multi-workspace tenancy (`workspace_id` is already the chain key; no login exists yet)
- [ ] **P-6.4** Durable job runner for the 14-day window instead of the synchronous `advanceMission` simulation
- [ ] **P-6.5** Postgres migration path and read replicas (SQLite is single-writer by design today)
- [ ] **P-6.6** Figma design pass over the screen structure built in P-3 (visual only; no new business logic)
- [ ] **P-6.7** Critic evaluation set expanded beyond the seeded rule fixtures

## Phase P-7 — Screen blueprint (documentation, not code)

- [x] **P-7.1** `docs/04-delivery/screen-blueprint.md`: 10 routes, 5 overlays, every element, every control, command → HTTP route, state change, navigation, refusal and honest gap, verified against `apps/web/src`, `packages/workspace/src` and `apps/api/src` at `17d0427`
- [x] **P-7.2** Ownership logged: `docs/04-delivery/screen-blueprint.md` assigned to lead (LN-01); unlisted delivery path, no new directory or runtime code
- [ ] **P-7.3** Blueprint gaps from §17 triaged into P-6 items where they are product work (auth, sender, reminder job, receipt splits); the rest stay documented as present limitations

Blueprint is a description of the current build, not a claim that the §17 gaps are fixed.

---

## Progress log

| Date | Phase | Evidence | Commit |
|---|---|---|---|
| 2026-12-08 | plan written | this file | pending |
| 2026-12-08 | P-0, P-1 | `pnpm --filter @fleqi/workspace build`, `test` → 4 files / 24 tests pass | `09687e7` |
| 2026-12-08 | P-2, P-3, P-4 | API routes + SSE, web reads the read model, screens post commands; `@fleqi/api` 9 tests, `@fleqi/web` 19 tests | cf450b4 |
| 2026-12-08 | P-5 | turbo 45/45; `scripts/e2e.mjs` clean-1/clean-2 identical | cf450b4 |
| 2026-12-08 | P-7 | `docs/04-delivery/screen-blueprint.md` written from the code at `17d0427`; 10 screens, 5 overlays, 11 commands, 23 honest gaps | pending |
