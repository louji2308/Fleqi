# Fleqi engineering operating instructions

## Re-anchor digest

> **PRODUCT MODE (NON-NEGOTIABLE, added 2026-12-09).** Build the **real, final product**, not another simulated test company. A demo/sample workspace may exist only as **labelled test data inside a real product**, never as the product itself. The final product must run against real configured sources, real users/tenancy, real policy enforcement and real external actions where the task calls for them. See `PRODUCT-TODO.md` §0 for the current rule and the honest distinction between real product code and still-missing integrations. A future user-supplied template (design/animation) is a visual reference only; it does not license simulated business behaviour.

On compaction, resume, new session, lane switch or forgotten task, follow **RA-01** in order. Read this file → read the five companion digests → inspect TODO Now/Next/Blocked and the latest phase → identify lane, item and last evidence → write a re-anchor note → run the drift check. Resolve those pointers before editing code.

**Trace:** change → TODO item → MUST/SHOULD → judging criterion → product intent. **Lanes:** lead (contracts/integration), backend (runtime/data), frontend (web/UI), AI (writer/runtime prompts), QA (independent checks), security (policy/sender/Critic evaluation), demo (rehearsal and claims). All ECC mappings pending. **Done:** build, behaviour, numbers, labelling, safety, docs, ledger, independent rerun. **Escalate:** irreversible or external effect, unavoidable invariant violation, unresolved conflict, legal doubt, HD override.

**Never:** external non-test mail, holdout contact or disclosure, agent-started runs or nested agents in the product, invented numbers, bypassed approval, unsupported claims, false Critic description, unlabelled simulation, silent mocks, unapproved source edits, committed secrets, scope drift, customer or revenue claims. **Thinking checks:** intent, direct inspection, consumers, surprise, five perspectives, wave pre/post-mortem, assumptions, stage embarrassment, peer consultation, claim replay.

## Session entry and traceability

| Rule | Trigger and required outcome | Verified by |
|---|---|---|
| RA-01 | On any digest trigger, MUST (1) reread AGENTS.md, (2) read the digests of winners-playbook.md, scope.md, workflow-and-ui-demo.md, implementation-plan.md and TODO.md, opening referenced body sections as needed, (3) inspect Now/Next/Blocked and the latest phase section in TODO.md, (4) state lane, current item and last evidence, including an explicit “no prior run” for unstarted work, (5) write that note in TODO.md and (6) perform DG-01. In a planning-only stage with future companion files absent, record the missing prerequisites in the handoff and perform only the assigned documentation work. Product coding must wait for the ledger and required contracts. | Receiving lane compares note to current evidence and scope. |
| RA-02 | If a digest disagrees with its body, MUST use the body, append a decision, and route the digest correction to its owner. If the evidence or lane in the ledger is stale, MUST reconcile against the actual revision and rerun before resuming. | Lead checks ledger, diff and log. |
| DG-01 | Before starting or expanding work, MUST put one line in the item: “change path + intended behaviour → actual TD item → actual S-M/S-S → actual K → IDEA section”. Until IDEA appears use “PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7”. Open every target; the acceptance condition must actually test the link. | Independent verifier reads the line and explains the connection. |
| DG-02 | If any new module, file, dependency, screen or feature lacks that chain, MUST park it under TODO.md’s parking-lot rule and omit it from the build. If an approved change alters a soul-file decision, MUST have its owner edit the document and append the DL decision before touching code. | Lead compares changed paths and revision order. |

## Roles and ownership

On assignment, each actor MUST declare its role(s) and lane. One actor may hold one or more compatible roles as staffing requires. Only a different actor in a different lane may independently verify the change. A writer-prompt author and the author of the corresponding Critic evaluation MUST be separate actors with isolated author contexts; pass a public contract and acceptance fixtures, exclude writer reasoning and earlier drafts. If staffing cannot satisfy either separation, leave the dependent check blocked. The lead verifies assignments and the QA reviewer audits author/reviewer identities. These are project delivery roles, distinct from Fleqi’s runtime agents. Current document commissions are serial; future build concurrency requires an authorised execution arrangement.

