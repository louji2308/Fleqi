# Fleqi execution ledger

**Resume here.** PH-1 / WV-0 is seeded for the build. No implementation run, assigned actor, product repository revision, external access grant or verified exit is recorded. Read the row for your lane, take the ledger lease through LN-05 and record RA-01. First action for the lead is to locate the authorised product checkout, name the doer and independent reviewer, and publish the draft contract packet. Other lanes may prepare their independent fixtures when assigned; consuming production code waits for GATE-01.

**Digest.** Status vocabulary: not-started, in-progress, blocked, in-review, completed, dropped. Lifecycle: TD-RULE-01 open phase, 02 dispatch, 03 transition, 04 triage, 05 escalate, 06 close, 07 re-anchor, 08 reconcile, 09 summarise. Verification: VP-01 appoint, 02 capture, 03 rerun, 04 audit claims, 05 decide, 06 sample. Sections below: live block → item record → lifecycle → independent verification → parking and decisions → phase template and example → PH-1 ledger.

## Now / Next / Blocked

Last updated **2026-11-25, stage 6 delivery agent**. Current across all lanes: idle, no prior run. Next is a queue, not an assignment. LN-05 or its single delegated editor refreshes current/next/blocker, last-evidence pointer, author and date at every re-anchor, start, review, rejection, completion, drop and block. When a lane finishes, advance its pointer only to a dependency-ready item.

| Lane | Current | Next and reason | Blocker / last evidence |
|---|---|---|---|
| LN-01 | — | TD-1-01 establish checkout and crew, then TD-1-02 draft packet | Checkout, identities and cloud authority unconfirmed / none |
| LN-02 | — | TD-1-03 propose storage, seed and assignment bindings | Needs checkout/actor / none |
| LN-03 | — | TD-1-05 test read-model examples against draft | Needs checkout/actor and packet / none |
| LN-04 | — | TD-1-06 prepare synthetic model contract and access probe | Actual paid probe needs approved budget / none |
| LN-05 | — | TD-1-08 prepare independent compatibility and reset cases | Needs checkout/actor / none |
| LN-06 | — | TD-1-07 specify reviewer/approval contract and test isolation | Provider probe needs scoped authorisation / none |
| LN-07 | — | TD-1-09 map receipts and provenance before capture | Needs checkout/actor and packet / none |

**Re-anchor notes** (append). 2026-11-25 • stage 6 delivery agent • planning handoff • PH-1 first entry, no prior run • draft packet must precede consuming code. For a live note record timestamp, actor/lane, current item, revision, last evidence, verified next action and discrepancy, if any.

2026-11-25 • reorganisation commission • lead/LN-01, temporary ledger section editor under DL-077 • item: document reorganisation, no product TD item opened • last evidence: six seals matched before moves and all 14 moves hash-preserved • no prior run • next action: finish the two controlled seal edits, rehash, then independent review. **DG-01:** `README.md` + `00-intent/product-intent.md` + MOD 01–12 ownership transfer to `Fleqi_Product_Roadmap.docx` §3 → document commission under DL-071–077 (no TD item; product work still waits on TD-1-01/GATE-01) → S-M13, S-M11, SUB-04 → K-09, K-12 → PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7.

2026-11-25 • PV settings clarity commission • lead/LN-01, temporary ledger section editor under DL-079/080 • item: clarify `docs/02-product-sources/Fleqi-Product-Visualization.docx` §9.9 only, no product TD item opened • last evidence: approved report mapped §9.9 table and §19 to OF §2, ARCH §§4.4/12.4/14.5/Appendix D and workflow SC-09; no prior run for this item • next action: apply the bounded §9.9 edit, then independent fresh-eyes rerun. **HT-01:** make §9.9 an auditable settings contract without rewriting the handbook or widening scope. **HT-03:** frontend SC-09 sees the same read-only Ask/plan evidence boundary; security sees named policy keys and tighten-only scope; AI sees alias/independence/budget keys as source terms only; backend sees the settings registry fields; demo sees no new selectable control or claim. No product code changes. **DG-01:** `docs/02-product-sources/Fleqi-Product-Visualization.docx` §9.9 + four reconciliation flags → documentation commission under DL-079/080 (no TD item; product work still waits on TD-1-01/GATE-01) → S-M08, S-M10, S-M12 → K-07, K-08 → PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7. **RA-02:** scope.md line 5 still says the intent file is missing although `docs/00-intent/product-intent.md` exists under DL-075; route that digest correction to the LN-01 owner, do not widen this commission.

