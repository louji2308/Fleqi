# Fleqi implementation plan

**PROVISIONAL-IDEA.** Use the intent pointer in scope.md → Re-anchor. No matching standalone Fleqi idea file or prior implementation plan accompanied the brief. This is a build specification. Every profile classification describes a delivery target. Executable checks, access to providers, costs and timings have yet to be demonstrated.

## Re-anchor

| Phase / wave | Exit proof |
|---|---|
| PH-1 / WV-0 • contracts and environment | EX-01 compatible contracts; EX-02 dependency probes |
| PH-2 / WV-1 • first finding | EX-03 deterministic seed and confirmed facts; EX-04 reproducible diagnosis |
| PH-3 / WV-2 • prepare a mission | EX-05 locked card and protected assignment; EX-06 independent revision |
| PH-4 / WV-3 • action and result | EX-07 exact dispatch; EX-08 result and entitlement parity; EX-09 first full run |
| PH-5 / WV-4 • submission evidence | EX-10 clean consecutive runs; EX-11 recovery coverage; EX-12 filing pack |
| PH-6 / WV-5 • conditional FINAL | EX-13 independent stage-equivalent live acceptance |

Critical path: seed → Buyer Brain → confirmed facts → Analyst → Orchestrator → confirmed mission → eligible accounts and locked split → Lead Follow-up treatment selection → Messenger → Critic and revision → exact approval → sandbox delivery → Measurement → Results. GATE-01 contracts, GATE-02 first end-to-end, GATE-03 feature freeze, GATE-04 demo freeze, GATE-05 consecutive rehearsals, GATE-06 fallback drills, GATE-07 live final. REAL targets include scoped agents, all safety/measurement code, one-writer stores and actual sandbox transport. STUB inputs are labelled sample connectors, sample site and later events. DEFERRED facilities carry no implemented claim. SLIP-01 → CUT-01, SLIP-02 → CUT-02, SLIP-03 → CUT-03, in order. Open: entrant provenance, intent, deadline, eligible team, credentials, approved expense limit, inbox availability, venue conditions, ECC mapping and legal review. See scope.md, AGENTS.md and hackathon.md for owners.

## Infrastructure and profile

Use one isolated, nonproduction cloud environment for the live candidate. It exercises the intended managed workflow, IAM, audit and email boundaries with synthetic data while avoiding fleet-wide claims. Local development/CI uses ephemeral role-separated databases and isolated provider doubles for adverse cases. A local test-double receipt cannot close a cloud gate. The lead records a build revision, migrations, dependency pins, region, service health, fixture digest and clock in the harness manifest. Security provisions scoped identities via the entrant's authorised operator. Resolve exact provider access and expense ceiling before provisioning or chargeable runs. Keep credentials and real test-inbox mappings out of manifests, UI captures and model contexts. Scope's S-M02/08/10/11/12 and ARCH §§5, 14–17 bound this environment.

Before accepting a scoped boundary, its owner and independent QA map the applicable ARCH §9.3 fitness functions (INV-01–34) to a passing test or a justified unreachable capability with a denial test. Record the result on the relevant phase item. Retain ARCH Appendix B defaults (OD-01–26), including the cadence and stale-send treatment in CF-27, unless superseded by a logged decision. A default with an unset value confers no authority to deploy or spend.

Every HP row inherits the entire protected subset in HD-03 at its calling boundaries; see the test matrix. The INV numbers in the table identify the most exposed checks. A disabled surface must reject access. A stub supplies data to the same validated interface as a live input. No fixture may impersonate agent reasoning, approval, run-token validation, computation, dispatch or audit. Judge-visible losses below are specific to this profile (K-06/07/08). All deviations are recorded in DL-053–055.

