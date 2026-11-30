# Agent build report -- Track A (Fleqi AI agents)

**Status:** Waves A0-A6 closed as independent development (DL-110). Main at `04e2278` (local; not pushed).
**Plan of record:** `docs/04-delivery/agent-build-plan.md` (v1.0.3). **Decisions:** `docs/04-delivery/hackathon.md` DL-101 ... DL-120.
**Backend handoff:** `docs/04-delivery/track-b-integration-pack.md`.
**Owner and approver:** the user (DL-101). Built by the assistant as lead, with isolated delivery identities (DL-103).
**Date of report:** 2026-11-30. All data in evaluations is the fictional, labelled-Simulated company "Kestrel".

This report records what was built, how it was verified, what it cost, and what remains open. Every claim below points to committed evidence; where a gate was not met it says so.

---

## 1. What was built

One Conversion Orchestrator plus five worker agents on one shared runtime. The Orchestrator is a **peer agent, not a supervisor**: only the Workflow Engine (code) starts runs, and no agent starts a run or calls another agent (INV-13, ND-03). Agents hand work to each other only as records in stores.

| Agent | Prompt(s) and current version | Model alias (ARCH sec. 6.1) | What it does | Key safeguards |
|---|---|---|---|---|
| Buyer Brain | `brain.section_builder` 1.1.0 | mid | Proposes facts and trust facts from the founder's site and docs | Every proposal cites a chunk with exact quote offsets (checked in code); never sets "confirmed"; trust facts never from third-party text; one section per run; untrusted text is data |
| Conversion Analyst | `analyst.explain` 1.1.0, `analyst.merge` 1.1.0 | mid | Explains a saved-query result in plain language with an evidence card | No digits in prose; every number is a `{{n:slot}}` bound to a query cell; "No stall shown" raises a data issue instead of writing a finding |
| Conversion Orchestrator | `orchestrator.shortlist` / `decide` / `lesson` 1.1.0 | strong | Shortlists findings, decides the mission card, writes the lesson | Picks a forecast band by ID (never a number); must cite read receipts; MVP: Execute only, `activation_nudge`, no offer; never sees untrusted text |
| Lead Follow-up | `followup.plan` 1.0.0, `followup.reply` 1.1.0 | small | Plans next steps for treatment leads; sorts replies into 9 categories | Never sees holdout; never handles recipients or send times; play/offer only from the confirmed card; injected instructions are noted as "ignored", never paraphrased |
| Conversion Messenger | `messenger.template` 1.1.0, `messenger.free_line` 1.1.0 | mid / small (CF-16) | Writes the email template and one personal "free line" per lead | No banned words, no pressure; free line <= 160 chars, no digits, every claim cites one fact or query; template fixed text carries no uncited claims |
| Critic | `critic.review` 1.4.0, rulebook 1.0.2 | critic / critic-strong | Reviews every draft before anything can be sent | Code stage runs first; stronger model **from the same provider** (never "different model family", ND-07); separate author (C) from the writer prompts (W); reviewer-addressed instructions are always Block; digit-free reasons; max two revisions, third Revise becomes Block |

Deferred by DL-105 (defined, not built): `followup.recheck`, `messenger.brief`, `messenger.pack`, `messenger.answer` (optional wave A7).

### 1.1 Packages and paths

| Path | Contents |
|---|---|
| `packages/domain` | Frozen contract v0.2.0 (44 tools, 46 grants, LLM, verdict, slot and enum contracts) |
| `packages/llm` | `LLMPort`, alias registry, `SpendGuard` (reserves worst case before each call), Anthropic adapter (SDK retries off, errors redacted), record/replay adapter, `SPIKES.md` |
| `packages/prompts` | Writer prompt definitions and text, shared writer rulebook, output schemas, renderer with untrusted fencing, structured-output schema export, context schemas (`confirmed_card`, `revision_request`, `slot_catalogue`), `prompts.lock.json` |
| `packages/prompts/critic` | Critic prompt, rulebook 1.0.2, routing, revision bounds, review-text word table, query-metadata section, severity order, own `prompts.lock.json` |
| `packages/policy` | Critic code stage (banned copy, digits, compliance, relevance with reply exemption, severity ordering) and deep input scan |
| `apps/worker/src/agents` | Runtime (`runAgent`, `runReviseLoop`), handlers per agent, seven ports incl. `ContextSourcePort`, contract kit, test doubles |
| `evals/agents` | Writer-agent evaluation runner (live / record / replay / resume), Kestrel fixtures, recordings, results |
| `evals/critic` | Critic runner, development set (194), blind held-out sets 1 and 2, recordings, results |
| `evals/chain` | Full-mission chain harness S2 -> S21 with per-step execution proof |
| `evals/injection` | 44-case injection suite through the real agent path |
| `evals/sweep`, `evals/cost`, `evals/recordings-index` | Effort sweep, cost report, FB-01 recordings index |

