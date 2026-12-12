# PRODUCT-TODO — Fleqi product build (live checklist)

> **Status of this file:** execution plan + live checklist for the product backbone.
> It does **not** replace `TODO.md` (the sealed governance ledger); it is the
> product-lane plan the founder asked for. Every item is updated in place
> (`[ ]` → `[~]` → `[x]`) in the same commit as the work.

**Owner:** lead (product lane) · **Created:** 2026-12-08 · **Base revision:** `805e027`
**Companion docs:** `docs/04-delivery/implementation-plan.md` (waves), `docs/04-delivery/workflow-and-ui-demo.md` (screens), `docs/03-architecture/Architecture.md` (invariants).

## §0 Product mode (binding from 2026-12-09)

**Build the real, final product, not a simulated test company.**

- A user signs up, belongs to a workspace, connects their real tools, and sees
  data that came from those tools. Sends go through a real provider to real
  recipients. Results come from real reply and payment events.
- The Kestrel seed, the prefilled demo workspace, `loadSample` and the
  synchronous `advanceMission` sink are **test fixtures inside the product**.
  They may run only when explicitly labelled Simulated. They are never the
  default path and never the only path.
- A future user-supplied template (design/animation) is a **visual reference
  only**. It does not license simulated business behaviour.
- Phases P-0–P-7 built the labelled demo scaffolding and proved the backbone.
  Phase P-6 is now the **real-product build** that replaces those fixtures with
  real ingestion, real execution and real measurement. Statuses there are
  honest: an item is `[x]` only with a real integration and a passing run.
- Do not claim completion of a real capability while its simulated fixture is
  still the active path. Record the gap instead.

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
- [x] **P-0.4** *(demo fixture; live path arrives in P-6.2)* Deterministic Kestrel seed: 1,240 accounts; 800 eligible trials in window; exactly 168 activated (solo 60/400, team 108/400); 632 stalled; prior closed mission splits the 292 stalled team accounts 58 holdout / 117 control / 117 treatment (14 convert during the window); current proposed mission segments the 340 stalled solo accounts; 310 invoices — `test/seed.test.ts`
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
- [x] **P-1.7** *(demo fixture; replaced on the live path by P-6.4/P-6.5/P-6.6)* `advanceMission` (simulated send sink): sends to the treatment arm only, records touches, replies, payments, closes the window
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

## Phase P-6 — Real product build (PRODUCT MODE, started 2026-12-09)

This phase replaces the demo scaffolding with the real product. Order follows
dependency: identity → ingestion → execution → measurement → durability →
visual pass. An item is `[x]` only when the simulated path is no longer the
active path and a real run is attached.

- [x] **P-6.1 Auth + tenancy** — real sign-up/sign-in (session cookies, scrypt
  password hashes, only token hashes stored), `app_user` / `workspace_membership`
  / `session` tables (migration 2), every route and query scoped by `workspace_id`
  from the session (never from the request body), SSE filtered per workspace.
  The first account owns a real **empty** workspace (`mode = live`,
  `fixture_id = none`); the Kestrel sample is loaded only by the explicit,
  labelled "Load the labelled sample" action, and reset refuses a live
  workspace. No sample is seeded at boot. Evidence: `@fleqi/api` 12 tests
  (session required, signup, empty workspace, cross-tenant SSE filter, signout),
  `node scripts/e2e.mjs` twice from a clean database. Limit: one owner per
  install; invitations and multi-workspace membership are not built yet and
  sign-up says so.
- [x] **P-6.2a Connector core + real ingestion** — `packages/connectors-core`:
  canonical records, CSV/JSON parsing with per-row rejection, idempotent
  ingestion by external id, payload-hash provenance on `source`, and the
  product-events webhook (`POST /v1/ingest/events`) authenticated by revocable
  per-workspace ingest keys (only hashes stored). Imports are session-scoped and
  the workspace is derived from the session. A live workspace is created at
  sign-up; the labelled sample can be cleared back to an empty live workspace.
  Evidence: 8 connector tests, 14 API tests, 25 workspace tests, turbo 48/48,
  `node scripts/e2e.mjs` twice.
