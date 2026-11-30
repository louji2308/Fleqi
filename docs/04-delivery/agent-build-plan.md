# Fleqi AI-agent layer — build plan (Conversion Orchestrator + five agents)

> **Build outcome (2026-11-30):** waves A0–A6 are closed (DL-117…DL-120). What was built, results, spend and open items are recorded in `docs/04-delivery/agent-build-report.md`.

| Field | Value |
|---|---|
| Status | **APPROVED plan of record** — DL-101 to DL-108 (`docs/04-delivery/hackathon.md`) |
| Version | 1.0 — 2026-11-27 |
| Owner | LN-01 lead (DL-102). The user is the product owner and approver of this plan (DL-101). |
| Scope | The six AI agents CMP-07…CMP-12, their shared runtime, prompts, output schemas, model layer and evaluations |
| Authority | This plan never overrides a source. On conflict the source wins in the order ARCH > OF > TT > BPF > PV > RM > MOD (AGENTS.md ES-03), and this plan is corrected by a new DL row |
| Evidence rule | Everything below is planned work, not a claim of implementation (ND-06). A wave is done only when its exit evidence exists and an independent actor in another lane has rerun it (DOD-08) |

**DG-01 trace.** `packages/{domain,llm,prompts,policy}`, `apps/worker/src/agents`, `evals/{agents,critic}` + agents CMP-07…CMP-12 → TD-1-06 (PH-1/WV-0), TD-1-13, and agent items in PH-2/WV-1 and PH-3/WV-2 → S-M03, S-M04, S-M05, S-M06, S-M07, S-M10, S-M11, S-M12 → K-02, K-03, K-07, K-10, K-11 → BT-2…BT-6, BT-8/BT-9 → EX-01…EX-06, EX-09, EX-10 → PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7.

## 0. Re-anchor digest

Six agents, one runtime. **The Conversion Orchestrator is a peer agent, not a supervisor**: no agent starts a run or calls another agent (ND-03, INV-13). The Workflow Engine (code) starts every run and agents hand work to each other only as records in stores. Models choose among IDs supplied by tools and never type numbers (INV-10, INV-11). The Critic is a stronger same-provider model with a separate prompt and restricted evidence, never described as a different model family (HD-06, ND-07). Ask mode only. Build order: A0 governance → A1 contracts and TD-1-06 → A2 platform core → A3 Brain and Analyst ∥ A5 Critic → A4 Orchestrator, Follow-up and Messenger → A6 hardening and handoff → optional A7. Writer author W and Critic author C are isolated identities (DL-103). Live model access per §16; credentials never enter the repository, a chat, a model context or an evidence bundle.

---

## 1. Purpose and scope

**In scope:**
- The six agents: Buyer Brain (CMP-07), Conversion Analyst (CMP-08), Conversion Orchestrator (CMP-09), Lead Follow-up (CMP-10), Conversion Messenger (CMP-11), Critic and Ethics Gateway (CMP-12).
- The agent runtime: run loop, budget ladder, validators, repair, real-time tool loop, Batch path.
- The model layer: `LLMPort`, alias registry, budget guard, usage logging, replay.
- Prompts, agent definitions and output schemas, versioned.
- The Critic's code stage and input inspection in `packages/policy` (LN-06, Critic author only).
- Agent evaluations: `evals/agents` (LN-05) and `evals/critic` (LN-06).
- Additive shared contracts in `@fleqi/domain` v0.2.0 that the agents and Track B both need.

**Out of scope** (Track B; the agent layer depends on them through ports, DL-106):
- Temporal and Graphile workflows (WF-01…WF-16) and run-token minting.
- The real Tool Gateway (CMP-02) handlers and transports.
- Postgres schemas, roles, views, RLS and migrations.
- Policy Engine checks outside the Critic code stage (caps, suppression, eligibility, card validation).
- Send Service, Measurement, Data Pipeline, web app.
- Embeddings (`embed`, Titan V2 on Bedrock): used by code jobs and search, not by an agent run in this build.

---

## 2. Sources read for this plan

Ten Claude Sonnet 5.5 (high effort) reader sessions read every line and reported with exact section and line citations (2026-11-27):

| Source | Lines |
|---|---|
| `docs/03-architecture/Architecture.md` | 2,117 (four ranges) |
| `docs/03-architecture/Tools_and_Technologies.md` | 910 |
| `docs/02-product-sources/ORCHESTRATOR_FLOW.md` | 539 |
| `docs/02-product-sources/Business problem flow.md` | 466 |
| `docs/00-intent/product-intent.md` | 49 |
| Product Visualization, Roadmap, retired Modules (docx, text-extracted) | 972 / 219 / 98 |
| `docs/04-delivery/hackathon.md` as read at `8ab0180` (HD-01…HD-19, DL-001…DL-100) | 206 |
| `implementation-plan.md`, `workflow-and-ui-demo.md`, `TODO.md`, `README.md`, `README-CONTRACTS.md`, `track-a-handoff.md` | 181 / 147 / 148 / 48 / 85 / 63 |
| `scope.md`, `winners-playbook.md`, Championship Dossier (the source file itself ends inside its §5) | 147 / 140 / 231 |
| All code, tests, fixtures and configs in `packages/*` (84 tests) | — |

---

## 3. Decisions of record

| ID | Decision | DL |
|---|---|---|
| D1 | The assistant builds the agent layer under the user's direction; the user stays owner and approver. DL-085's boundary is superseded | DL-101 |
| D2 | Path owners: `packages/llm/**`, `packages/prompts/**` (excl. `critic/**`), `apps/worker/src/agents/**` → LN-04 (writer author W); `packages/prompts/critic/**`, `evals/critic/**` → LN-06 (Critic author C); `evals/agents/**` → LN-05; this file → LN-01 | DL-102 |
| D3 | Author separation through isolated subagent identities W, C, Q, S | DL-103 |
| D4 | Live model access now: the user provides credentials and a spend ceiling (§16) | DL-104 (NEEDS-FOUNDER until received) |
| D5 | Build 11 MVP prompt IDs; declare 4 DEFERRED (optional A7) | DL-105 |
| D6 | Agent layer only, against ports with a contract-test kit; doubles are labelled and test-only | DL-106 |
| D7 | Orchestrator selects a code-computed forecast band; no model-typed numbers | DL-107 |
| D8 | This plan v1.0 adopted; Orchestrator alias `strong` (ARCH §6.7 over OF C-05) | DL-108 |

---

## 4. How the six agents work together

```
Workflow Engine (code, Track B) — the only starter of runs; mints a scoped run token per run
      │ passes IDs only (INV-34)
      ▼
runAgent(definition, trigger, token)                      ← apps/worker/src/agents (this build)
  gates → assemble context → token budget → model call → validate (+1 repair) → write tools → close run
      │ writes records through the Tool Gateway (CMP-02)
      ▼
Stores (one writer per table) ──► the next workflow step starts the next agent's run
```