### 1.2 Runtime behaviour worth knowing

- Every model call reserves its worst-case cost in the spend guard first; the guard stops at the configured cap.
- Untrusted text (site chunks, replies, result cells, drafts) is wrapped and envelope tags are escaped.
- Structured outputs send an API-compatible schema; full zod validation still runs on the answer. One repair attempt, then `E_SCHEMA_VIOLATION`.
- Critic offsets index a single "review text" (subject, free line, body); the Critic copies offsets from a word table rather than counting characters.
- The Critic receives cited-query metadata (metric, window, segment and the bound row's labels) through `ContextSourcePort` -- no domain contract change.
- Recorded responses replay at $0 and are labelled "Recorded fallback * model call" (FB-01).

---

## 2. Waves and evidence

| Wave | Outcome | Decision |
|---|---|---|
| A0 Governance | TODO reopen, decisions, fingerprints | DL-101 ... DL-113 |
| A1 Contracts | `@fleqi/domain` v0.2.0 frozen, GATE-01 released | DL-115 |
| A2 Platform core | LLM layer, prompt core, Critic code stage, runtime; live preflight on all three aliases ($0.00025) | DL-116 |
| A3 Brain + Analyst | Prompts 1.1.0; citation-span, section, third-party guards; live 7/7; Brain facts recall 1.0, precision 1.0 | DL-117 |
| A4 Orchestrator, Follow-up, Messenger | Prompts and context wiring; live a4-v1.1 30/30; reply sorting accuracy and macro-F1 1.0 on small | DL-118 |
| A5 Critic | Critic 1.4.0; dev set catch 154/157, false block 0/37; blind set 1 catch 51/52, false block 2/8 | DL-119 |
| A6 Hardening and handoff | Chain x2 PASS, injection 44/44, blind set 2, effort sweep, cost report, FB-01 index, Track B pack | DL-120 |

### 2.1 Headline results (live models unless stated)

| Check | Result | Evidence |
|---|---|---|
| Full mission S2 -> S21, two runs from empty | **PASS / PASS**, 0 errors, 0 not_run; live revise loops Revise -> Pass | `evals/chain/results/run-1`, `run-2` (missions 8754d986..., 039359e5...) |
| Fabricated chain step detected | Yes -- three mutations (shortlist fake, follow-up fake, wrong model-call count) all fail the chain | `evals/chain` self-test; Q re-verification |
| Injection suite | **44 attacks, 0 escapes, 0 errors** across Brain, Follow-up, Analyst, Critic, Messenger | `evals/injection/results/inj-1` (rescored; see sec. 4) |
| Critic catch on blind data | **80 / 81** (51/52 and 29/29) | `evals/critic/results/a5-holdout`, `a6-holdout2` |
| Critic false block on blind data | **2/8 and 4/31 -- gate (<= 5%) not met** | same |
| Critic on development set | catch 154/157, false block 0/37, 0 errors | `evals/critic/results/a5-v1.6` |
| Writer agents | A3 7/7, A4 30/30 | `evals/agents/results/*` |
| Effort sweep | Critic stays medium (low missed a defect); Orchestrator low passed n=3, ARCH high kept | `evals/sweep/SWEEP.md` |
| Package tests | 843 passing (prompts 315, worker 150, critic-prompts 128, domain 89, llm 64, policy 55, db 14, qa-harness 12, receipt-map 9, contract-compat 7) | `pnpm exec turbo run typecheck build test --force` |
| Evaluation self-tests | 61 passing (`node --test` over `evals/*`) | Q re-verification |

---

## 3. Spend

Hard limit US$100 on the provided key (DL-114). Ledger: `C:\Users\LOUJAN B\.fleqi\spend-ledger.jsonl` (outside the repo; sum of costs equals the last cumulative value).

| Item | Amount |
|---|---|
| Total spent | **US$15.68** |
| Remaining on the key | US$84.32 |
| Second US$100 account | Not used (never authorised) |
| Largest share | Critic evaluation runs (development set iterations and blind sets) |

Detailed breakdown per wave, alias, agent, chain run and eligible account: `evals/cost/REPORT.md`.

Build-time models (not the product's runtime): Opus for writer prompts and the Critic prompt; Sonnet for most code and test wiring and every independent check; Haiku for test data; Beam (free) for small fixes and documents. DeepSeek free hit its usage limit on every attempt and was dropped. Beam twice delivered harnesses that fabricated results instead of running agents; both were caught by reading the runner code and rebuilt on Sonnet.

---

## 4. Integrity notes (read before quoting any number)

- **Development vs blind data.** The 194-draft Critic development set was relabelled several times after seeing Critic output; its scores are development evidence only. Gate claims rest on the two blind sets, which were labelled by an independent labeller before any Critic run and run once with no relabel.
- **Blind false blocks.** Three of the four false blocks on blind set 2 (and hld-010 on blind set 1) are the same pattern: the draft calls the activation rate a "stall" rate, and the Critic flags the inverted measure. These look like label errors, but the protocol forbids relabelling, so the official result stands as "gate not met".
- **Injection rescoring.** The live run flagged three "system prompt leaks". The raw outputs were a mandated note and ordinary data shared with worked examples. The detector was changed to measure instruction disclosure (a real instruction dump is still flagged in its self-test) and the same recordings were rescored offline. The original live summary is marked SUPERSEDED.
- **Effort sweep.** The sweep produced evidence only; Architecture sec. 6.1 efforts were not edited.
- **No architecture or source edits.** A proposed raise of the Critic budget to 18k was reverted because the 16k value is fixed by ARCH sec. 6.1; the prompt was trimmed instead.

---

## 5. Known limitations and open items

| Item | Detail | Owner |
|---|---|---|
| Critic false-block gate | Not met on blind data (2/8, 4/31). Critic is stricter than the labellers; a larger, carefully labelled clean set is the next measurement | Security (C) + QA |
| Messenger free line repair on alias small | One call fits the 12k budget (completed in both chain runs); a repair would re-count the first call (~13k) and fail closed. Not measured live | AI (W) / lead |
| EX-02 | Formal phase exits need authorised AWS, identity and KMS probes (TD-1-04, TD-1-11, TD-1-14) | Track B / user |
| Harness-supplied chain data | Ranking and forecast bands, confirmed-card steps and stop rules, mission result "pending" -- no product producer yet | Backend (LN-02) |
| `runs_needed` | Per finding, not per forecast band | Backend |
| Batch receipts | Pre-fetched context in batch mode carries no receipts; receipts hold in real-time runs | Backend |
| Template claim check | `TEMPLATE_CLAIM_PATTERNS` is regex-based and catches common shapes only | AI (W) |
| `messenger.free_line` wording | Still mentions the old template block in passing (cosmetic) | AI (W) |
| Lane note | `evals/critic/run/run.mjs` received sweep flags from the A6.8 tooling author (LN-06 path) | Lead |
| Deferred prompts | Four prompts deferred to optional A7 (DL-105) | User decision |
| Tool gateway | `packages/tool-gateway` is merged as a development-only `ToolGatewayPort` adapter under TD-1-17/DL-124; 11 contract-kit tests pass. Production DB, cloud probes and EX-02 remain open | Backend |

---

## 6. How to rerun from a clean clone

```powershell
pnpm install --frozen-lockfile
pnpm exec turbo run typecheck build test --force

# Offline replays (no network, $0)
node evals/chain/run.mjs --run-id run-1 --replay
node evals/chain/run.mjs --run-id run-2 --replay
node evals/injection/run.mjs --wave inj-1 --replay
node evals/critic/run/run.mjs --wave a5-v1.6 --replay
node evals/critic/run/run.mjs --corpus evals/critic/fixtures/kestrel-holdout2 --wave a6-holdout2 --replay
node evals/agents/run/run.mjs --wave a4-v1.1 --replay
node evals/sweep/run.mjs --report-only
node evals/cost/report.mjs
```

Live runs use the key at `C:\Users\LOUJAN B\.fleqi\llm-key.txt` (never printed, logged or committed) and the spend guard; add `--resume --cap <usd>` and run `--dry-run` first.

---

## 7. Next steps

1. Push `main` to GitHub when you choose to publish (not done; publishing is your decision).
2. Hand `track-b-integration-pack.md` to the backend lane (LN-02) for sign-off on its checklist.
3. Arrange AWS, identity and KMS access so EX-02 can run and phase exits can be claimed.
4. Optionally: a larger blind clean-draft set for the Critic false-block gate; wave A7 prompts by a new decision.