2026-11-25 • independent verification (VP-03/05, DOD-08) • LN-05 QA, distinct actor and lane from the LN-01 author • item: PV §9.9 documentation commission under DL-079/080/081; no product TD item • candidate: `docs/02-product-sources/Fleqi-Product-Visualization.docx` SHA-256 `b0de1a666c381ee6e47f62eeb0963374acdf3f6f503e142cb04ed5a9d36c2715` • replay: `python-docx` body-order walk and `zipfile.testzip`; contract paragraph, 12×8 table and five flags read in place; prefix, suffix and §19 block identical to the pre-edit backup; only `word/document.xml` differs inside the ZIP; previous TODO hash matched its fingerprint • expected: bounded change only; observed: **PASS** • findings: none • evidence: reviewer session `ses_decd655e0ffe25IwXBZLxn41DS`; backup `fleqi_pv_before_settings_edit.docx`. **Claim replay:** safety = no Autopilot control and tighten-only scope traced to SC-09, DL-009, ARCH INV-31 and §12.4; numeric = holdout 20% and freshness 6 h/24 h traced to OF §2, ORCHESTRATOR_FLOW.md:118, ARCH §12.4 and OD-05/OD-06. **HT-01 close:** intended an auditable settings contract without rewriting the handbook; observed six added body items and all other text identical. **HT-05:** judge can open the DOCX and resolve the cited keys; founder decides the tighten-only boundary and sees no new demo control; sceptic notes the legacy Policy cell remains but the flag marks it superseded; on-call maintainer can identify stale copy through the DL and source pointers; newcomer can rerun the verify script against the retained backup. Non-blocking note: the contract block is one paragraph of four sentences, not literally one sentence, and adds no control or claim.

## Item record

| Field | Required contents |
|---|---|
| ID and title | TD-p-nn where p is the current phase number and nn increases within it. Give one observable outcome. Never reuse an ID. |
| Lane and owner agent | Named LN role and actual actor identity. Unassigned is permitted only while unstarted, or on a blocked item awaiting reassignment. |
| Status and dependencies | Exactly one status from the digest; list predecessor TD IDs or “none”. An external blocker is recorded separately. |
| Acceptance and traces | Observable pass/fail case with S-M or S-S, K, BT and EX IDs. Link code paths and the specific intended change using DG-01 before starting. |
| Evidence | Immutable revision, environment, synthetic fixture/version, prerequisites, exact replay command or UI route, expected/actual output, run/mission/query IDs where relevant, redacted artefact path and mode. Use “none yet” before evidence exists. |
| Verification | Planned reviewer lane, actual distinct actor/lane, timestamp, revision, replay result, independent output path, finding and disposition. |
| Notes | Reason for change, blocker/ES and next check, prior reviews and handoffs. Preserve earlier evidence when retrying. |

## Lifecycle

- **TD-RULE-01 Open phase.** On entry the agent working the phase takes the LN-05 edit lease, checks the plan entry and appends one section at EOF using the template. Expand only this phase's lane orders, all its EX, tests/invariants/evaluations and HOOK-01 into dependency-ordered items. Every item starts not-started. For each delivered beat and each delivered screen create a runnable demo check; shared run evidence is permitted if each target has a separate observation. Record an explicit zero-delivery rationale when only foundations are scheduled. Reopening an existing phase updates its section; never duplicate it.
- **TD-RULE-02 Dispatch.** Before starting, name the actor and different reviewing lane/actor, confirm dependencies are completed, check phase entry, SCH-01 and DG-01. Claim one item per lane and update the live block. An unresolved access dependency can leave the product test waiting while an independently scoped fixture task advances.
- **TD-RULE-03 Transition.** not-started → in-progress after dispatch; in-progress → in-review only after acceptance evidence and the applicable DOD checks are attached. in-review → completed only after VP-05. in-review → in-progress on rejection with finding. Any open state → blocked on an observed impediment; blocked → not-started for an unclaimed item or in-progress for a claimed item after documented unblock and readiness checks. Any open state → dropped with authorised scope/cut reason, impact and replacement or explicit gap. Completed → in-progress only on regression or invalidated proof; record what changed and reopen affected EX/dependents. A dropped item remains in place; authorised reinstatement creates a fresh linked item. No other transitions. Append dated actor/from/to/evidence for each change.
- **TD-RULE-04 Triage.** Apply DG-01/02 to discoveries. Append a new in-phase item only after its scope, judging and intent chain resolves. Otherwise park it. A dropped predecessor never satisfies a dependency: retarget after an authorised scope change or leave the dependent blocked.
- **TD-RULE-05 Escalate.** At block, name the exact failed prerequisite, evidence, actual escalation under ES-01–05 where applicable, decision owner, work still permitted and trigger for recheck. A routine missing dependency routes to its owning lane and lead; select a human ES only if its condition holds.
- **TD-RULE-06 Close.** At proposed close require every EX independently verified, all required phase tasks accounted for, HOOK-01 coverage and VP-06 spot-check recorded. List each EX, measured result, reviewer, time, evidence and applicable gate. Unresolved required proof keeps the phase open. Lead records capacity/SLIP decision under SCH-02/03.
- **TD-RULE-07 Re-anchor.** At every RA-01 trigger, append a live-block note in the format above and update lane pointers. Apply RA-02 for discrepancies before resuming.
- **TD-RULE-08 Reconcile.** On plan/ledger conflict, plan governs phase content, this ledger governs transitions and evidence mechanics under HD-13. Log the conflict and resolution in hackathon.md via its append owner. Update the record and rerun affected checks before closure.
- **TD-RULE-09 Summarise.** After close, put a short collapsed index above the full phase record with gate revision, EX evidence links, dropped/open follow-ups and reopening history. Keep original rows, transitions, review outputs and rerun instructions addressable by ID.