- [x] **P-6.2b Stripe pull** — `pullStripe` in `@fleqi/connectors-core` reads
  customers, subscriptions (seat counts) and invoices and feeds the same
  canonical ingestion; the key comes from `STRIPE_API_KEY` or
  `FLEQI_STRIPE_KEY_FILE` and is never stored or logged. `POST /v1/sources/pull/stripe`
  is session-scoped and labels test-mode rows. Evidence: 3 pull tests (mapping,
  empty pull, no key in errors) and a real authenticated pull through the API:
  3 customers and 2 invoices ingested at 100 % match after test-mode rows were
  created in the sandbox. Note: the supplied restricted key can also write in
  test mode, so its permissions should be tightened in Stripe.
- [x] **P-6.2c HubSpot + PostHog pulls** — `pullHubSpot` reads CRM contacts
  (email, createdate) into canonical accounts, skips contacts without an email
  and reports paging; `pullPostHog` resolves the project, maps known event names
  to usage kinds, skips unknown ones and reports paging. `POST
  /v1/sources/pull/hubspot` and `/v1/sources/pull/posthog` are session-scoped and
  read `HUBSPOT_TOKEN` / `POSTHOG_API_KEY` (or the `FLEQI_*_KEY_FILE`
  alternatives); no token is stored or logged. Evidence: 6 pull tests, a real
  HubSpot pull (2 contacts ingested, match rate 100 %) and a real PostHog probe
  (project 805459, 0 events, so no rows yet).
- [x] **P-6.3a Grounded LLM analysis** — `packages/analysis`: computes the
  context from stored rows (window, sources, activation, stalled segments,
  billing), makes one real model call through `@fleqi/llm` with the shared
  `SpendGuard` ($100 ceiling / $95 hard stop), validates the JSON proposal, and
  writes facts, a mission and an unreviewed draft in one transaction. Numeric
  mission fields (segment size, holdout, detectable effect, window) are computed
  in code, never taken from the model; the draft gets no approval because the
  Critic has not run. The sample is refused. Evidence: 8 analysis tests, 20 API
  tests, and one real Sonnet run on 18 imported rows (3 inferred facts, proposed
  solo-segment mission, unreviewed draft, $0.0097 recorded in the spend ledger).
- [x] **P-6.3b-i Runtime storage ports** — durable append-only agent ledger
  (`agent_run`, `agent_run_step`, `agent_run_result`, `agent_llm_call`,
  `agent_verdict`, migration 6) plus live adapters for `RunLedgerPort`,
  `UsageSink`, `PolicyGatePort` (workspace entitlement, shared spend ceiling,
  Critic alias) and `ContextSourcePort` (metric contract and mission card), and
  Ed25519 run-token minting with the gateway's verifier. Evidence: 4 ledger
  tests + 6 port tests.
- [x] **P-6.3b-ii Tool executor and agent stores** — `createSqliteToolStore`
  (`packages/tool-gateway/src/sqlite-store.ts`) answers the agents' tools from the
  product store: Brain (search over real CRM/usage/billing/reply rows, proposed
  facts, confirmation requests, proof items, tags, versions), Analyst (saved
  queries run in an isolated per-workspace in-memory database with
  `query_only`, findings, evidence cards, value numbers, data issues) and
  Orchestrator (ranked findings, measurability from real accounts, library,
  offer menu, mission result/status, ledger and verdict totals, mission cards,
  flags). Agent-owned stores are migration 8; `agent_run` is a durable job
  (migration 9) started only by `POST /v1/agents/run` (INV-13). The Brain
  section context now reads stored facts. Evidence: 5 tool-gateway tests + 2
  worker handler tests. **One real chain 2026-12-12**: live Buyer Brain
  (`brain.section_builder@1.1.0`), Analyst (`analyst.explain@1.1.0`, wrote
  finding rank 1 + evidence card from a real saved query) and Orchestrator
  (`orchestrator.shortlist@1.1.0`) runs through the product gateway on real
  Sonnet/Opus calls (~$0.057, recorded in the spend ledger).