| ID | Boundary and target | Mechanism, limitation or label; judge-visible consequence | Source / exposed checks |
|---|---|---|---|
| HP-01 | REAL Data Pipeline, CMP-01 | Validate manifests, identity joins and per-source match/freshness. Acceptance requires proof of fixture-backed ingestion. | ARCH §§12.4–12.6,17.2; 10/11/12 |
| HP-02 | REAL Tool Gateway, CMP-02 | In-process typed allowlist, scoped signed run token checked on each call, redacted call/result receipt. Unused grants stay inaccessible; no external MCP interoperability claim. | ARCH §§6.3–6.4,16.6; 03/04/10/12/13 |
| HP-03 | REAL Workflow Engine, CMP-03 | Code starts runs and applies plan/presence gates and escalation waits. Compare PC-01–03 via same entry points. | ARCH §§7.1–7.5; 13/18 |
| HP-04 | REAL Policy Engine, CMP-04 | Deterministic checks including Ask-only, signed-in review and pre-dispatch state. | ARCH §§9.2–9.3,10; 03/06/08/09/18/24/31 |
| HP-05 | REAL Send Service, CMP-05 | Store, lease, recheck and reconcile; actual sandbox receipt required. No production deliverability claim. | ARCH §§10.2–10.6,17.2; 03/06/08/09/18/31 |
| HP-06 | REAL Measurement, CMP-06 | Compute split, power, label, interval and forecast from pinned inputs. Evidence demonstrates mechanism only. | ARCH §11; 03/04/05/10/11/12 |
| HP-07 | REAL web deployable | Render read models and redacted receipts on SC-01–10. UI does no independent metric arithmetic. | ARCH §§13.5,13.8–13.10,17.1; 05/10/11 |
| HP-08 | REAL api deployable | Authenticate workspace, check sign-in/step-up and process confirmations; read-only GET. | ARCH §§13,14.4; 05/06/24 |
| HP-09 | REAL worker deployable | Isolated workflow activities, agent calls, scheduled jobs and DuckDB query execution. | ARCH §§5–7; 10/11/13/15 |
| HP-10 | REAL sender deployable and SES | Only authorised sandbox recipients, segregated platform and mission mail, provider ID and redacted receiving evidence. Replays use SD-04/05. | ARCH §§10,14.3; 03/06/08/09/18/31 |
| HP-11 | STUB crawler deployable input | Run isolated crawler entry point against immutable allowlisted synthetic site snapshot; label “Sample site”. No arbitrary-site coverage or crawler scaling credit. | ARCH §§12.7,17.2; 10/12/13 |
| HP-12 | REAL Fleqi warehouse | S3 manifests/Parquet and scoped Postgres tables; fixture flag survives normalization. | ARCH §§8.1–8.2,8.4; 04/10/12 |
| HP-13 | REAL Brain store | Commit confirmed, versioned evidence with source linkage and read views. | ARCH §§8.2,9.3; 10/12 |
| HP-14 | REAL Diagnostics | Store query manifests, value slots and evidence cards; reproduce values on replay. | ARCH §§8.2,8.8; 10/11/12 |
| HP-15 | REAL Missions + Library | Persist mission card, transition and immutable pins by authorised table writer. Multi-mission product Library deferred. | ARCH §§8.2,9; 12/13 |
| HP-16 | REAL Follow-up ledger | Write treatment-only plans and tasks via distinct table writer roles; prove holdout absent. | ARCH §§8.2,8.5; 03/04/05/12 |
| HP-17 | REAL Templates + drafts | Isolate draft, render and claim tables; version edits and bind the rendered payload. | ARCH §§8.2,10.1; 06/10/11/12 |
| HP-18 | REAL Verdict log | Append-only decision from the restricted independent Critic, including model/prompt/scope evidence. | ARCH §§6.7,8.2; 12/15 |
| HP-19 | REAL Results + audit, measurement storage | Role-separated assignment, results, approvals, sends and audit in Postgres; S3 immutable MIME/audit roots. Recompute chain and inspect write denial. | ARCH §§8.2–8.8,9.3; 03/04/06/12/26 |
| HP-20 | REAL authentication | better-auth organisation, RBAC and second factor on approval. Deny wrong workspace, actor, expired sign-in. Enterprise SSO excluded. | TT §§2,11; ARCH §§13.7,14.4; 05/06/24 |
| HP-21 | REAL model registry and six scoped agents CMP-07–12 | Pin available approved aliases and versions per ARCH; run separate stronger critic with restricted evidence. Fail if ordering/access cannot be established. Keep raw reasoning private. Demonstrate one live mission; model breadth outside the mission untested. | TT §§1,5.1; ARCH §§6.5–6.12,17.1; 10/11/13/15 |
| HP-22 | STUB external connector inputs | Pass SD-01–03 fixture-backed CRM, product events and billing through ingestion; label “Simulated data”. No customer authentication, network sync SLA or vendor coverage credit. | TT §8; ARCH §§12.1–12.8,17.2; 03/04/10/11/12 |
| HP-23 | REAL egress proxy | Squid allowlist, default deny for crawler/provider routes as applicable, test denials; prohibit direct bypass via network policy. | TT §§2,14; ARCH §§5,12.7,14; 10/13/15 |
| HP-24 | REAL key management | AWS KMS with workspace/purpose context, IAM separation and rotation configuration; test denied cross-purpose use on disposable data. Do not import customer credentials. | TT §11; ARCH §§5.7,14.2–14.3; 06/12/13/26 |
| HP-25 | REAL Temporal and Graphile Worker | Temporal handles ID-only durable runs/waits; Graphile jobs signal workflows. Kill worker and recover without new approval or duplicate intent. | TT §6; ARCH §§7.1–7.2,7.7–7.10; 06/12/13 |
| HP-26 | REAL observation | Redacted OTel spans, error classes, scoped usage/cost counters, query IDs, actor and version fields linked to run. No availability/SLO claim. | TT §§12,16; ARCH §§6.12,15; 10/11/13/26 |
| HP-27 | STUB replies and delayed billing outcomes | Time-advance only synthetic event windows; label “Simulated outcome window”. Run inbound, suppression, pause and measurement code on real interfaces. No real conversion or inbound traffic claim. | ARCH §§10.5–10.6,11,17.2; 03/09/10/11/31 |
| HP-28 | DEFERRED production extensions | Disable live connector fleet/write-back, public crawling, additional diagnostics/plays, hot-lead workflow, standing approval/Autopilot, enterprise SSO, external MCP and full BI. Label “Deferred” on provenance; no feature/market breadth credit. | scope.md exclusions; ARCH §§6.4,7.1,10.1,17.2; 03/04/06/13/24 |
| HP-29 | DEFERRED fleet and GA operations | Multi-environment release, multi-tenant production load/SLO, enterprise service operations and GA assurance excluded from SUBMIT. Keep role isolation, backups, restore probe and release hash for the demo. No production-readiness claim. | TT §§12,14,20; ARCH §§15,16,17.3; 12/26 |
| HP-30 | REAL delivery substrate | Use scoped SQS/SNS, S3 and RDS Postgres with appropriate service identities in the single demo environment. Validate queue policies, replay and separate SES sandbox tenant; no cross-region claim. | TT §§2,14; ARCH §§5,8,10; 03/06/08/09/12/18/26 |