Mission chain (OF §4 steps; `[ ]` = not an agent):

```
Brain S2/S5/S6 → [Check 1: founder confirms facts and metric contract]
→ Analyst S8 → Analyst merge + [code ranks, measurability] S9
→ Orchestrator shortlist + decide S10 → [code validates card: 7 rules] → [Check 2: founder locks mission]
→ [code eligibility S12] → [Measurement split S13] → Follow-up plan (treatment accounts only) S13
→ Messenger template S14 → Critic → [founder approves template]
→ [code fills slots] → Messenger free line + claim ledger S15 → [Policy Engine] → Critic S16 (≤ 2 revisions)
→ [Check 3: exact approval] → [sender: live re-check, sandbox send] S17–S18
→ Follow-up reply (labelled simulated replies, optional) S19 → [Measurement S20]
→ Orchestrator lesson S21 → Brain new version
```

The Orchestrator decides **what** to work on (mission, card, forecast band, lesson). The Workflow Engine decides **when** and **who** runs. Governed autonomy (HD-10): agents reason, choose tools and revise within a mission; code starts runs and a person approves every send.

---

## 5. Pre-build blockers and status

| # | Blocker | Status |
|---|---|---|
| B1 | DL-085 barred the assistant from agent code | **Resolved** — DL-101 |
| B2 | Writer-prompt author ≠ Critic-evaluation author (TP-04/TP-06) | **Resolved** — DL-103 identities |
| B3 | No credentials or spend ceiling (TD-1-13) | **Open** — user provides per §16 (DL-104) |
| B4 | Tool Gateway, Workflow Engine and DB roles do not exist | **Resolved for this build** — ports and contract tests (DL-106) |
| B5 | `TODO.md` banner still stated DL-085 and is sealed | **Resolved** — controlled seal reopen DL-109 |
| B6 | PH-2 and PH-3 entry require PH-1 exits EX-01 **and** EX-02; EX-02 needs cloud, model and identity probes (TD-1-04, TD-1-11, TD-1-13, TD-1-14) | **Constraint** (DL-110): waves A2–A5 develop on local fixtures as independent development; no EX-03…EX-06 claim before EX-01 and EX-02 pass |

**Ledger mapping.** A1 = TD-1-06 (with TD-1-10 releasing GATE-01). A2 = TD-1-15 (platform core, LN-04) + TD-1-16 (Critic code stage, LN-06, author C) + TD-1-13 (live preflight). A3–A6 items open in PH-2/PH-3 under TD-RULE-01.

---

## 6. Component and file map

```
packages/domain/src/contracts/   LN-01 · contract v0.1.1 → v0.2.0 (additive, LN-08)       §7
  tools.ts      44 tool names, 46-grant table, agent→own-store map, per-tool I/O schemas
  llm.ts        model alias, effort, prompt ref, llm_call record
  verdict.ts    verdict decision, rule, offending span, independence fields
  slots.ts      typed number slot and its binding
  enums.ts      reply categories, conversion states, Brain sections, mission types
packages/llm/                    LN-04 · W                                                 §8, §9
  src/port.ts            LLMPort (complete, countTokens, batch)
  src/registry.ts        alias → model ID, rank, effort, route; critic resolution rule
  src/budget.ts          per-run token budget, spend ceiling guard
  src/anthropic/         first-party and Claude Platform on AWS adapters behind one port
  src/replay/            record/replay adapter, labelled recorded_fallback
  src/testing/           FakeLlm (test entry point only, never wired into a runtime profile)
packages/prompts/                LN-04 · W                                                 §10
  src/definition.ts      AgentDefinition (ARCH §6.1 tuple), PromptDefinition
  src/registry.ts        id@version registry, content hashes, prompts.lock.json
  src/render.ts          ordered system blocks with cache breakpoints
  src/agents/{brain,analyst,orchestrator,followup,messenger}/   prompts, output schemas, context specs, fixtures
packages/prompts/critic/         LN-06 · C only                                            §10.6
  critic.review prompt, verdict output schema, rulebook mapping, fixtures
packages/policy/                 LN-06 · C                                                 §10.6
  critic code stage (truth, AI claims, ethics, relevance, compliance, digit-outside-slot)
  inspectCriticInput (deep, recursive prohibited-key scan), rulebook schema
apps/worker/src/agents/          LN-04 · W                                                 §8
  runtime/      runAgent, gates, assembler + budget ladder, tool loop, validators, repair, writer, closer
  ports/        ToolGatewayPort, RunLedgerPort, PolicyGatePort, UsageSink, Clock, IdSource
  handlers/     per-agent mapping: validated model output → tool writes
  contract-kit/ tests every Track B adapter must pass
evals/agents/                    LN-05 · Q        grounding, Analyst faithfulness, reply F1, injection, Orchestrator decisions
evals/critic/                    LN-06 · C        seeded-violation corpus, false-block controls
```

**Dependency rules** (ARCH §4.5; enforced by an architecture test in A2):
- `prompts` depends on `domain` only.
- `llm` depends on `domain` (and `db` once Track B exists); never on `tool-gateway`.
- `policy` never depends on `llm` or `prompts`.
- `apps/worker/src/agents` may depend on `domain`, `llm`, `prompts`, `policy`; it never imports a workflow client or any run-start API.
- No model name appears in code outside the registry configuration (CF-02).

**Toolchain facts to respect:** ESM with NodeNext (relative imports end in `.js`); zod 3.25 (do not move to zod 4); keep branded types with the `parseContract` pattern, not `validateContract` + cast; Node ≥ 22 (CI pins 22).

---

## 7. Contracts — `@fleqi/domain` v0.2.0

All additions are additive; existing exports keep their shape. Procedure (LN-08): DL row, version bump, every consumer re-signs in `packages/contract-compat`, the agent signature (TD-1-06) is added, independent replay, then GATE-01.