| Role | Mission and local decision | Deliverable / files | Reviewer | Must never | ECC agents, commands, skills and hooks |
|---|---|---|---|---|---|
| TP-01 Lead | Resolve dependency order and compatible interfaces | Freeze record, integration diff / LN-01 | QA and affected consumers | Sign own integration proof | ECC-MAP: PENDING |
| TP-02 Backend | Implement scoped data and workflow behaviour; select local query structure | Versioned migration, runtime, query receipts / LN-02 | Security for access, QA for rerun | Introduce a second store writer | ECC-MAP: PENDING |
| TP-03 Frontend | Render scoped states and choose accessible controls | Interactive view, keyboard evidence / LN-03 | Demo and QA | Compute new business metrics in UI | ECC-MAP: PENDING |
| TP-04 AI and prompts | Select grounded examples and writer-prompt structure | Versioned writer definitions and output validation / LN-04 | QA and security | Author the corresponding independent Critic evaluation | ECC-MAP: PENDING |
| TP-05 QA and verification | Choose independent fixtures and failure cases | Rerun evidence, rejected or accepted handoff / LN-05 | Security or backend independent of test change | Approve its own patch or weaken an expectation to pass | ECC-MAP: PENDING |
| TP-06 Security | Implement fail-closed controls and independently author Critic evaluation | Policy, sender safeguards, isolated Critic prompts/evals / LN-06 | QA; backend reviews interfaces | Obtain writer reasoning or approve external operations | ECC-MAP: PENDING |
| TP-07 Demo and story | Choose wording and rehearsal evidence within scope | Script, claim and failure walkthrough / LN-07 | Frontend for usability and QA for truth | Promote a recorded outcome to live proof | ECC-MAP: PENDING |

At handoff the reviewer MUST check the changed-path list against the disjoint partitions below. Globs are assignments for the proposed monorepo (TT package layout, ARCH §4.5), not claims that directories exist. Apply the explicit reservations first. A co-located test belongs to its path owner; an independent verifier reruns it. Each lane proposes changes to other lanes through their owner.