## Work orders and dependency waves

Each phase starts with HOOK-01 and the TODO.md phase rule. Each wave waits for its dependencies, records the named contract versions and follows LN-01–09 and SCH-01–03. Parallelism below is a possible future build layout. Execute the same handoffs serially when only one lane can work. Manifest edits always go to LN-01. Each lane writes only its AGENTS.md paths. A reviewer returns findings to the owning lane.

**WV-0 dispatch.** Lead publishes a draft packet, takes consumer feedback and alone merges shared contracts. No production consumer begins before GATE-01. Draft/probe tasks below are independent until signed integration.

| Lane | First work order and boundary | Handoff to lead |
|---|---|---|
| LN-01 Lead/integration | In packages/domain and infra define canonical typed event, agent run/tool/grant, seed manifest, error/result, receipt and evidence schemas; environment identity and restricted reset contract. | Versioned packet and compatibility check; obtain producer/consumer sign-offs incl. DB grants. |
| LN-02 Backend | Propose per-table ownership and migration/grant snapshots in packages/db; specify seed CLI inputs/outputs and assignment uniqueness. Probe Temporal resume, Graphile signal and isolated DB. | Catalogue grant diff, valid/invalid seed manifests, worker-resume receipt. |
| LN-03 Frontend | Prepare typed read-model consumers and sample/signed-in state examples in apps/web. | Compile against packet and flag unresolved fields; no copy of shared types. |
| LN-04 AI | Define writer input/output fixtures and alias preflight inside packages/prompts and packages/llm. Probe model access using synthetic input and approved budget. | Versioned fixture and model/usage evidence, no writer reasoning to Critic. |
| LN-06 Security | Specify the binding-hash and restricted-review contracts in packages/policy and reserved Critic subtree. Probe identity/KMS isolation, sandbox identity/inbox readiness with operator permission. | Denial, masked readiness receipt and capability gaps; actual mission delivery waits for WV-3. |
| LN-05 QA | Own harness in tests and evidence index in evidence. Specify reset/run/assert, allowed environment IDs, fixture/revision/run/mode fields and independent fixtures. Reject reset if an unresolved in-flight send exists. | Positive/negative contract checks and cold-start procedure. |
| LN-07 Demo | Map BT and SC to receipt fields in demo; check source labels, fixture aliases and offline index schema. | Trace-map review, sample provenance entry; leave capture slots empty. |