## Independent verification

- **VP-01 Appoint.** Code → LN-05; QA-authored harness → independent LN-02 or LN-06. UI → LN-07 plus LN-05 for truth. Numbers → LN-05 with independent calculation (LN-02 for QA-authored work). Documents → LN-01 or the relevant consuming lane; lead documents → LN-05. Safety → LN-06 plus independent LN-05; for security-authored controls LN-05 performs acceptance. A reviewer of multiple types satisfies all applicable checks. If any designated reviewer authored the change, substitute a competent different actor in a different lane; disclose substitution.
- **VP-02 Capture.** Code requires actual tests/build/typecheck outputs. UI requires opening the screen, running its beat and recording screenshot and run ID. Numbers require a visible query-ID path, inputs and independently recomputed result. Documents require owner-file diff and checked references. Safety requires applicable invariant tests, including refusal and observable absence of side effects. Store the replay recipe on the item. A self-report, screenshot detached from a run, test weakened to match a bug or obsolete/different revision is invalid.
- **VP-03 Rerun.** Reviewer starts from the pinned revision and preconditions in the item, executes its commands or screen route, captures fresh output, compares with the expected positive and adverse results and records identity/time. Follow DOD-01–08 as applicable. Fixture/recording evidence cannot satisfy a live prerequisite.
- **VP-04 Audit claims (AC-11).** For every new document, UI, video or demo claim capture exact wording and location → owner → scope and beat → revision/path → test/query → evidence run + mode. For a displayed lift independently rerun the query/math and inspect the label; for a safety statement trigger rejection and inspect the dispatch boundary. A design claim may point to an explicit gap; a present-tense unsupported product claim must be removed or qualified and rechecked before approval. Capture all K chains when each phase is opened from the scope, script/screen and plan owners; retain line-level evidence and ES if an exit fails.
- **VP-05 Decide.** Reviewer records PASS or REJECT with independent output and time. Ledger editor checks different actor AND lane, revision, acceptance, chain and evidence. PASS permits completed; REJECT returns to owner in-progress with concrete reproduction and expected correction. A revised candidate requires a new independent rerun.
- **VP-06 Sample.** At each phase end LN-05 selects at least one completed item from each represented lane, including a safety or numerical item whenever present. Record selection, revisions, reproduced results, runner and evidence for each; a different lane executes any sampled QA-authored implementation. On failure reopen the item and related exits, expand to every item using the failed shared proof, repair and repeat before close.

## Parking lot and decisions needed

Parking lot currently empty. Append idea • reason • missing trace • date • parked by • disposition. Promote only on a logged scope change, completed DG chain and a linked new item in the active phase.