- [x] **P-6.4a Sender pipeline** — `apps/sender`: exact MIME construction
  (header-injection stripped, base64 body), immutable archive in the `message`
  table before any transport, and a pre-send re-check of approval state, expiry,
  binding hash, recipient workspace, holdout arm, suppression and per-contact
  caps. The delivery port defaults to a dry run that archives but never marks
  the approval sent; SES v2 is implemented with SigV4 and can only run when
  `FLEQI_SEND_MODE=ses`, `FLEQI_ALLOW_LIVE_SEND=1`, `FLEQI_FROM_ADDRESS` and a
  non-empty `FLEQI_SEND_ALLOWLIST` are all set (ES-01 gate). Wired to
  `POST /v1/approvals/:id/send`, the `send_retry` worker job on live workspaces,
  and the Approve-email screen. Evidence: 9 sender tests, 19 API tests, worker
  suite 153.
- [ ] **P-6.4b Live delivery** — one real SES send to a verified test inbox with
  founder authorisation, then production sending after the domain is verified
  and SES leaves the sandbox. **Test send done 2026-12-10** through the product
  sender port (MIME 444 bytes, SES v2 message id
  `012001a25de784bd-ea03cc30-8196-48bf-a31f-8973748ff18d-000000`, to a verified
  sandbox inbox). Production sending is still blocked: only sandbox recipients
  are verified and no domain is verified yet.
- [x] **P-6.5a Provider webhooks** — `POST /v1/ingest/replies` and
  `POST /v1/ingest/payments` accept mail/billing provider payloads authenticated
  by revocable workspace ingest keys. Ids are content-addressed from the
  provider's external id, so redelivery is a no-op; unmatched and invalid rows
  are counted, never dropped. Replies feed suppression (unsubscribe, bounce,
  complaint); payments write an invoice plus a `paid` usage event. The
  difference-in-rates estimate and receipts are already computed from these
  rows. Evidence: 4 intake tests and 21 API tests.
- [x] **P-6.5b Mailbox polling** — `packages/connectors-core/src/imap.ts` is a
  dependency-free IMAP4rev1 client over `node:tls` (LOGIN, SELECT, `UID SEARCH
  SINCE … FROM …`, `UID FETCH (BODY.PEEK[HEADER] BODY.PEEK[TEXT]<0.16384>)` —
  `PEEK` so polling never marks mail read). It only searches for sender
  addresses already known to the workspace (privacy: no other mail is touched),
  decodes encoded-word headers and quoted-printable/multipart bodies, and
  classifies positive/neutral/unsubscribe/bounce/complaint. A per-workspace
  `mailbox_cursor` (migration 7) keeps UIDVALIDITY + highest UID so a re-poll is
  a no-op and a renumbered mailbox resets safely. `measurement_poll` worker job
  polls on a 15-minute bucket and feeds the same `ingestReplies` path as the
  webhook, so replies link to the account's latest touch and write an
  `email_replied` usage event. The Leads screen now lists inbound replies.
  Evidence: 3 mailbox-polling tests + 2 cursor/linkage tests. **Live proof
  2026-12-11**: a real Gmail mailbox (`imap.gmail.com`, app password) was
  polled; a self-addressed test message was ingested once (cursor 10718,
  `reply` row `positive`, `email_replied` event, `replies.ingested 1 accepted`),
  and the next poll returned `0 matched messages` — no duplicate.
- [x] **P-6.6a Durable job queue + worker loop** — `job` table (migration 4) and
  `packages/workspace/src/jobs.ts`: content-addressed idempotent enqueue,
  lease-based claims, stale-lease release, bounded exponential retry, and
  handlers for approval reminders/expiry and mission-window checks. `apps/worker`
  runs the loop (`pnpm --filter @fleqi/worker jobs`) across every workspace;
  state is in SQLite so a restart loses only the in-flight lease. Unconfigured
  adapters (source sync, send retry, measurement poll) fail explicitly rather
  than pretending to run. Evidence: 6 queue tests + 3 worker-loop tests, worker
  suite 153 passing.