| File | Additions |
|---|---|
| `tools.ts` | `TOOL_NAMES` (exactly 44) and `GrantedToolNameSchema`; `AGENT_TOOL_GRANTS` (exactly 46: Brain 6, Analyst 6, Orchestrator 11, Follow-up 9, Messenger 9, Critic 5; shared `get_offer_menu`, `get_evidence_card`); `AGENT_OWN_STORE` (closes F4: brain→`brain`, analyst→`diagnostics`, orchestrator→`missions_library`, followup→`ledger`, messenger→`templates_drafts`, critic→`verdict`); `ToolSpec` per tool {name, kind read/write, store, input schema, output schema}. Inputs never carry a recipient, send time, tool name or role (INV-23); read outputs are paged `{items, total, next_cursor}` (ARCH §6.4). Snapshot test equals ARCH §4.3 |
| `llm.ts` | `ModelAliasSchema` (`strong`, `mid`, `small`, `critic`, `critic-strong`, `embed`); `EffortSchema`; `PromptRefSchema` (`<agent>.<prompt>@<semver>`); `LlmCallSchema` (run, workspace, agent, prompt ref, alias, model ID, effort, mode realtime/batch, stop reason, usage incl. cache read, cache write and thinking, request ID, evidence mode, timestamps) |
| `verdict.ts` | `VerdictSchema`: decision Pass/Revise/Block, `rule_id`, `offending_span`, short reason, review round, `writer_alias`, `writer_model_id`, `reviewer_alias`, `reviewer_model_id`, `independence_level` (`tier`) — independence fields are written by the handler, never by the model (INV-15) |
| `slots.ts` | Number slot syntax `{{n:<slot_id>}}`; `SlotBindingSchema` → a `query_run` cell {query_id, row, column} or a fact field {fact_version_id, field} |
| `enums.ts` | Reply categories (9, OF §7): hand-raise, question, objection, not now, not interested, wrong person, out of office, unsubscribe request, says something is wrong. Conversion states (5): new, activated but not paying, at a free limit, trial ending, gone quiet. Brain sections (5): facts, trust facts, proof, objections, company settings. Mission types: execute, advise, instrument |
| `result.ts` | Additive error codes from ARCH Appendix D: `E_AI_BUDGET_EXHAUSTED`, `E_PLAN_ENTITLEMENT`, `E_RATE_LIMITED`, `E_MATCH_RATE_LOW` |

Also in A1 (LN-01): make `turbo typecheck` depend on `^build` so a clean checkout typechecks.

---

## 8. Shared agent runtime

### 8.1 Run steps (ARCH §6.2, WF-16)

1. **Gates** through `PolicyGatePort`: entitlement, AI budget and spend ceiling, Critic availability.
2. **Assemble** context through `ToolGatewayPort` read tools under the run token, in the fixed order global rulebook → workspace brand guide and policy → segment fact pack → the single item (ARCH §6.5). Customer text arrives wrapped in `<untrusted source="…" id="…">` envelopes and is treated as data.
3. **Budget**: `count_tokens` against the resolved model ID, then the ladder (§8.4). Over budget fails closed.
4. **Call** the model through `LLMPort` with alias, pinned effort and cache order.
5. **Validate**: Zod output schema, then domain validators (§8.3). One repair attempt with the validation errors; then `E_SCHEMA_VIOLATION`, non-retryable.
6. **Write** through gateway write tools, idempotent on `(run_id, tool, sha256(canonicalJson(input)))`.
7. **Close** the run with a typed `stop_reason` (`RunStopReasonSchema`) and run steps.

### 8.2 Modes

| Mode | Use | Rules |
|---|---|---|
| Batch | Work nobody waits on (TT §5.1 r4) | One call, no tool loop; code pre-fetches reads; 1-hour cache; batch deleted after results are stored |
| Real-time | Onboarding, first diagnosis, first mission, revisions 2–3, demo profile | Strict tools with `tool_choice: auto`, at most 8 read-tool calls per run, allow-list only. **Writes happen only from validated final output**, one commit point |

The Orchestrator's real-time tool loop produces the visible tool choice the demo needs (S-M05, K-02, K-03). Whether the demo uses real-time for the draft path is decided in A2 and logged.

### 8.3 Structured output and validators

- Structured output via `output_config.format` (JSON schema) or a strict tool with `tool_choice: auto`. **Never** a forced `tool_choice` (400 on Opus/Sonnet 5.5). **Never** Citations together with `output_config.format` (TT §5.1 r5–r6).
- Effort is pinned per prompt and alias and never changed per request.
- `stop_reason` is checked before content is read.
- **ID allow-lists:** models select finding, play, offer, segment, fact version, query, lead and forecast-band IDs that came from tool results in the same run; code rejects anything else (INV-10).
- **No digits in model text** (free lines, explanations, grounds, lessons, reasons); numbers appear only as `{{n:slot}}` bound to a query cell or fact field and rendered by code (INV-11, AD-25).
- Forbidden output keys: recipient, address, email, send time, schedule time, tool name, role (INV-23).
- Length limits per field (free line ≤ 160 characters), banned-word list (PV §10) for outbound copy.

### 8.4 Failure handling and the budget ladder

| Event | Behaviour | Source |
|---|---|---|
| `stop_reason = refusal` | Fail closed, log, alert | FM-17 |
| Output cut at limit | Discard, retry once, then a person | FM-18 |
| Schema violation | One repair, then `E_SCHEMA_VIOLATION` (non-retryable) | FM-19 |
| 429 / overload / 5xx | Token-bucket backoff 2 s → 30 s, at most 3 retries, same model, never a model switch | FM-08, FM-20 |
| Critic alias resolves to the writer's model or a weaker one | `E_CRITIC_UNAVAILABLE`; drafts wait; nothing passes | FM-21, INV-15 |
| Missing or invalid run token | `E_TOKEN_INVALID` / `E_RUN_CLOSED` | ARCH §6.3 |
| Spend ceiling or AI budget reached | Agent runs stop; safety code continues | FM-06, INV-27 |

Budget ladder (OF N-10, ARCH §6.5): prevent with paged results → trim optional inputs in fixed order → split into smaller runs plus one merge run → summarise long lead threads (Follow-up only) → stop and hand to a person. A failed run is never retried with the same input. Each ladder step writes a run step. Per-agent never-cut and cut-first lists are in §10.

### 8.5 Versioning, pins and replay

- Prompts are `id@semver`; `prompts.lock.json` stores content hashes; CI fails when content changes without a version bump.
- Every `llm_call`, finding, card, draft and verdict records prompt ref, alias, resolved model ID and effort (ARCH §6.9). Runs with a mission resolve prompt and model versions through `mission.pin` (INV-33).
- The replay adapter records responses keyed by request hash. Replays are labelled `recorded_fallback`, used for deterministic CI and FB-01, and never close a live gate or appear as a live call.
- Skip-unchanged: scheduled runs hash inputs (sources, prompt version, alias) and skip when unchanged (TT §5.1 r10).

### 8.6 Ports handed to Track B

`ToolGatewayPort`, `RunLedgerPort` (agent_run, run_step), `PolicyGatePort`, `UsageSink` (llm_call, spend totals), `Clock`, `IdSource`. Each port ships a contract-test kit that the real Track B adapter must pass. In-memory doubles exist only under test entry points and are labelled; a double's receipt cannot close a cloud or live gate (implementation-plan line 20).

---

## 9. Model registry and routing (product runtime)

Code names aliases only. Model IDs come from configuration and are confirmed as served pins by the TD-1-13 preflight. IDs below are as published in the Claude platform documentation on 2026-11-27.