| Phase / entry | Work after the dependency releases; parallel handoffs | Modules / scope / beats delivered | Exit; failure and buffer |
|---|---|---|---|
| PH-1, WV-0. Entry: planning set, known repo, actors assigned or explicitly blocked. | Dispatch above. Freeze schema packet and environment boundary. | 01/02/05/08/09/12 foundations for BT-1/4/6/7 and S-M02/05/07/08/10/12. No finished product beat. | EX-01/02. Escalate missing access; use local fixtures only for independent development. BUF-01. |
| PH-2, WV-1. Entry: PH-1 exits. | Backend generates SD-01–03 seed, commits ingest and saved diagnostic; AI builds Brain/Analyst from frozen tool schema; security enforces source and workspace access; frontend wires SC-01–04; demo validates fictional opening; QA reruns seed and checks clock drift. Use WV-0 seed/tool/read-model contracts. Confirm facts before running diagnostic on the live path. | 01–04/11/12; S-M01–04, S-M10 foundation; BT-0–3. | EX-03/04. Return bad manifest, unconfirmed facts or query mismatch to backend/AI. BUF-02. |
| PH-3, WV-2. Entry: PH-2 exits and confirmed fact/query receipts. | Backend wires WF-05/06 and assignment; AI implements Orchestrator, Lead Follow-up and Messenger; security builds independent Critic eval and reviewer; frontend wires SC-05–07/09; QA tests rejection, plan gate and role isolation; demo traces revision. Shared card/assignment/draft/verdict contracts freeze WV-0. Integrate in critical-path order. | 03/05–08/10/12; S-M05–07, S-M12; BT-4–6. | EX-05/06. Keep failing reviewer or assignment blocked; reuse recorded examples for screen development only. BUF-03. |
| PH-4, WV-3. Entry: PH-3 exits and signed independent review proof. | Security owns sender/policy; backend integrates measurement, queue and later outcomes; frontend wires SC-08–10; QA controls sandbox cases and checks math; AI measures pinned call costs; demo builds evidence close. Use WV-0 approval/receipt/measure/read-model schemas. Reference-math tests can run alongside sender; measurement of the canonical mission follows dispatch and window close. | 05/08–12; S-M08–12 plus prior MUSTs on first run; BT-7–9 and BT-0–9 integration. | EX-07–09. Quarantine uncertain intent, keep real-gate failure visible, repair then repeat. BUF-04. |
| PH-5, WV-4. Entry: first full run. | Lead freezes features; QA owns cold runs and fault index; frontend verifies keyboard and labels; security reviews claims and compliance; demo captures frozen revision, costs, limits and SUB-03 recording; lead coordinates pitch/report owners and entrant confirmations. All parallel consumers use WV-0 evidence schema plus the release revision from GATE-03. | 01–12 as scoped; S-M01–13; BT-0–9 and all screens. SUB-01–04. | EX-10–12. Any safety failure reopens affected gate; missing filing evidence blocks filing. BUF-05. |
| PH-6, WV-5. Conditional entry: finalist invitation and confirmed venue rules; SUBMIT evidence preserved. | Lead probes venue-equivalent environment, security reprovisions approved test inbox and credentials, backend tests recovery, QA independently runs live acceptance, demo rehearses recovery. Use same WV-0 interfaces; change only via LN-08. | 02/05/08–10; S-M14; whole live path including BT-7/9. | EX-13. Hold live-ready claim; repair/repeat at venue-equivalent connectivity. BUF-06. |