| Question | Options / recommendation | Default pending decision | Escalation and cost of waiting | Closure |
|---|---|---|---|---|
| Which checkout, actors and independent verifier are authorised? | Identify entrant’s repository and assigned actors, or hold execution. Recommend a named checkout and separate reviewer. | Generic role reservations; no implementation claim | Lead requests missing inputs; ES-01 if new secrets/access needed. Blocks build dispatch and independent acceptance. | Open; record answer under a new DL |
| Which account, sandbox recipient, model aliases and spending ceiling are authorised for probes? | Confirm scoped access/budget, or keep local fixtures. Recommend scoped access before real dependency tests. | No new chargeable action or credential use without authority | ES-01. EX-02 and subsequent live gates remain open. | Open; record answer under a new DL |
| Is an authoritative Fleqi IDEA available and does it alter the assumed intent? | Supply matching file or retain current provisional interpretation. Recommend comparing its sections when available. | DG-01 provisional intent pointer | ES-03 for unresolved conflict; ES-05 for a binding change. New intent can require revised scope/evidence. | Open; see existing decision log; close with a new DL |

For each additional question record question, options, recommendation, interim default, applicable ES or ordinary owner, time/exit at risk and decision owner. Close only with a linked DL entry and its effects on open items.

## Copy at phase start

```markdown
## PH-{p} / WV-{w} • {short goal}
Entry • {predecessor EX and evidence; actual reviewer, revision and entry status}
Risk • {BUF, SLIP, remaining capacity and owner}
Items by lane • {one line per item in its lane; use all fields from Item record}
TD-{p}-{nn} | {title} | {lane / actor} | not-started | {dependencies} | {observable acceptance} | {S, K, BT, EX} | none yet | {reviewer lane; pending} | {notes}
HOOK coverage • {one item per delivered beat and screen; IDs and replay evidence}
Exits • [ ] {EX ID} • {reviewer and time} • {run/output} • {gate}
Review sample • {completed item IDs, independent replay paths and disposition}
Retrospective • What surprised us? {observation} What changes next? {owner/action}
```

**Example only, excluded from counts.** For TD-1-05 below, an independent reviewer would compile the read consumer on the submitted revision and open the signed-in example with a missing receipt field. They would record the exact command, fixture, expected failure and their own output. This illustrates recording a proof. The actual item is unstarted.

## PH-1 / WV-0 • contracts and environment

**Entry.** Planning set present. Checkout and assigned actors remain unverified. The lead may resolve entry inputs immediately. Product work awaits the prerequisites in TD-1-01. **Risk.** BUF-01, SLIP-01; actual available capacity UNKNOWN pending lead’s first handoff. GATE-01 applies to production consumers. EX-02 must also pass before the next phase.

**Seed defaults for every row.** Status **not-started**; owner actor **unassigned** within the named lane; evidence **none yet**; verification **pending**, reviewer lane shown; notes **no prior run**. Replace defaults per item when taking ownership. Dependencies below use complete item IDs. Each lane owns the code paths in AGENTS.md. Receipt filenames, concrete commands and revisions must be entered once the checkout exists.