- [x] **P-6.6b Live handlers** — the worker registers real adapters: `send_retry`
  delivers an approved email through the sender (dry-run by default, SES behind
  the explicit gate); `source_sync` pulls Stripe, HubSpot or PostHog when that
  provider's key is configured, scheduled once per 15-minute bucket;
  `approval_reminder`, `approval_expiry` and `mission_window` act on state.
  `measurement_poll` polls the configured mailbox (P-6.5b) and fails explicitly
  when no mailbox is configured. The live UI no longer offers the synchronous
  `advanceMission` window.
- [x] **P-6.7a Local runtime and readiness** — validated environment
  (`apps/api/src/config.ts`: port, DB path, origins, secure cookies, SSE
  heartbeat; every problem listed at once and exit 2 on invalid config), SQLite
  WAL with a 5 s busy timeout, `/v1/health` liveness plus `/v1/ready` (database
  reachable, all migrations applied, sign-up state), and a one-command local run
  (`pnpm dev` → build servers, then API + durable worker + SPA with clean
  shutdown). Verified in the running app.
- [x] **P-6.7b Hosted deployment (SQLite + Fly.io)** — live at
  **https://fleqi-prod.fly.dev** since 2026-12-11. One 512 MB machine in
  Singapore runs the API, the built SPA on the same origin, and the durable job
  loop; a 1 GB volume at `/data` holds `workspace.db` (WAL) and
  `spend-ledger.jsonl`, so restarts and deploys keep both. Secrets (Anthropic
  key, Gmail IMAP, Stripe test key) are Fly secrets, never in the repo.
  Verified from the public URL: `/v1/health` ok, `/v1/ready` ready with schema
  7, `/` and `/leads` return the SPA over HTTPS with Figtree and Red Hat Mono
  loaded, sign-up is open on the empty database, and the Fly health check
  passes. The machine stays running (`min_machines_running = 1`) so the worker
  ticks without traffic. Postgres remains unproven: RDS still does not admit
  `223.239.60.13`.
- [x] **P-6.8a Critic on real output** — `reviewDraft` in `@fleqi/analysis`
  makes a separate Critic call that receives only the exact draft, its claim
  ledger and the stored evidence numbers (no writer prompt or reasoning). It
  records the verdict on the draft, enforces an opt-out hard rule, and queues a
  bound approval only on a pass. Evidence: 13 analysis tests and one real review
  of the real LLM draft (pass, approval queued).
- [x] **P-6.8b Critic evaluation set** — six labelled drafts (safe, fabricated
  statistic, missing opt-out, guaranteed outcome, pressure, off-topic) with
  acceptable verdict sets, run as real guarded Critic calls only under
  `FLEQI_LIVE_EVAL=1`. The first run exposed one miss (missing opt-out returned
  revise), the product was strengthened so a missing opt-out always blocks, and
  the set then passed 6/6. Record: `evals/critic-live/README.md`. It is a
  calibration start, not an accuracy claim.
- [ ] **P-6.9 Visual pass** — apply the founder-supplied design/animation
  template to the screen structure built in P-3; visual only, no new business
  logic, no simulated behaviour introduced by the template. *(2026-12-10: the
  HTML prototype arrived and its design system was adopted - Figtree + Red Hat
  Mono self-hosted from the file, peacock/ink/mist palette, §2.3 type scale,
  4-128 px space scale, 12/16/24 radii, pill buttons, mist cards. Every `fq-`
  component was re-styled without changing behaviour; `docs/design/design-system.md`
  was rewritten from the prototype. No animation template supplied yet.)*
- [x] **P-6.10 Remove demo-only defaults** — production boot never seeds Kestrel
  or preloads a workspace (`apps/api/src/server.ts` opens the database only);
  fixture code runs only through the explicit sample action, and the Simulated
  header stays on every screen while `mode = sample`. The sample can be cleared
  back to an empty live workspace, and reset refuses live data.

## Phase P-7 — Screen blueprint (documentation, not code)