**Dependency edges for integration.** Commit seed manifest before extraction; commit Check 1 fact version before diagnostic; feed diagnostic receipt and power result into proposed card. Check 2 pins inputs before code computes eligibility and performs immutable random assignment. Follow-up sees treatment views only. Supply its selected brief to Messenger; Critic receives only current permitted context. A revised render returns for independent review. Approved review enables Check 3; the signed-in confirmation and current hash then allow enqueue. Re-check immediately before provider dispatch. Keep provider and window-close events distinct; both feed mission evidence. Measurement reads assignment and outcomes, then the read model exposes the dashboard. The deck/report may be drafted alongside rehearsal, but every included metric or safety claim waits for the frozen evidence record.

## Objective exits and gates

QA creates these named suites in the assigned wave. They are proposed build checks, not existing commands. In each case store machine-readable pass/fail, expected and actual, revision, fixture hash, clock, environment, run/mission/intent IDs as applicable, mode, redacted receipt, operator and independent verifier. Retain failure evidence separately. File by revision/run/exit under evidence. CI must return nonzero on a mismatched assertion or missing evidence.

| Exit | Passing observation, owner and target |
|---|---|
| EX-01 | QA CI compiles every WV-0 producer/consumer and validates positive and rejected schema fixtures. DB catalogue grants match ARCH §8.2, a second writer is refused, reset rejects an unapproved environment or unresolved dispatch. Lead has all required sign-offs. |
| EX-02 | Lead captures cloud health and IAM-denial probes for HP-20–25/30, verified sandbox status, provider access, storage and Temporal worker recovery. QA reconciles actual model pins and per-run spending limit; no unresolved critical dependency. |
| EX-03 | From empty, QA imports the same seed twice in independent workspaces; same manifest hash/counts and frozen time, no duplicated source rows. Browser opens a source excerpt and Check 1 confirmation. Omit confirmation or make weakest source stale/under-matched and assert blocked action per ARCH §§9.3,12.4. |
| EX-04 | QA repeats activation query from pinned inputs; ID, numerator, denominator and code-rendered finding match. Free first diagnosis succeeds once; replay/reopen cannot obtain mission or extra run. Demo signs off BT-0–3 evidence. |
| EX-05 | Backend + independent QA show rejected card yields zero drafts, confirmed card immutable, repeat assignment unchanged, pre-assignment draft rejected, zero holdout mail/tasks and no restricted membership exposed. Run PC-02/03 with expired presence; collect receipt for human wait. |
| EX-06 | Security + independent QA pass Critic suite below; show current draft, Revise reason, corrected claim, fresh verdict and bounded stop at ARCH SM-03. Missing independence, missing verdict or repeated revision blocks approval. Retain redacted run trace. |
| EX-07 | Security and independent QA run ARCH §10.3 positive and adverse matrix. First authorised intent revoked pre-pickup → zero delivery; separately authorised intact second intent → one sandbox provider receipt and corroborated receiving evidence. Uncertain outcome quarantined on retry. AC-07 cases each show refusal and zero provider attempts. |
| EX-08 | QA reproduces both reference cases and invalid branches below. Rendered and exported fixture-derived values retain SD labels, denominators, intervals and IDs (AC-08). PC-01–03 fixtures verify safety intake while closed, expiry and human gates; Free creates no sends. |
| EX-09 | QA runs BT-0–9 once from empty on same candidate; compare SC-01–10 and correct mission lineage, distinct action receipts and simulated outcomes. Open cost basis and one failure/recovery from the closing frame. |
| EX-10 | Two consecutive full clean runs pass on same revision, separate fresh workspace/run IDs, all SUBMIT behaviour required by scope.md and applicable DOD evidence. UI keyboard/grayscale check and DS timing sheet included. Any failure resets the streak. |
| EX-11 | Demo induces each of FB-01–09 once and independent QA records detection, original run, disclosure, recovery condition and actual visible labels against each. No recorded step counted as a live gate. |
| EX-12 | Lead inspects four distinct English SUB-01–04 artefacts, their claim-to-evidence entries, original-work and entrant confirmations, available format requirements and human review of unresolved compliance questions. Demo records a dated, permissioned buyer observation or attributable public source relevant to the stalled activation decision, its limitations and the remaining demand hypothesis. QA checks the source and permitted claim under VP-04. If direct buyer evidence is unavailable, disclose the gap and leave that part of K-05 unproven. Missing entrant confirmation or mandatory artefact remains a filing blocker. |
| EX-13 | Independent operator completes S-M14 in stage-equivalent environment with verified inbox, live model/gate evidence, stage recovery and repeat clean run; no replay substitutes for live acceptance. |