| ID | Lane / reviewer | Task and observable acceptance | Depends on | S / K / BT / EX |
|---|---|---|---|---|
| TD-1-01 | LN-01 / LN-05 | Establish entry. Identify build checkout and revision, register actors and reviewers or explicit blocks, record environment boundary, available capacity and authorisations; verifier can resolve the same checkout. | none | S-M10 / K-08 / BT-1 / EX-01 |
| TD-1-02 | LN-01 / LN-05 | Publish draft typed contracts for event, run/tool/grant, seed, result/error, receipt, evidence, environment identity and restricted reset. Consumers can open a versioned packet and valid/rejected fixture pair. | TD-1-01 | S-M02, S-M05, S-M08 / K-03, K-07 / BT-1, BT-4, BT-7 / EX-01 |
| TD-1-03 | LN-02 / LN-06 | Supply migration/catalogue snapshots, seed CLI inputs/output manifests including fixed time, hash/counts and lineage, and assignment uniqueness examples. Independent role check refuses a second writer and invalid manifest. | TD-1-01 | S-M02, S-M10 / K-03, K-08 / BT-1 / EX-01 |
| TD-1-04 | LN-02 / LN-05 | Exercise isolated DB, Graphile signal and Temporal worker interruption/resume. Produce before/after IDs, outcome and error branches against the same authorised environment. | TD-1-01 | S-M05, S-M10 / K-02, K-08 / BT-4 / EX-02 |
| TD-1-05 | LN-03 / LN-05 | Compile typed read-model examples for sample and signed-in states against the draft without a duplicate shared type. Capture a failing missing-field case and send field discrepancies to lead. | TD-1-02 | S-M07, S-M08 / K-03, K-07 / BT-6, BT-7 / EX-01 |
| TD-1-06 | LN-04 / LN-05 | Validate versioned synthetic writer input/output fixtures, demonstrate reviewer-bound payload excludes writer reasoning, and supply an alias-preflight input with expected usage fields. Live provider proof is tracked separately. | TD-1-02 | S-M07 / K-02, K-07 / BT-6 / EX-01, EX-02 |
| TD-1-07 | LN-06 / LN-05 | Supply binding-hash and restricted-review fixtures; mutate approved fields and submit prohibited reviewer input, observe rejection. Provide schema examples for refusal and masked readiness receipts. Live provider probes have their own item. | TD-1-02 | S-M07, S-M08, S-M12 / K-07 / BT-6, BT-7 / EX-01, EX-02 |
| TD-1-08 | LN-05 / LN-06 | Build an independent reset/run/assert harness and evidence index pinned to fixture/revision/run/mode. Refuse reset of an unapproved environment and an unresolved dispatch; cover valid clean state and invalid schemas. Independent actor repeats adverse cases. | TD-1-02 | S-M08, S-M10 / K-07, K-08 / BT-1, BT-7 / EX-01 |
| TD-1-09 | LN-07 / LN-05 | Map BT-0–9 and SC-01–10 to expected receipt fields, labels, fixture aliases and offline lookup. Resolve one sample provenance entry and identify each unfilled capture slot. No screen or beat is delivered this phase under HOOK-01. | TD-1-02 | S-M02, S-M10 / K-03, K-08 / BT-1, BT-7 / EX-01 |
| TD-1-10 | LN-01 / LN-05 | Merge consumer feedback. Run positive/rejected compatibility cases for every producer and consumer; inspect catalogue grants and reset denials. Record consumer signatures on one final fingerprint and release GATE-01 only after independent replay on that version. | TD-1-03, TD-1-05, TD-1-06, TD-1-07, TD-1-08, TD-1-09 | S-M02, S-M07, S-M08, S-M10 / K-03, K-07, K-08 / BT-1, BT-6, BT-7 / EX-01 |
| TD-1-11 | LN-01 / LN-05 | Collect HP-20–25 and HP-30 health and denial probes: authorised cloud/account, sandbox/model, database, queue/workflow recovery, storage and telemetry against the candidate. Verify actual pins and allowed spend with QA, and retain masked receipts or specific critical-access blocker. Passing requires the exit’s full probe set. | TD-1-04, TD-1-13, TD-1-14 | S-M05, S-M08, S-M10 / K-07, K-08 / BT-4, BT-7 / EX-02 |
| TD-1-12 | LN-05 / LN-02 | Execute phase-end replay index, VP-04 claim check and VP-06 sample; a separate reviewer repeats QA-owned harness items. Check both exit certificates refer to the candidate and record independent verdicts and any unresolved discrepancy. | TD-1-10, TD-1-11 | S-M08, S-M10 / K-07, K-08 / BT-1, BT-7 / EX-01, EX-02 |
| TD-1-13 | LN-04 / LN-05 | Run the alias preflight on the authorised synthetic input and record actually served pins, usage, approved spending ceiling and provider receipt. Missing budget blocks this probe while local compatibility checks continue. | TD-1-06 | S-M07 / K-02, K-07 / BT-6 / EX-02 |
| TD-1-14 | LN-06 / LN-05 | Exercise actual identity/KMS isolation and inspect sandbox identity and permitted inbox readiness. Retain masked positive/denied access receipts without invoking a mission delivery. | TD-1-07 | S-M08 / K-07 / BT-7 / EX-02 |

**Verification carry-forward.** At the next phase opening, derive each item’s criteria from its scope row, then follow BT → DS/SC → phase EX → VP-02–04; index claims under AC-11. Use the plan’s Evaluation and regression section to assign the actual phase tests. This seed proves only compatibility, safety contracts, probes and demo trace mapping. Product beat, UI, real critic evaluation, dispatch, measurement and formal entrant evidence each wait for the owning phase.

- [ ] EX-01 • reviewer/time: pending • fingerprint/sign-offs, run and gate evidence: none.
- [ ] EX-02 • reviewer/time: pending • environment, masked dependency receipts, budget and health evidence: none.

**Retrospective.** Sampled items and independent links: pending. What surprised us: pending actual run. What changes next, owner and trigger: pending phase review.

**Ledger desk checks.** A cold reader can select the next lane action and distinguish role reservation from actor assignment. An auditor rejects a PASS where the reviewer shares an identity or lane with the author, even if the output agrees. A phase-end tester must be able to find the revision, exact command/route, independent fixture, observed output and comparison target on the item itself; an incomplete recipe is returned to the owner.