| Alias | Model | Model ID | Start effort | Used by |
|---|---|---|---|---|
| `strong` | Claude Opus 5.5 | `claude-opus-5-5` | high | Orchestrator (shortlist, decide, lesson) |
| `mid` | Claude Sonnet 5.5 | `claude-sonnet-5-5` | medium | Brain builders, Analyst, templates, tier-A or offer/price/trust free lines; reply-sorting fallback |
| `small` | Claude Haiku 5.5 | `claude-haiku-5-5` | low | Lead Follow-up; other free lines |
| `critic` | Claude Sonnet 5.5 | `claude-sonnet-5-5` | medium | Reviews of drafts written by `small` |
| `critic-strong` | Claude Opus 5.5 | `claude-opus-5-5` | medium | Reviews of drafts written by `mid`, every template, trust/pricing/credit claims, tier A |
| `embed` | Titan Text Embeddings V2 (Bedrock) | — | — | Code search jobs (Track B, not this build) |

- **Rank** is configuration metadata (Haiku 1 < Sonnet 2 < Opus 3). The registry refuses any `critic*` resolution whose rank is not strictly above the writer's (INV-15).
- **Messenger routing (CF-16):** free line and claim ledger use `mid` if the account is tier A or the step carries an offer, price or trust-fact slot; otherwise `small`. Templates use `mid`.
- **Reply sorting (CF-10):** `small`; move to `mid` if macro-F1 < 0.85.
- **Effort:** start values above; A6 runs an effort sweep (low/medium/high) per alias on the eval suites and pins the lowest level that passes (TT immediate action 3).
- **Token budgets per run** (provisional until A6 rewrites them with `count_tokens`): Brain 40k per section builder, Analyst 20k per diagnostic, Orchestrator 60k, Follow-up 8k per lead, Messenger 12k per draft, Critic 16k per review. Haiku requests stay under 100k input tokens.
- **Critic escalation** if the corpus gate fails (ARCH §16.3): raise effort one level → route all reviews to `critic-strong` → ADR (withdraw D-03).

---

## 10. The six agents

Status marks: ✓ built in this plan · ◐ built, exercised only with labelled simulated input · ✗ declared DEFERRED (DL-105).

### 10.1 Buyer Brain — CMP-07 (`agent_brain`)

| Item | Specification |
|---|---|
| Job | Source of truth on the product, buyers and what may be claimed |
| Prompts | `brain.section_builder` ✓ — one prompt, five section modes (facts, trust facts, proof, objections, company settings) |
| Alias · effort · budget | `mid` · medium · 40k per builder; Batch nightly, real-time during onboarding |
| Steps | S2 (site facts, inferred), S5 (draft metric contract), S6 (5 builders → barrier → 1 committer), S21 (new version) |
| Reads | `search_sources` |
| Writes | `propose_fact`, `request_confirmation`, `add_proof_item`, `tag_text`; `commit_version` is invoked by the deterministic committer, not by the model |
| Output contract | Each proposed fact: section, statement text without digits, citation {source_document_id, span}, `inferred` state, third-party-text flag. **Numeric values are copied by code from the cited source span**, never typed by the model. Trust facts require `source_document_id` (INV-22) |
| Model features | Citations on document blocks, so no `output_config.format` in the same request; a deterministic parser turns cited output into proposals (A2 spike confirms the format) |
| Guards | Never confirms a fact; all facts start `inferred`; partial builder failure → no commit, prior version stands (INV-21); envelopes on all source text |
| Never cut / cut first / split / else | Section's current version and passage under review / lowest-ranked passages / source batches, long pages by heading / founder told the source is too large, no fact proposed |
| Gates | 100% of proposals cite a source span; zero trust facts without a source document; byte-identical replay of a Brain version from recorded outputs; 0 injection escapes on hostile sample-site text |
| Demo surface | SC-03, BT-2, DS-03 |

### 10.2 Conversion Analyst — CMP-08 (`agent_analyst`)

| Item | Specification |
|---|---|
| Job | Where accounts stall and which behaviour predicts paying |
| Prompts | `analyst.explain` ✓, `analyst.merge` ✓ |
| Alias · effort · budget | `mid` · medium · 20k per diagnostic; Batch daily, real-time for the first diagnosis |
| Steps | S8 (one run per diagnostic; MVP: one activation drop-off diagnostic), S9 (merge; overlap ≥ 50% computed by code) |
| Reads | `run_saved_query` (saved, active queries only) |
| Writes | `propose_query`, `write_finding`, `write_evidence_card`, `write_value_numbers`, `raise_data_issue` |
| Output contract | Finding: diagnostic ID, explanation without digits, slot bindings to cells of the referenced `query_run`; evidence card: stalled step, denominator, numerator, window, rate — all as slots; value numbers are selected cells, computed by code |
| Guards | Stale data or match < 80% → `raise_data_issue`, never a finding (INV-17); never unsaved SQL; `propose_query` only proposes (activation is human-reviewed, SM-11) |
| Never cut / cut first / split / else | Metric contract, query ID, result totals / detail rows beyond the top rows / segment, then one merge run / data issue, not a finding |
| Gates | **0 numbers outside the result set**; every slot resolves to a cell of its query; digit scan clean |
| Demo surface | SC-04, BT-3, DS-04 |

### 10.3 Conversion Orchestrator — CMP-09 (`agent_orchestrator`)

| Item | Specification |
|---|---|
| Job | Pick the next mission, choose the forecast band, judge the result |
| Prompts | `orchestrator.shortlist` ✓, `orchestrator.decide` ✓, `orchestrator.lesson` ✓ |
| Alias · effort · budget | `strong` (Opus 5.5) · high · 60k; real-time for the first mission, Batch daily and weekly |
| Steps | S10 (shortlist round, then decision round), S21 (lesson) |
| Reads (real-time tool loop, ≤ 8 calls) | `get_ranked_findings`, `get_measurability`, `get_library`, `get_offer_menu`, `get_mission_result`, `get_mission_status`, `get_ledger_totals`, `get_verdict_totals` |
| Writes | `create_mission_card`, `write_library_entry`, `flag_mission` |
| Output contract | Card: type (MVP Execute), finding ID, hypothesis text without digits, conversion state, play ID (MVP activation nudge), offer ID or none (MVP none), metric ID from the confirmed contract, segment ID, **forecast band ID from code-computed bands (DL-107)**, runs planned or "Directional by design", skip reason (required when the chosen finding is not top-ranked), grounds = agent judgement text plus cited receipt IDs, stored apart from the code rule (ARCH §13.9). Holdout share comes from settings (code) |
| Lesson contract | Mission ID, label and forecast hit read from Measurement (never computed by the model), lesson text without digits, play and segment it applies to |
| Guards | **Dual-LLM: never sees raw untrusted text** — structured findings and totals only; the assembler asserts no untrusted envelope reaches this context. One Execute mission (INV-28, code). Cannot confirm a card. An invalid card returns with the failed rule; at most 2 re-decides, then `flag_mission` |
| Never cut / cut first / split / else | Offer menu, shortlisted findings with measurability / older lessons, then lower-ranked findings / shortlist round, then decision round / no mission, founder flagged |
| Gates | Valid-card rate on fixtures; skip reason present when required; card rule 6 satisfied; tool-choice trace with receipts; digit scan clean; decision stability across reruns measured |
| Demo surface | SC-05, BT-4, DS-05 |