| Gate | Release decision |
|---|---|
| GATE-01 Contract freeze | EX-01 and signed contract fingerprint; later edits follow LN-08. EX-02 is a separate PH-1 release condition. |
| GATE-02 First end-to-end | EX-07–09 pass together; open index linking mission and evidence. |
| GATE-03 Feature freeze | After GATE-02, lead pins scope/revision and cut state; only repairing an existing exit can reopen a feature. |
| GATE-04 Demo freeze | Pin build, source fixture, aliases, scripts, test recipients, capture index and fallback assets; missing mandatory evidence blocks the freeze. Re-freeze after any evidence-affecting change. |
| GATE-05 Rehearsal | EX-10 after GATE-04. Two consecutive passes expose reset, stale state and repeat-delivery failures that one happy path misses (S-M10). |
| GATE-06 Fallback rehearsal | EX-11 on frozen assets; lead may file only after GATE-05/06 and EX-12. |
| GATE-07 Finalist live gate | Conditional on PH-6; EX-13 on the actual stage configuration or documented equivalent. |

## Evaluation and regression

Run deterministic cases in PR CI with Testcontainers, Vitest, fast-check and seeded clocks. Use Playwright on the candidate UI. Run isolated real-model evaluations before every candidate and nightly during active builds. Run cloud/sandbox positive cases on fresh verified identities and store masked receipts. Negative dispatch tests run against the same sender configuration with a counting transport spy before the actual provider boundary; select representative failures in the sandbox environment and verify zero outbound calls. Never deliver mail to exercise a holdout or suppression test. QA owns tests/evidence and independent reruns; listed producers fix failures under their own paths.

| Scope | Producer; independent acceptance |
|---|---|
| INV-03/04/05 | Backend/security; database role tests deny assignment and filtered reads, UI search/list cannot disclose holdout, privileged single lookup is logged, simulated owner task and send attempts create zero touches. Disabled export endpoints stay inaccessible. |
| INV-06/18/24 | Security; mutate MIME, recipient or terms independently after approval, advance DB clock to exact expiry boundary, open link by GET, attempt wrong-role approval and autonomy change. Zero provider calls; replay without new approval refused. Positive signed-in exact approval can be revoked until pickup. |
| INV-08/09/31 | Security; 10,000 generated schedules incl. concurrent intents, cap boundaries, suppressed contact after approval, immediate opt-out and policy thresholds just below/at/above each ARCH §10.6 trigger. Assert required pause, refusal, tighten-only settings, authorised resume and plan-independent safety. |
| INV-10/11/12/26 | Backend + security; unresolved/unconfirmed claim and free numeral rejected, typed value recomputes from query, each table has one writer; direct audit alteration denied, verify whole chain against locked root, reject altered test copy. |
| INV-13/15 | Backend and security; unscoped, expired and cross-workspace run tokens rejected; test a model cannot create another run. Prove restricted fresh Critic context, pin stronger alias and separate prompt; failed model calls must never create a Pass. |
| Critic and grounding | Security owns evals/critic and QA reruns independently from writer authors. Keep labelled violation and valid controls separate, at least one third of seeded violations from Messenger models. Publish corpus version, category totals and confusion matrix. Require ≥98% violations caught, ≤5% false blocks, ≥99.5% grounded claims, zero injection escapes and zero out-of-result numbers; apply reply macro-F1 ≥0.85 if reply classification is exercised (ARCH §§6.12,9.3,17.3). If below threshold follow ARCH §16.3 effort/stronger-alias escalation; a registry/ADR change or unavailable approved model cannot be hidden behind a canned verdict. |
| Reference measurement | Backend; QA independently calculates OF §5 with BPF illustrative counts. For 168/800 and 36/200 expect +24 and rounded interval about −24…+72, Directional. At five times each numerator and denominator expect +120 and about +12…+228, Attributed if integrity/guardrails permit. Compare raw floating values to independent formula (tolerance 0.000001), then verify human rounding separately. Test zero/negative effect, missing outcome, breached guardrail, retention pending, unassigned cohort, denominator zero and lost source. Expose an invalid comparison or the source-defined label; never silently divide by zero. |
| Dispatch and transport | Security; QA checks all ARCH §10.3 predicates individually, queue races and post-lease timeout. Check rejection reasons, no repeat send for uncertain intent, allowlisted sandbox dispatch and two independently authorised intents as in EX-07. Replay dropout or prior provider receipt cannot pass EX-07. |
| Whole path | QA; use Playwright + harness for each BT-0–9, SC-01–10, PC-01–03, SD-01–05 and FB-01–09. Re-run targeted cases after each change, full matrix before freeze and after changes affecting frozen evidence. Demo checks label continuity in exports and recording. |