- [x] **P-7.1** `docs/04-delivery/screen-blueprint.md`: 10 routes, 5 overlays, every element, every control, command → HTTP route, state change, navigation, refusal and honest gap, verified against `apps/web/src`, `packages/workspace/src` and `apps/api/src` at `17d0427`
- [x] **P-7.2** Ownership logged: `docs/04-delivery/screen-blueprint.md` assigned to lead (LN-01); unlisted delivery path, no new directory or runtime code
- [x] **P-7.3** Blueprint gaps from §17 triaged in place (2026-12-12): each of the 23 gaps is tagged resolved, partial, owned by a P-6 item or a limitation. Auth (#1), the sender (#3, partial), suppression/reminder (#6, partial) and the running mission state (#10) are resolved or partly resolved by P-6 work; #18 is partial now that real agent runs exist; the rest stay documented as present limitations.

Blueprint is a description of the current build, not a claim that the §17 gaps are fixed.

---

## Progress log

| Date | Phase | Evidence | Commit |
|---|---|---|---|
| 2026-12-08 | plan written | this file | pending |
| 2026-12-08 | P-0, P-1 | `pnpm --filter @fleqi/workspace build`, `test` → 4 files / 24 tests pass | `09687e7` |
| 2026-12-08 | P-2, P-3, P-4 | API routes + SSE, web reads the read model, screens post commands; `@fleqi/api` 9 tests, `@fleqi/web` 19 tests | cf450b4 |
| 2026-12-08 | P-5 | turbo 45/45; `scripts/e2e.mjs` clean-1/clean-2 identical | cf450b4 |
| 2026-12-08 | P-7 | `docs/04-delivery/screen-blueprint.md` written from the code at `17d0427`; 10 screens, 5 overlays, 11 commands, 23 honest gaps | `eff0a98` |
| 2026-12-09 | PRODUCT MODE | §0 rule added; P-6 redefined as the real-product build (auth, ingestion, analysis, send, measurement, runner, storage, design pass); demo fixtures explicitly labelled | `00b299f` |
| 2026-12-09 | P-6.9 (in progress) | tokens, type, nav rail and Today rebuilt from the PDF; fonts self-hosted (Archivo + IBM Plex Mono); `pnpm exec turbo run typecheck build test --force` 45/45, 0 cached | `d76ef19` |
| 2026-12-09 | P-6.9 (frame pass) | all 10 screens checked against their frames; hero figures on Findings/Results, two-column draft review, bound exact-email document, shared card/table/label system across the rest; turbo 45/45, 0 cached; `node scripts/e2e.mjs` passed twice from a clean database | pending |
| 2026-12-09 | P-6.1 | real accounts, sessions and tenancy: migration 2, session-scoped API, empty live workspace by default, labelled sample only on demand; `@fleqi/api` 12 tests, turbo 45/45, `node scripts/e2e.mjs` twice | pending |
| 2026-12-09 | P-6.2a | `@fleqi/connectors-core`: CSV/JSON import, idempotent external-id ingestion, payload-hash provenance, product-events webhook with revocable ingest keys; turbo 48/48, e2e twice. Stripe/HubSpot pulls remain blocked on a provider key (P-6.2b) | pending |
| 2026-12-10 | P-6.6a, P-6.10 | durable `job` queue + worker loop (leases, stale release, retry/backoff, expiry/reminder/window handlers); boot no longer seeds and the sample is explicit-only; workspace 31 tests, worker 153 tests | pending |
| 2026-12-10 | P-6.7a | validated API config, WAL busy timeout, `/v1/ready`, `pnpm dev` one-command run (API + worker + SPA) verified; API 18 tests | pending |
| 2026-12-10 | P-6.4a | `apps/sender`: exact MIME + immutable archive, pre-send re-checks (state, expiry, binding, holdout, suppression, caps), dry-run default, SES v2 with SigV4 behind an explicit live gate; API route, worker job and Approve-email action wired; sender 9 tests, API 19, worker 153 | pending |
| 2026-12-10 | P-6.4b (test send) | one founder-authorised SES v2 test message delivered through the product sender port to a verified sandbox inbox; message id `012001a25de784bd-ea03cc30-8196-48bf-a31f-8973748ff18d-000000`. Production sending still blocked on domain verification | pending |
| 2026-12-10 | P-6.2b | Stripe pull adapter + `POST /v1/sources/pull/stripe`, real authenticated pull against the supplied test key (empty test account). HubSpot value rejected (401) → P-6.2c blocked; PostHog key verified. connectors 11 tests | pending |
| 2026-12-10 | P-6.2c | HubSpot pull adapter + `POST /v1/sources/pull/hubspot`; real pull ingested 2 contacts (match rate 100 %). PostHog pull adapter added; real probe resolves project 805459 with 0 events. connectors 17 tests | pending |
| 2026-12-10 | P-6.9 (design system) | HTML prototype adopted: Figtree + Red Hat Mono extracted and self-hosted, prototype colour/type/space/radius/motion tokens and component styles applied to every `fq-` class; `design-system.md` rewritten; web 19 and ui 4 tests pass | pending |
| 2026-12-10 | P-6.3a | `@fleqi/analysis`: grounded context from rows, one guarded LLM call, validated proposal, facts + mission + unreviewed draft written transactionally; real Sonnet run on 18 imported rows cost $0.0097; turbo 54/54, e2e twice | pending |
| 2026-12-11 | P-6.5a, P-6.6b | reply/payment webhooks with ingest keys (idempotent, suppression + invoices); worker source-sync handler for configured providers and real send handler; workspace 35 tests, API 21, worker 153 | pending |
| 2026-12-11 | P-6.8a | independent Critic review (`reviewDraft`): restricted evidence, opt-out hard rule, approval only on pass; real review of the real draft returned pass and queued the approval; then founder approval + dry-run archive of the exact MIME (854 bytes, `4fe60c…`), approval not marked sent. analysis 13 tests | pending |
| 2026-12-11 | P-6.2b (live data) | Stripe sandbox populated through the API (3 customers, 1 subscription qty 3, 2 invoices); real pull through the product ingested 3 accounts and 2 invoices at 100 % match. The restricted key can write in test mode and should be tightened | pending |
| 2026-12-11 | P-6.8b | six-case Critic calibration set run live: first run 5/6 (missing opt-out returned revise), opt-out made a hard block, rerun 6/6; cost $0.054, ledger $15.74 of $100. Record in `evals/critic-live/README.md` | pending |
| 2026-12-11 | P-6.5b | dependency-free IMAP client, per-workspace mailbox cursor, `measurement_poll` worker job feeding `ingestReplies`, inbound-reply list on Leads; live Gmail poll ingested one real reply once (cursor 10718, `email_replied` event), second poll accepted nothing; connectors 24 tests, workspace 41 | pending |
| 2026-12-11 | P-6.7b (single-origin runtime) | API can serve the built SPA on its own origin (`FLEQI_WEB_DIR`, index fallback, `/v1` untouched) and run the durable loop in-process (`FLEQI_WORKER=1`) for hosts with one disk; generic `PORT` accepted; LLM key can come from `ANTHROPIC_API_KEY`. Verified on a fresh DB on port 4200: `/` and `/leads` served the SPA, assets 200, `/v1/ready` ready with schema 7, sign-up then sign-in worked, worker ticked in-process | pending |
| 2026-12-11 | P-6.7b (live) | deployed to Fly.io `fleqi-prod` (sin, shared-cpu-1x 512 MB, 1 GB volume at `/data`); public URL `https://fleqi-prod.fly.dev` serves the SPA over HTTPS with both fonts loaded, `/v1/health` ok, `/v1/ready` schema 7, sign-up open, health check passing; Anthropic, Gmail IMAP and Stripe test secrets set as Fly secrets; first founder account left for the founder | pending |
| 2026-12-12 | P-6.3b-ii | SQLite tool executor for Brain/Analyst/Orchestrator tools, agent-owned stores (migration 8), `agent_run` durable job (migration 9) and `POST /v1/agents/run`; live chain Buyer Brain → Analyst (finding + evidence card) → Orchestrator on real model calls, ~$0.057; tool-gateway 18 tests, worker 161 | pending |
| 2026-12-12 | P-7.3 | all 23 blueprint §17 gaps triaged and tagged in `docs/04-delivery/screen-blueprint.md` | pending |