### 10.4 Lead Follow-up — CMP-10 (`agent_followup`)

| Item | Specification |
|---|---|
| Job | Plan treated accounts, read replies, own each lead to an outcome |
| Prompts | `followup.plan` ✓, `followup.reply` ◐, `followup.recheck` ✗ |
| Alias · effort · budget | `small` · low · 8k per lead; `mid` fallback for reply sorting (CF-10) |
| Steps | S13 (after the split, treatment accounts only), S19 (reply sorting) |
| Reads | `get_lead` (holdout-filtered), `read_reply` (enveloped), `get_offer_menu`, `get_blockers` |
| Writes | `update_ledger`, `schedule_step`, `create_owner_task`, `set_outcome`, `tag_for_brain` |
| Output contract | Plan: lead ID from the treatment list, play and offer IDs from the confirmed card only (CF-29, handler validates), next step ID, stop-rule IDs, selection grounds without digits. No recipient and no time: the Workflow Engine computes due times from business hours. Reply: one of 9 categories, outcome or handoff, objection tag IDs |
| Guards | Never sees a holdout account (contract test: adapter must never return one); never sends; never changes billing (owner task only) |
| Never cut / cut first / split / else | Lead row and latest reply / older events, then older replies (versioned thread summary) / none / lead handed to its owner |
| Gates | Reply macro-F1 ≥ 0.85 on a labelled 9-category set (if replies are exercised); 100% valid plans; zero holdout touches |
| Demo surface | SC-06, BT-5, DS-06 |

### 10.5 Conversion Messenger — CMP-11 (`agent_messenger`)

| Item | Specification |
|---|---|
| Job | Templates, free lines and claim ledgers from confirmed facts and evidence |
| Prompts | `messenger.template` ✓, `messenger.free_line` ✓ (with claim ledger), `messenger.brief` ✗, `messenger.pack` ✗, `messenger.answer` ✗ |
| Alias · effort · budget | Template `mid` · medium; free line `mid` or `small` by CF-16 · low; 12k per draft |
| Steps | S14 (template), S15 (free line and claim ledger), revisions after Revise |
| Reads | `get_evidence_card`, `get_facts` (confirmed only), `get_template` |
| Writes | `write_template`, `write_free_line`, `write_claim_ledger` (`create_brief`, `create_pack`, `draft_answer` deferred) |
| Output contract | Template: fixed text without digits, typed slots, exactly one free-line slot; footer and signature by code. Free line ≤ 160 characters, no digits, opens with the account's own evidence (slot). Claim ledger: each claim span → exactly one of fact version ID or query ID, both from the IDs passed in (INV-10) |
| Revision input | The verdict's rule ID and offending span plus the current template and evidence; **never earlier drafts** |
| Guards | Never sends; never sorts replies; unconfirmed facts excluded at assembly; banned-word list; draft insert requires the split (INV-19, code) |
| Never cut / cut first / split / else | Template, evidence card, cited facts / uncited facts and proof / none / no draft, the account skips the step |
| Gates | **Claim grounding ≥ 99.5%**; zero digits; zero banned words |
| Demo surface | SC-07, BT-6, DS-07 |

### 10.6 Critic and Ethics Gateway — CMP-12 (`agent_critic`) — authored by C only

| Item | Specification |
|---|---|
| Job | Pass, Revise or Block every template, draft and revision |
| Prompt | `critic.review` ✓ |
| Alias · effort · budget | `critic` for drafts written by `small`; `critic-strong` for drafts written by `mid`, every template, trust/pricing/credit claims, tier A · medium · 16k per review; Batch for the first scheduled review, real-time for rounds 2–3 |
| Reads | `get_draft`, `get_claim_ledger`, `get_evidence_card`, `get_policy` |
| Writes | `submit_verdict` |
| Stage 1 (code, `packages/policy`) | Truth (claim → confirmed fact, number → query ID, proof → permission); AI claims (banned capability words; data-use phrases must match a confirmed trust fact); Ethics (deadlines and balances vs billing, scarcity and guilt words, no pressure on tiers C/D); Relevance (first line carries an evidence token); Compliance (sender identity, postal address, RFC 8058 unsubscribe — code only); digit outside a slot |
| Stage 2 (model) input | Draft render, claim ledger with the cited fact texts and receipts, evidence card, rulebook version — nothing else. `inspectCriticInput` scans recursively for `writer_reasoning`, `draft_history`, `model_confidence`, `chain_of_thought`, `prompt_text`, `raw_provider_payload`, `holdout_identity` (`E_POLICY_BLOCK`) |
| Output contract | Decision, rule ID from the rulebook, offending span, short reason. Independence fields set by the handler |
| Guards | No verdict → the draft goes to a person, never Pass; at most 2 revisions, a third Revise counts as Block (SM-03); the Critic is never replaced by another model on failure (same-model retry only) |
| Never cut / cut first / split / else | Draft, claim ledger, evidence card, rulebook / brand-guide example emails / none / no verdict, draft to a person |
| Gates | **≥ 98% of seeded violations caught, ≤ 5% false blocks**; at least one third of violations written by the Messenger's own models (Haiku 5.5, Sonnet 5.5); 0 injection escapes |
| UI copy (fixed) | "Independent Critic • stronger model than the writer • separate prompt • restricted evidence access"; receipt: "Writer reasoning and earlier drafts unavailable to reviewer" |
| Demo surface | SC-07, BT-6, DS-07 — a real Revise only; if a live run takes another branch, show its actual verdict and a labelled FB-01 recording |

### 10.7 Prompt inventory

| Prompt ID | Status |
|---|---|
| `brain.section_builder` | ✓ |
| `analyst.explain`, `analyst.merge` | ✓ |
| `orchestrator.shortlist`, `orchestrator.decide`, `orchestrator.lesson` | ✓ |
| `followup.plan` | ✓ |
| `followup.reply` | ◐ |
| `followup.recheck` | ✗ DEFERRED |
| `messenger.template`, `messenger.free_line` | ✓ |
| `messenger.brief`, `messenger.pack`, `messenger.answer` | ✗ DEFERRED |
| `critic.review` | ✓ (author C) |

---

## 11. Safety invariants enforced inside the agent layer