**Clock and seed jobs.** In WV-0 define generator inputs (seed, synthetic site and account/event schema, reference time, metric version), outputs (versioned snapshots, hash, expected counts) and empty-workspace import/reset. In WV-1 run generator twice, compare byte digests and ID lineage, and separately perturb each source beyond its applicable freshness threshold. Within a frozen fixture, regenerate inputs independently of treatment assignment; persist assignment before drafts. Use a separately versioned golden vector for statistical regression. WV-3 advances simulated outcome time through typed events. Test approval TTL against database time in an isolated test instance; the live sender always uses its actual database clock. Seed source timestamps relative to the recorded candidate anchor for live sandbox checks; when freshness would expire, regenerate and re-freeze the whole versioned fixture and rehearse again. Never change an individual timestamp to unblock dispatch.

## Capacity, risks and release ownership

Reserve the stated fraction of each wave’s planned lane capacity before assigning work. These are planning decisions: a 30% reserve leaves 70% assignable. Lead records starting/remaining capacity and blocked dependency at each handoff; QA independently confirms missed exits. An exhausted reserve cannot waive an exit.

| Reserve | Exposure and allocation |
|---|---|
| BUF-01 | PH-1 35% for IAM, SES, model/Temporal access and schema incompatibility. |
| BUF-02 | PH-2 20% for deterministic fixtures, weakest-source and receipt replay. |
| BUF-03 | PH-3 30% for reviewer evaluation, revisions and holdout isolation. |
| BUF-04 | PH-4 35% for sender races, cloud receipts, timing and math integration. |
| BUF-05 | PH-5 25% for cold resets, fallback capture and filing changes. |
| BUF-06 | PH-6 30% for venue access, live connectivity and recovery. |

| Slip | Observable trigger and action |
|---|---|
| SLIP-01 | First missed wave exit or first critical dependency consumes its reserved capacity → CUT-01, log impact, keep failing exit open. |
| SLIP-02 | After CUT-01, next exit misses, or WV-2 closes without core assignment/revision proof → CUT-02; move freed capacity to the failing proof. |
| SLIP-03 | After CUT-02, remaining clean-run/security/filing rehearsal cannot fit available capacity at the next handoff → CUT-03. If core proof still cannot fit, declare blocked and escalate; protect scope’s never-cut set. |