| Lane | Exclusive write set (relative to project root) |
|---|---|
| LN-01 Lead/integration | Root workspace config, lockfiles and manifests at **any** depth (package.json and workspace manifests); CI, infra/**, docs/adr/**, packages/domain/** including shared API and Tool Gateway schemas; AGENTS.md, scope.md, implementation-plan.md. Lead serializes append-only decisions in hackathon.md or grants a single active append lease. |
| LN-02 Backend | apps/{api,worker,crawler}/**, packages/{db,tool-gateway,measure}/**, packages/connectors-*/**, diagnostics/**. Owns migrations and storage schemas. Exclude manifest reservations. |
| LN-03 Frontend | apps/web/** and packages/ui/** excluding manifests. |
| LN-04 AI | packages/llm/** and packages/prompts/** excluding manifests and the reserved critic/** subtree within prompts. |
| LN-05 QA | tests/**, evidence/**, evals/** excluding evals/critic/** and manifests. TODO.md has one QA ledger writer or one delegated item/section editor at a time; return the lease after each update. |
| LN-06 Security | apps/sender/**, packages/policy/**, packages/prompts/critic/** and evals/critic/** excluding manifests. |
| LN-07 Demo | demo/**, workflow-and-ui-demo.md and winners-playbook.md excluding manifests. |

For any unlisted path the lead MUST assign a disjoint owner and log it before the first write. Original product and competition inputs remain source references (ND-10). Assignment does not authorise creating a directory that fails DG-01. During the serial planning commission the agent assigned the current document holds its writing lease.

**LN-08 · Contracts.** Before a dependent starts, producer and all consumers MUST record version, schema/types, sample request/response, typed failure, permissions, freeze revision and passing consumer contract test. Freeze shared types, API, storage and Tool Gateway boundaries involved in the change. For changes after freeze the owner MUST append a decision, bump the contract version, notify every consumer, and obtain each compatibility acknowledgement or migration plan before dependents resume. Lead verifies the handoff against the consumer inventory. For manifests/lockfiles/CI request an atomic change from lead; for migrations request a versioned change from backend and security review of grants. For a store-field write backend MUST map field → authorised runtime role (ARCH §1, §9.3 INV-12) → producing lane/path → positive and denied-write tests. Code ownership never grants runtime write access.

**LN-09 · Handoff.** At every owner or agent change, sender MUST give receiver: item, trace line, changed files and revision, interface versions, owner, exact rerun procedure and fixture, evidence location/run ID, expected result, what to check independently, open risks and last safe state. Receiver MUST record its rerun result and acceptance or rejection. For overlapping edits freeze both writers; file owner reconciles the intent from both diffs, reruns shared tests and obtains consumer review. Lead checks one merged revision and handoff. Never resolve by silently taking the last edit.

## Scheduling and acceptance

| Rule | Trigger and required outcome | Verifier |
|---|---|---|
| SCH-01 | When assigning work, MUST select the dependency wave from implementation-plan.md, schedule the unblocking critical path first and keep one active implementation item per lane. No consumer starts against an unfrozen contract. | Lead checks ledger against freeze records. |
| SCH-02 | At wave close, MUST compare collected proofs with the plan’s objective exit criteria. A failing exit keeps the wave open. Ahead of plan, repeat clean-start and adverse-path evidence before pulling a ready in-scope item. | QA independently replays exit checks. |
| SCH-03 | When a risk materialises, MUST debit the plan’s named buffer, record risk and remainder, apply the plan’s slip trigger and scope.md’s ordered cuts when due. Preserve scope’s never-cut set. No dates, scope expansion or new phase exits inferred from unused buffer. | Lead and QA reconcile buffer/cut entry against scope. |
| DOD-01 | For a code change MUST attach successful build, typecheck and relevant test results for the candidate revision. | Independent reviewer repeats commands. |
| DOD-02 | For a behavioural change MUST run the affected flow or beat end to end and retain fixture, revision, mission/run identifier and observed outcome. | Different lane replays from stated start. |
| DOD-03 | For any displayed or sent metric MUST follow rendered value to code, query ID, input and recomputation (INV-10/11/26). | QA varies fixture and checks output changes. |
| DOD-04 | For sample-derived numbers MUST inspect each display/export and confirm the Simulated label survives rendering. | Demo or QA reads the actual artefact. |
| DOD-05 | For every candidate MUST run the HD-03 safety checks applicable to each touched boundary; release requires the entire protected subset, including stub boundaries. Attach adverse-path evidence. | Security and independent QA. |
| DOD-06 | When a governing rule changes MUST demonstrate owning document and decision were updated before code. | Lead compares revisions. |
| DOD-07 | On handoff MUST record acceptance evidence or gap on its TODO item, following TODO.md lifecycle. | QA checks resolvable evidence. |
| DOD-08 | Before completion MUST obtain fresh-eyes execution from a different actor and lane on the delivered revision; if the result differs, return the finding to the owner. For docs, verifier resolves references and walks the instruction using a concrete case. | Ledger owner checks reviewer identity and rerun record. |

## Decision rights and human escalation

When a decision arises, the named role MUST use the class below. **Local** means decide within an existing frozen contract and leave normal item evidence. **Log** means owner decides after named reviews, appends a DL row and notifies affected lanes. **Human** uses ES. A reviewer may reject a failing change; only the path owner edits it.

| Right/class | Local owner | Decide and log | Human threshold | Verifier |
|---|---|---|---|---|
| DR-01 Code structure | Backend, frontend, AI or security within its paths; QA within tests | Lead for shared layout or dependency after DG-01 | ES trigger | QA |
| DR-02 Contract | Producer may clarify examples without changing meaning | Contract owner with consumers per LN-08; frozen ARCH §16.6 item also needs its ADR | Unresolved authority conflict or HD change | Lead + consumers |
| DR-03 Scope | Lead classifies against current scope | Lead applies approved cut or parks proposal per DG-02 | Change to a binding HD or unresolved scope conflict | QA |
| DR-04 Copy | Frontend for UI, demo for narration, AI for writer prompts within permitted claims | Demo coordinates a change affecting claim meaning across artefacts; source and code evidence required | Legal doubt or external publishing | QA |
| DR-05 Data | Backend edits synthetic fixtures within contract | Backend and security review a reversible schema/fixture change and downstream impact | Deletion, secrets or other irreversible/external action | QA |
| DR-06 Security | Security can tighten a local check within frozen policy | Security records a cross-lane mitigation and adverse test, reviewed by lead | Invariant cannot be maintained or HD override requested | Independent QA |
| DR-07 Demo script | Demo adjusts wording/timing inside authorised beat | Demo records changed evidence mapping, with affected screen owner | External publication, unsupported eligibility assertion requiring confirmation | QA |
| DR-08 Plan | Lead assigns ready work inside current wave | Lead changes dependencies or buffer within scope, consults affected lanes, preserves objective exits | ES trigger or unresolved conflict between owners | QA |

For each stop below the owner MUST mark the affected item blocked, keep the last safe state, give the human options, recommendation, safe default on silence and cost of waiting (blocked dependent/exit). Silence confers no permission. Continue independent reversible work. Lead verifies the record and human response before resuming.

- **ES-01** Before an irreversible or external action (sending to a real non-test address, spending money, using new secrets, deleting data or publishing), stop for human authorisation. For a prohibited demo action, recommend the permitted fixture/test route and keep the production operation disabled. Existing explicit authorisation covers only its stated action and bounds.
- **ES-02** When no compliant implementation preserves an applicable invariant, stop the affected path and show the failing check.
- **ES-03** When two owners conflict, try the named owner and source precedence (ARCH > OF > TT > BPF > PV > RM > MOD). Record any conflict with IDEA. If no binding decision settles the conflict, send the conflicting passages and alternatives to the human.
- **ES-04** For legal or compliance uncertainty, route the specific question and affected capability under HD-15; preserve the safe local path pending review.
- **ES-05** Before changing a binding HD decision, request a human decision naming the affected HD, downstream owners and proposed replacement. For all other reversible doubts apply DR, consult the responsible peer, log material decisions and proceed.

## Prohibitions checked against delivered evidence

On each relevant diff or rehearsal the actor MUST NOT do the following. The named reviewer checks the indicated evidence and rejects a violation.

| Rule | Prohibited action | Detection and reviewer |
|---|---|---|
| ND-01 | Deliver competition mail outside the sandbox and verified test inboxes. | Security checks provider mode, allow-list and receipt; disallowed destination fails before provider. |
| ND-02 | Contact or expose holdout accounts in the demo. | QA checks zero touches, filtered views, exports and tasks under INV-03/04/05; use aggregate evidence. |
| ND-03 | Let a Fleqi agent start a run or invoke another agent. | Backend and QA inspect triggering actor and tool grants against INV-13. |
| ND-04 | Type a number that a query should produce. | QA changes fixture, recomputes and resolves query receipts. |
| ND-05 | Skip, fabricate or auto-grant the approval. | Security exercises absent, edited and expired approvals under Ask mode. |
| ND-06 | Claim working behaviour without code and run evidence. | QA maps each claim to repo revision and run, or requires an explicit gap. |
| ND-07 | Describe Critic independence as a different model family. | AI reviewer searches copy, prompts and script; security compares evaluation setup to HD-06. |
| ND-08 | Use unlabelled sample data. | Demo checks every rendered sample-derived number, including exports and recording. |
| ND-09 | Hide a stub, mock or replay. | QA interrupts the dependency and checks the approved profile against the label at point of use. |
| ND-10 | Edit BPF, OF, TT, ARCH, RM, PV, MOD or IDEA as ordinary build work. | Lead checks input revisions and any separately authorised, logged source decision. |
| ND-11 | Commit a secret or put one in a proof bundle. | Security runs secret scan over staged diff and checks redacted evidence before sharing. |
| ND-12 | Widen scope without DG-01. | Lead compares new files/features to verified trace or parking lot. |
| ND-13 | Describe Fleqi as having customers or revenue. | Demo/QA compare deck, UI, script and other claims against HD-11 and ELIG rows. |

## Human-judgment checks

| Mechanism | Trigger → required observable output | Who checks |
|---|---|---|
| HT-01 Intent | At item start MUST write one sentence describing the user’s intended decision or protection. At finish compare actual outcome with it and cite the observation. | Receiving lane |
| HT-02 Direct inspection | Before handoff MUST open the actual screen, read the draft as its recipient and the results as a judge, or run the command and read complete output, as applicable. Record what was seen on the delivered revision. | Independent verifier repeats |
| HT-03 Adjacent impact | Before a change MUST list affected consumers and what each should see. At handoff record each observed effect or explicit reason for no effect. | Consumers |
| HT-04 Surprise | On a suspiciously clean number, unexpectedly passing test, hidden mock, missing label or other surprise MUST pause dependent work, vary one condition, record expectation, result, cause and correction or residual gap. | QA |
| HT-05 Five perspectives | Before done MUST write one concrete observation each: judge (what can I verify?), founder (what do I decide?), sceptic (what confounds the result?), on-call maintainer (where did failure occur?), newcomer (can I rerun from empty?). Route any defect to its owner. | Independent reviewer |
| HT-06 Wave learning | At wave start MUST record likely stage failure, early signal, owner and recovery. At close compare prediction with actual evidence and record a change or why no change is needed. | Lead + QA |
| HT-07 Assumptions | Whenever a conclusion depends on an untested premise MUST record premise, owner, falsifying test, status and consequence if false. Unconfirmed facts stay UNKNOWN. | Relevant consuming lane |
| HT-08 Stage embarrassment | Before rehearsal MUST ask what would embarrass the team on stage. Run one named failure and capture actual recovery, audience-visible label and any remaining blocked claim. | Demo + security |
| HT-09 Peer consultation | For a doubt outside ES MUST ask the relevant lane via handoff, record answer and evidence or assign a bounded check at its next turn. Proceed on independent work. | Lead |
| HT-10 Claim replay | At rehearsal MUST select one numerical claim and one safety claim from the same mission; have the verifier follow both to originating evidence. Flag any dataset, revision or mission mismatch. | QA + demo |

## Identifier and log contract

On introducing or changing an ID the editor MUST resolve it in its owner; define it once, preserve its number, reference it elsewhere. QA flags a missing definition, wrong owner or ambiguous duplicate. Stop dependent work, notify the owner to correct the reference or definition, log the resolution and rerun link checks. Future-file placeholders used while authoring this pack do not count as completed build evidence.

| Prefix | Meaning | Owner |
|---|---|---|
| K-nn | Judging criterion | winners-playbook.md |
| W-nn, PT-nn, MX-nn, AC-nn | Winner, pattern, mistake, action | winners-playbook.md |
| S-Mnn, S-Snn, S-Wnn | MUST, SHOULD, WON’T | scope.md |
| BT-n | Demo beat | scope.md |
| CUT-nn | Cut order | scope.md |
| PC-nn | Entitlement and coverage | scope.md |
| SUB-nn | Submission artefact | scope.md |
| ELIG-nn | Entry framing | scope.md |
| RA-nn, DG-nn, TP-nn, LN-nn, SCH-nn, DOD-nn, ES-nn, ND-nn, HT-nn, DR-nn | Re-anchor, drift, role, lane/contract, scheduling, acceptance, escalation, prohibition, judgment, decision right | AGENTS.md |
| UF-nn, SC-nn, DS-nn, SD-nn, FB-nn, VID-nn, HOOK-nn | Flow, screen, demo segment, sample data, fallback, video segment, phase hook | workflow-and-ui-demo.md |
| PH-n, WV-n, EX-nn, HP-nn, GATE-nn, BUF-nn, SLIP-nn | Phase, wave, exit, profile, gate, buffer, slip | implementation-plan.md |
| TD-RULE-nn, VP-nn, TD-p-nn | TODO rule, verification protocol, item | TODO.md |
| DL-nnn | Decision entry | hackathon.md |

Source IDs remain in their owners: INV, FM, CF, OD, AD, CMP, WF, RB, TH (ARCH); D-01 to D-03 (TT); A-1 to A-3, N-, C-, U- (OF); S1–S21 and C01–C14 (BPF/TT). At each material decision the active log writer MUST append the next unused number; lead verifies the prior rows are intact and any superseded decision is named. Exact schema:

`DL-nnn | date | prompt/file | where (file and section) | conflict or decision | options considered | chosen | reason stated as a generic rule | owner file | status APPLIED or NEEDS-FOUNDER`

## Open inputs and desk checks

1. ECC setup is a placeholder. The lead needs the actual agents, commands, skills and hooks plus their scope before mapping them. Role-based handoff works meanwhile.
2. Actual staffing, entrant confirmations and Fleqi IDEA remain open in hackathon.md. Use scope.md’s provisional intent pointer. A second independent actor is needed for execution sign-off.
3. **Compaction walkthrough:** a reviewer resuming with an empty phase history could otherwise infer that a planned proof exists. RA-01 distinguishes missing evidence and the planning bootstrap; RA-02 requires revision matching.
4. **Adversarial desk check:** role-switch self-review, stale but genuine receipts, a schema changed without a consumer, a test asserting a static number, a simulated screenshot offered as delivery evidence, a second writer added through a migration, and an unscoped “small” new screen each fail the identity, revision, acknowledgement, fixture variation, receipt, grants or trace checks above. These are document walk-throughs. The build ledger must later hold the actual runs.