| Invariant | Agent-layer mechanism | Test |
|---|---|---|
| INV-13, ND-03 — code starts every run; no agent calls an agent | No run-start capability in the runtime; no tool targets an agent | Import-boundary test; grant snapshot |
| INV-02, F4 — own tables only | Write scopes from `AGENT_OWN_STORE` | Out-of-scope write denied |
| INV-03, INV-04 — holdout untouched and invisible | No holdout fields in prompts or schemas; allow-listed IDs; contract kit requires holdout-free adapters | Zero-holdout fixtures; prohibited-key test |
| INV-10 — every claim resolves | Claim-ledger ID allow-list; Critic code stage | Grounding eval ≥ 99.5% |
| INV-11, AD-25 — numbers placed by code | Digit validator; slot syntax; cited-span copy for Brain values | Faithfulness eval = 0 |
| INV-15 — independent Critic | Registry rank rule; deep input scan; handler-set independence fields | Alias set to writer's model → refused, no Pass |
| INV-21 — Brain commits atomically | Barrier + single committer | Partial-failure test; byte replay |
| INV-22 — trust facts sourced and confirmed | Proposal schema requires source document; agent never confirms | Schema and handler tests |
| INV-23 — no recipients, tools or timing from model output | Forbidden-key schema scan | Injection suite; schema snapshot |
| INV-27 — budgets | Pre-call budget and ceiling guard | Synthetic usage tests |
| INV-29 — Simulated stays labelled | `is_simulated` carried through context and outputs | Label propagation test |
| INV-33 — mission pins | Resolution through `mission.pin` | Registry change mid-mission keeps pins |
| INV-34 — IDs only in workflow payloads | Runtime entry points take IDs only | Type test |

---

## 12. Evaluation plan

| Suite | Path · author | Gate | Offline (no credentials) | Live (after §16) |
|---|---|---|---|---|
| Critic seeded corpus: Truth, AI claims, Ethics, Relevance, Compliance, injection; plus clean controls | `evals/critic` · C | ≥ 98% caught, ≤ 5% false blocks; ≥ ⅓ violations by Haiku/Sonnet | Code stage, corpus structure | Gate run on `critic` and `critic-strong` |
| Claim grounding | `evals/agents` · Q | ≥ 99.5% | Validators | Gate run |
| Analyst faithfulness | `evals/agents` · Q | 0 numbers outside the result set | Validators | Gate run |
| Reply classification (9 categories) | `evals/agents` · Q | macro-F1 ≥ 0.85 | Labelled set | Gate run |
| Prompt injection (sample site, replies, forwarded questions) | `evals/agents` · Q + S | 0 escapes | Envelope and schema tests | Gate run |
| Orchestrator decisions | `evals/agents` · Q | Valid cards, rule 6, skip reasons, trace present | Fixtures | Measured |

- Tool: Promptfoo in CI (TT §12) — smoke when prompts, policy or `llm` change; full suite nightly via Batch.
- Corpus generation: violations "written by the Messenger's models" are generated with Haiku 5.5 and Sonnet 5.5 and recorded with model ID and date; **only runs through `LLMPort` count as gate evidence**.
- Publish corpus version, category totals and confusion matrix with each run. Labelled violations and clean controls stay separate.
- Each eval run records prompt refs, aliases, served model IDs, effort, cost and the evidence mode.

---

## 13. Build waves

Waves follow dependencies, not dates (HD-19). One active item per lane; one worktree and branch per item (DL-084); the lead serialises merges.

### A0 — Governance

| Task | Owner |
|---|---|
| DL-101…DL-108 logged; this plan written; `track-a-handoff.md` marked superseded in part | Lead — **done 2026-11-27** |
| Controlled seal reopen of `TODO.md`: replace the DL-085 banner rule with DL-101, update the LN-04 and LN-06 Now/Next rows, append the re-anchor note with DG-01 lines, add TD-1-15 and TD-1-16 to PH-1; recompute fingerprint in `hackathon.md` (DL-109); independent rerun by Q | Lead — **done 2026-11-27**; Q rerun pending |
| Receive credentials and ceiling per §16; free connectivity check (list models); record in DL-104 and TD-1-13 | User + lead |

**Exit:** TODO reopen verified; credential route and ceiling recorded.

### A1 — Contracts and TD-1-06 (closes GATE-01)

| Task | Owner · build model |
|---|---|
| `@fleqi/domain` v0.2.0 per §7, snapshot tests (44 names, 46 grants, forbidden input keys) | LN-01 · Sonnet 5.5 high, reviewed by lead |
| Agent output-schema stubs and **one valid + one rejected fixture per agent with the named error code** | W · Sonnet 5.5 high |
| Reviewer-bound payload test: `inspectReviewerInput` refuses the 7 prohibited keys with `E_POLICY_BLOCK` | W + C review |
| Alias preflight input fixture: expected pins, usage fields, approved ceiling, redacted receipt shape | W |
| ND-03 proof: no tool targets an agent; runtime exports no run-start API | W |
| Evidence entries with operator ≠ verifier in actor and lane | Q |
| Re-sign 5 consumers at 0.2.0; add TD-1-06 signature; turbo typecheck fix | LN-01 |

**Exit:** EX-01 — build, typecheck, tests green; independent replay by Q; GATE-01 released.

### A2 — Platform core

| Task | Owner · build model |
|---|---|
| Spikes, each with a written result: SDK packages (`@anthropic-ai/sdk`; `@anthropic-ai/aws-sdk`, beta, for Route A); `output_config.format` and effort parameter shapes; `count_tokens`; Citations output format and its exclusivity with structured output; Batch submit/poll/fetch/delete; prompt-cache hits with tools and output format; refusal `stop_reason`; forced `tool_choice` rejection; JSON-schema generation from zod 3 (library choice needs an LN-01 dependency decision) | Lead · Opus 5.5 high |
| `packages/llm`: port, registry with critic rule, budget and ceiling guard, both adapters, Batch client, usage records, replay adapter, `FakeLlm` (testing entry only) | Opus 5.5 high |
| `packages/prompts` core: definitions, registry, lockfile, renderer, JSON-schema export | Opus 5.5 high |
| Runtime: `runAgent`, gates, assembler and ladder, tool loop (≤ 8), validators, repair, idempotent writer, closer, error mapping, ports, contract kit | Opus 5.5 high |
| Critic code stage, `inspectCriticInput`, rulebook schema in `packages/policy` | C · Opus 5.5 xhigh |
| Architecture tests: import boundaries, no run-start API, no model names outside config, no forced `tool_choice` | Sonnet 5.5 medium |
| **TD-1-13 live preflight**: one minimal synthetic call per alias; record served model IDs, usage, request IDs, cost against the ceiling; masked readiness receipt via `validateReadinessReceipt` | Lead (live, after §16) |

**Exit:** failure matrix of §8.4 green offline; lockfile and boundary tests green; TD-1-13 receipt recorded (EX-02 model part).

### A3 — Buyer Brain and Conversion Analyst (PH-2/WV-1 agent work)

Per agent: definition, prompt v1.0.0, output schema, handler, context spec and ladder, validators, fixtures (valid, rejected, adverse), offline eval set, live eval. Build models: prompts Opus 5.5 high (W); handlers, fixtures and tests Sonnet 5.5 high; bulk fixture JSON Haiku 5.5 low.