| Rank / risk | Signal | Mitigation and owner | Fallback |
|---|---|---|---|
| 1. SES/IAM/KMS/Temporal setup | WV-0 probe lacks identity, permitted key context, namespace, verified inbox or worker resume | Lead and security front-load EX-02, measure waiting capacity. | Local restricted tests; use FB-02/04 for display only. Preserve blocked live gate. |
| 2. Unknown deadline/team | Portal gives an earlier cutoff or approvals cannot fit remaining capacity | Lead checks organiser notice at gates, scopes by dependencies and records decisions. | Apply ordered SLIP; no unsupported eligibility or deadline claim. |
| 3. Model latency/variance | Live call exceeds DS budget, changes verdict on labelled fixture or fails EX-06 | AI times actual pinned calls, security reruns deterministic/real eval split. | FB-01 and labelled evidence; retest before freeze. |
| 4. Third-party access/venue network | Provider refuses authorised account, connection probe fails or alias unavailable | Lead preflights actual route, demo caches signed candidate evidence and tests restore. | FB-03/08/09; withhold missing live proof. |
| 5. Rehearsal expense | Forecast remaining rehearsals × measured usage exceeds authorised ceiling | AI meters each run/alias; lead approves budget and uses local tests for repeatable non-model cases. | Stop chargeable calls, use captured evidence for narration, keep real-model gates open. |
| 6. Lane collision | Two writers touch reserved path or incompatible contract hash appears | Lead applies LN-08; QA checks diff and contract. | Serialize producer and consumer, re-run compatibility suite. |
| 7. Loss of ECC agent/lane | Owner or independent verifier unavailable, no ECC capability confirmed | Lead remaps generic roles with isolated writer/reviewer contexts. | Serial handoff to independent actor; hold review if only author is available. |
| 8. Competition change | Official portal changes format, rules, category or judging guidance | Demo and lead verify official text and route source changes to playbook/scope owners. | Record discrepancy and review affected claims/artefacts before filing. |
| 9. Outcome/privacy confusion | An unlabelled number, exposed inbox or legal question appears in capture | Security and demo inspect receipt redaction, data lineage and SD labels. | Withhold capture; replace with verified redacted evidence; legal issues go to entrant/qualified reviewer. |

**Compliance work order (HD-15).** LN-06 in WV-1 inventories synthetic records, the separately stored verified test-inbox contact, model/provider destinations, retention and access. In WV-4 it supplies the human reviewer a dated question register covering UAE data-protection applicability, permitted contact, consent/withdrawal, outbound messaging, transfer/hosting, deletion, evidence retention and competition disclosure. Each row names flow, data, jurisdiction question, source still needed, interim operational constraint, decision owner and status. Treat unknowns affecting a real action or publication as blocked until the authorised human resolves them. No legal conclusion is asserted here.

## TT build-order translation and FINAL options

| TT §20 source | Hackathon landing / proof retained | Outside the SUBMIT claim |
|---|---|---|
| Phase 1 | PH-1/2, EX-01–04; adversarial grants, match and resumable synthetic ingest. | Live vendor-specific connectors and API metering rollout; synthetic fixtures exercise category gates. |
| Phase 2 | PH-2, EX-03; test source confirmation, atomic Brain commit and identical replay on fixture. | Continuous customer knowledge ingestion beyond sample. |
| Phase 3 | PH-2/3, EX-04/05; saved diagnostic replay, power validation and mission lock. | Remaining diagnostics, scoring evolution and multiple plays. |
| Phase 4 | PH-3/4, EX-05–07; holdout, independent review, expiry and exact approval. | Standing consent and higher autonomy stay disabled under OD-01/04. |
| Phase 5 | PH-4, EX-07; caps, uncertain state, stale evidence, isolation and auto-pause. | Production email delivery and reputation. |
| Phase 6 | PH-4/5, EX-08–10; golden measurement, retention clock branch and evidence. | Longitudinal retention and automated lessons over real customer cohorts. |
| Hardening to GA | PH-5/6 retain candidate restore/replay, access review and incident rehearsal. | GA pentest, enterprise readiness, commercial deployment and production SLO claims require separate evidence. |

**Non-binding post-submission work.** If invited, confirm stage constraints, re-probe authorised providers, rotate demo credentials, restore into stage-equivalent infrastructure, repeat live model-to-inbox journey under interruption and reproduce the measured result from its manifest. Preserve the same approval, holdout and sample boundaries. Final acceptance belongs to scope S-M14 and EX-13. Live third-party connectors or production traffic require a separate scope decision.

**Desk review.** Lead review found manifest ownership could collide with lane scaffolding; WV-0 now assigns all manifests to LN-01. Reviewer review separated the synthetic crawler input from its boundary and listed claim losses per stub. Schedule review brought provider probes into the first wave and tied the first reserve exhaustion directly to CUT-01. Resume review added the digest crosswalk linking every phase to its exits and the wave table to scope, beats, roles, next action and fallback. Workflow HOOK-01 refers to phases generically; its references resolve without editing that file.