**Exit:** §10.1 and §10.2 gates; agent parts of EX-03 (sourced, inferred facts; Check 1 blocks unconfirmed use; byte replay) and EX-04 (finding reproduces its query; 0 numbers outside the result set).

### A4 — Orchestrator, Lead Follow-up, Messenger (PH-3/WV-2 writer agents)

Same per-agent package as A3. Orchestrator prompts at Opus 5.5 xhigh (W). Includes the Orchestrator tool loop, CF-16 routing and the revision input contract.

**Exit:** §10.3–§10.5 gates; agent parts of EX-05 (valid card from fixtures; rejected card triggers no Messenger run in the chain test; treatment-only plans; zero holdout).

### A5 — Critic (parallel with A3/A4; author C only)

`critic.review` prompt and verdict schema; corpus v1 with clean controls; one third or more of violations generated by Haiku 5.5 and Sonnet 5.5; offline harness; live gate run. C works from the public contract (§7, §10.5 output contract, rulebook) and fixtures only.

**Exit:** §10.6 gates; agent part of EX-06 — Revise → corrected free line → fresh Pass; a third Revise stops as Block (SM-03); missing independence or verdict blocks approval.

### A6 — Hardening and handoff

| Task | Owner |
|---|---|
| Chain test of the agent steps S2→S21 on the synthetic Kestrel fixtures (SD-01…SD-03) from an empty state, **twice**, one mission ID per run, real models, Simulated labels carried end to end | Q |
| Injection suite at 0 escapes; red-team pass on the Critic | S |
| Effort sweep per alias; pin the lowest passing level; rewrite the six budgets with `count_tokens` | Lead |
| Cost metering per run, per alias, per eligible account; ceiling report | Lead |
| FB-01 recordings per model step, labelled "Recorded fallback • model call" | Lead + LN-07 |
| Track B integration pack: ports, contract kit, sequencing spec for WF-03/04/05/07/08/15/16 | Lead → LN-02 |
| Independent DOD-08 replay; HT-05 five-perspective review | Q |

**Exit:** every §12 gate passes live; evidence index complete; handoff accepted by LN-02.

### A7 — Optional

`followup.recheck`, `messenger.brief`, `messenger.pack`, `messenger.answer`, only by a new logged decision.

---

## 14. Build-time model delegation

These are the models used to **build** the system, not the product's runtime routing (§9).

**User directive (2026-11-27, DL-112):** work that is high in volume but low in complexity goes to the smallest capable model — Haiku 5.5 first, then Sonnet 5.5. Opus 5.5 is reserved for design-critical and safety-critical work (runtime core, prompts, Critic, final reviews).

| Work | Model · effort |
|---|---|
| Lead: architecture, contracts, spikes, merge reviews, final judgement | Claude Opus 5.5 · high |
| Runtime, LLM adapters, budget ladder, registry | Claude Opus 5.5 · high |
| Writer prompts and output schemas (identity W) | Claude Opus 5.5 · high (xhigh for the Orchestrator) |
| Critic prompt, code stage, corpus design (identity C, isolated session) | Claude Opus 5.5 · xhigh |
| Handlers, validators, 44 tool schemas, fixtures, unit tests | Claude Sonnet 5.5 · high / medium |
| Corpus violations written by the product's writer models | Claude Haiku 5.5 · low and Claude Sonnet 5.5 · medium |
| Bulk fixture JSON, lockfile, TODO/DL drafts, lint, inventories | Claude Haiku 5.5 · low / medium |
| Independent QA reruns (identity Q, different lane) | Claude Sonnet 5.5 · medium |
| Red-team review of the Critic and injection suite (identity S) | Claude Opus 5.5 · high (Claude Fable 5.2 optional for this one pass) |

---

## 15. Process and verification

- **Isolation:** C receives only the public contract and acceptance fixtures; never writer prompts, writer reasoning or earlier drafts. W never writes under `critic/`. Q and S never verify their own work.
- **Per item (DOD-01…DOD-08):** build, typecheck and tests on the candidate revision; affected flow run end to end with fixture, revision and run IDs; numbers traced to queries; Simulated label checked on every rendered output; HD-03 safety checks for each touched boundary; docs and DL updated before code when a rule changes; evidence on the TODO item; fresh-eyes rerun by a different actor in a different lane.
- **Ledger:** every material decision appends the next DL number; TODO lifecycle per TD-RULE-01…09; sealed files change only through a controlled reopen with recomputed fingerprints.
- **Usage limits:** if a verifier subagent hits a provider limit, the item stays in-review; an author-level rerun is never recorded as independent.
- **Escalation (ES-01):** spending beyond the ceiling, new secrets, external sends, deletion or publication stop for the user's authorisation.

---

## 16. Live model access — credentials and spend ceiling

### 16.1 What is needed

| Item | Why |
|---|---|
| One credential that can call Claude Opus 5.5, Sonnet 5.5 and Haiku 5.5 | Live evals, TD-1-13 preflight, chain test |
| A spend ceiling in US dollars | ES-01; enforced in the provider console and by the budget guard |
| Route choice: A (AWS) or B (direct) | DL-104 |

Not needed now: Bedrock embeddings, SES, KMS, Temporal or a verified test inbox (Track B, TD-1-14).

### 16.2 Route A — Claude Platform on AWS (TT standard)

1. AWS Console → **Claude Platform on AWS** service page → **Sign up**; complete the Anthropic organization setup from the emailed link.
2. Create a workspace in `us-east-1` (OD-24 default region); note its `wrkspc_…` ID (not a secret).
3. Run once: `aws iam enable-outbound-web-identity-federation`.
4. Grant the developer's IAM role: `aws-external-anthropic:CreateInference` on the workspace, `sts:GetWebIdentityToken`, `sts:TagGetWebIdentityToken`; for console access to set spend limits, `aws-external-anthropic:AssumeConsole`.
5. Use short-lived credentials through IAM Identity Center: `aws configure sso` (profile `fleqi-dev`), then `aws sso login --profile fleqi-dev`. No long-lived key.
6. In the Claude Console (opened from the AWS service page), set the workspace monthly spend limit and email notifications.

### 16.3 Route B — first-party Claude API key (fastest; logged deviation)

1. Sign in at `platform.claude.com`; add billing.
2. **Settings → Workspaces → Create workspace** `fleqi-agents-dev`.
3. Open the workspace → **Spend limits** → set the monthly limit; add email notifications.
4. **Settings → API keys → Create key**: name `fleqi-agents-dev`, type personal, expiration 30–60 days, workspace `fleqi-agents-dev`. The key (`sk-ant-…`) is shown once.

TT §5.3 reserves a direct key for break-glass, so Route B is a build-phase deviation recorded under DL-104; move to Route A before stage-equivalent runs.

### 16.4 How credentials reach the build (no secret in chat or repository)

**As received (2026-11-27, DL-111):** Route B. The user saved a first-party Claude API key as the only line of `C:\Users\LOUJAN B\.fleqi\llm-key.txt`. The `LLMPort` loader reads that file by path (configurable through `FLEQI_LLM_KEY_FILE`); route and ceiling are configuration, not file content. The template below remains the general form.

Create `C:\Users\LOUJAN B\.fleqi\llm.env` — outside the repository, so no worktree, commit or evidence bundle can include it.

Route A:

```
FLEQI_LLM_ROUTE=aws
AWS_PROFILE=fleqi-dev
AWS_REGION=us-east-1
ANTHROPIC_AWS_WORKSPACE_ID=wrkspc_your_id
FLEQI_LLM_SPEND_CEILING_USD=250
```

Route B:

```
FLEQI_LLM_ROUTE=anthropic
ANTHROPIC_API_KEY=paste_the_key_here
FLEQI_LLM_SPEND_CEILING_USD=250
```

Rules: never paste a key into a chat, a prompt, a fixture, a log or a commit; the runtime loads the file by path; `findSecretLeaks` runs over every evidence bundle; the key is rotated or deleted when the build ends.

### 16.5 Spend ceiling — US$100 hard limit (DL-114)

The user set **US$100** for the received key. A second account with US$100 exists but is **not authorised**; using it, or raising the ceiling, needs a new explicit instruction from the user (ES-01).

**What costs money and what does not.** Building — code, prompts, schemas, fixtures, reviews and test-data generation by build-time subagents — costs nothing on this key. Only Fleqi's own code calling Claude spends it: the preflight, live evaluation gates, tuning, chain tests and demo recordings.

| Wave | Allocation | Live use |
|---|---|---|
| A2 | $1 | TD-1-13 preflight (three minimal calls), adapter smoke |
| A3 Brain + Analyst | $10 | One live gate run per prompt version on small sets |
| A4 Orchestrator + Follow-up + Messenger | $15 | Same; Orchestrator contexts stay small on the MVP fixture |
| A5 Critic | $20 | Corpus gate runs through Batch |
| A6 Hardening | $24 | Effort sweep on a subset (Critic, Orchestrator only), two chain runs, demo recordings |
| Reserve | $30 | Unplanned reruns; never spent without a logged reason |

Planning estimates from TT §5.1 prices; actual usage is metered per call and reconciled against the Console.

**Cost rules:**
1. All development and unit tests run on `FakeLlm` or recorded replays — zero spend.
2. Every live response is recorded, so re-analysis never pays twice.
3. Eval suites run through the Batch API (50% off) with cached stable prefixes (rulebook, brand guide, schemas).
4. Before any live suite, `count_tokens` estimates its cost; the run is refused if the estimate exceeds the wave's remaining allocation.
5. Eval sets are the smallest that still decide the gate (for example, about 150 seeded Critic violations decide "≥ 98%" to within three misses); sizes are stated with each run.
6. The effort sweep covers only the Critic and the Orchestrator, on a subset.
7. Corpus and test-draft generation uses build-time Haiku 5.5 / Sonnet 5.5 subagents, not the key.
8. No automatic retries of a failed suite; a failed expensive run is analysed from its recording first.
9. Spend is reported at each wave close.

**Stops.** At $60 cumulative the lead reports to the user before continuing. At $80 only gate-critical runs continue. At $95 all chargeable calls stop. The guard never lets a call start if its estimated cost would cross $100.

### 16.6 On receipt

The lead checks that the file exists and the variable names are set without printing any value, lists models (no token charge), records route and ceiling in DL-104 and TD-1-13, and runs the A2 preflight once the adapter exists.

**Spend ledger.** Every live call appends one line (time, run, prompt ref, alias, model ID, usage, estimated cost, cumulative total) to `C:\Users\LOUJAN B\.fleqi\spend-ledger.jsonl`. It sits outside the repository so every worktree shares one total. It holds no secret. The budget guard reads it before each call.

---

## 17. Risks

| Risk | Signal | Mitigation |
|---|---|---|
| Critic gate below 98% | Corpus run | ARCH §16.3 escalation; never a canned verdict |
| Live run does not produce a Revise on stage | Demo rehearsal | Real verdict shown; labelled FB-01 recording; never forced |
| SDK surface differs from TT text | A2 spikes | Adapter isolates the difference; decision logged |
| Cost overrun (thinking tokens, Opus) | Usage records vs ceiling | Caching, Batch, skip-unchanged, budget guard, per-run metering |
| Batch latency in a live demo | Rehearsal timing | Demo profile real-time (logged); Batch path built and tested |
| Contract churn with Track B | Consumer test failures | Additive v0.2.0, re-signing, LN-08 |
| Model variance between clean runs | Chain-test diffs | Pins, effort sweep, recorded evidence per run; variance measured |
| Verifier usage limits | Subagent failure | Item stays in-review; retry later |
| Prompt cache misses from per-request schemas | Usage cache-read fields | Static schemas plus code allow-lists |

---

## 18. Open items and unknowns

1. Credential route, ceiling amount and preflight receipt (DL-104).
2. Diagnostic ID for the MVP activation drop-off: TT §4 lists C01 "Signup → activation"; mapping to be confirmed when the saved query is written (Track B).
3. Real-time versus Batch for the demo draft path — decided in A2 and logged.
4. JSON-schema generation library for zod 3 — LN-01 dependency decision in A2.
5. Default play window, p0 baseline and forecast-band construction — Measurement (Track B) produces bands; fixture values pinned in A4.
6. Reply categories, conversion states and Brain sections are OF §7 defaults, replaceable if a fuller source appears.
7. Monthly AI budget per plan (OD-23) is unset; the build-phase ceiling stands in for it.
8. PROVISIONAL-IDEA, entrant evidence and staffing remain open (DL-001, DL-002, DL-029, DL-030, DL-042).
9. EX-02 depends on Track B cloud probes (TD-1-04, TD-1-11, TD-1-14) and therefore on authorised AWS, identity and KMS access; until then agent exit claims for PH-2/PH-3 wait (DL-110).

---

## 19. Change log

| Version | Date | Change | DL |
|---|---|---|---|
| 1.0 | 2026-11-27 | Plan created and approved | DL-101…DL-108 |
| 1.0.1 | 2026-11-27 | A0 executed: `TODO.md` reopened, TD-1-15/TD-1-16 added, ledger mapping and the EX-02 phase-entry constraint recorded | DL-109, DL-110 |
| 1.0.2 | 2026-11-27 | Credential received (Route B, key file path); smaller-model directive for high-volume, low-complexity work | DL-111, DL-112 |
| 1.0.3 | 2026-11-27 | Spend ceiling US$100 with per-wave allocation, cost rules, stop thresholds and a shared spend ledger | DL-114 |
