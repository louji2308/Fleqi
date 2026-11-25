# Fleqi Orchestrator Flow

This is the one file that explains how Fleqi's orchestrator works. It is built from the four source files, the blueprint's audit, the approved Pre-registered Missions idea and your Pro/Premium decision. MVP scope is marked on every step.

**Tags:**

- **FIXED**: solved from the source files.
- **CONFIRM**: a default I chose. It is already applied; change it if you disagree.
- **APPROVE**: not active until you say yes.
- **DECIDED**: your decision.

---

## 1. Rules that never bend

1. **A person approves every email.** That means either the exact email, or (on Premium Autopilot) its template after a trust ramp (§2). Some emails always need exact-email approval.
2. **Existing relationships only.** No cold outreach.
3. **The holdout is untouched.** Holdout accounts get no Fleqi email and no Fleqi task, and agents never learn who is in the holdout.
4. **Code starts every run.** Agents never start themselves or call each other. The Workflow Engine starts every run, and work moves as records in stores.
5. **Everything is traceable.** Each store field has one writer. Every number has a query ID, and every claim maps to a confirmed fact.
6. **Connectors are read-only.** Only the Data Pipeline holds credentials.
7. **Fail closed.** Stale data, a missing approval, a disconnected tool, a failed check, or a run whose must-have inputs don't fit its budget stops the step.
8. **Caps and suppression.** At most 1 email per 7 days and 3 per 30 days per contact. Suppression is honoured on every plan, at all times.
9. **An independent Critic.** The Critic checks every template and draft. Autopilot needs a stronger same-provider model in a fresh context with a separate prompt and restricted evidence (HD-06/DL-010; supersedes A-1).
10. **Autonomy is protected.** Raising it needs the Owner, a fresh sign-in, and a notice sent to every approver. Lowering it, or pausing everything, is instant.

---

## 2. Plans, autonomy and approvals

**DECIDED:** Premium can send without approving each email, and approval requests go out by email. The details below are CONFIRM defaults.

### What each plan does

**Only AI agent runs depend on the plan.** Safety code runs on every plan, all the time: unsubscribes, bounces, complaints, auto-pause, reply intake, and sending already-approved emails. Gmail and Yahoo require unsubscribes to be honoured within 2 days, so a Pro founder on holiday must not block them.

| | Pro | Premium |
|---|---|---|
| AI agents | Run only while the app is open. Opening it runs a catch-up: sync first, then the missed steps in order. A run started in a session finishes even if the tab closes. | Run in the cloud 24/7, on schedules and events |
| Data sync | On app open, plus tool webhooks | Every 6 hours (events, usage) and 24 hours (CRM, billing, support), plus webhooks |
| Replies | Collected at once; sorted at the next app open | Sorted within minutes |
| Hot leads | Shown at the next app open; no one-hour target | Owner alerted at once; fallback email |
| Sending modes | Ask | Ask or Autopilot |
| Monthly AI budget | Plan limit | Plan limit |

- **Monthly AI budget:** cost is counted from `llm_calls`. At 100% of the limit, agents pause and the Owner is emailed, while safety code keeps running. The limit for each plan is your pricing call.
- **Free plan:** not defined in the source files, so it is out of scope here.

### Sending modes

| Mode | How emails go out | Plans |
|---|---|---|
| **Ask** (default) | Each email waits for an Owner or Admin to approve it | All |
| **Autopilot** | Emails from an Autopilot template go out without per-email approval, inside the guardrails below | Premium |

**A template earns Autopilot when all three are true:**

1. Its first 20 drafts were approved by a person without changes.
2. The independent Critic is live with a stronger same-provider model, separate prompt and restricted evidence (HD-06/DL-010; former A-1 superseded).
3. The Owner switches it on, with a fresh sign-in, and every approver is notified.

**On Autopilot, a draft sends by itself only if all of these hold:**

- the Critic passed it first time (a revised draft goes to a person);
- it isn't on the "always ask" list below;
- every live check at S18 passes.

**A template drops back to Ask at once if any of these happens:**

- a person flags one of its sent emails;
- its mission auto-pauses;
- the template changes, or a fact it cites changes.

**Under Autopilot, the daily digest shows 5 random sent emails**, so the founder keeps reading real output and approvals don't become a rubber stamp.

### What is always asked, never automatic, always automatic

| Category | Items |
|---|---|
| **Always ask** (even on Autopilot) | Emails with an offer, discount, credits or a price · emails stating a trust fact (security, data use, compliance) · answers to a customer's question or objection · accounts on the "always ask" list (VIPs, rep-owned deals) · first use of a new or edited template |
| **Never automatic** (any plan) | Confirming facts (Check 1) and missions (Check 2) · approving templates · changing settings or approvers · resuming a paused mission · connecting tools |
| **Always automatic** (can't be switched off) | Suppressing unsubscribes, bounces and complaints · auto-pause · holding a send when a new reply arrives · holdout protection · measurement |

### Approval requests by email

**Who gets them, and when:**

- Sent only to verified Owner and Admin addresses, from Fleqi's own notification address (never the customer's sending domain).
- Each email says what is waiting and which rule needs a person.
- One email per batch; hot-lead items are sent at once.
- A reminder goes out at 24 hours; the approval expires at 48 hours.

**How approving works:**

- **The email has no approve button.** Its link opens a review page, and approving there needs a signed-in session and a click. This matters because mail security scanners open links automatically. One reported case: a Microsoft Defender user found that whichever link came first, "Approve" or "Reject", was triggered on arrival.
- **The review page** shows each exact email, the Critic's verdict and the claim ledger.
- **"Approve all shown" is allowed.** Each approval is still bound to one email's content and recipient.

**Never allowed:**

- approving by replying to the email;
- a link that approves just by being opened.

**Sign-in:** an email magic link (sent through SES) that opens a page with a "Sign in" button, so it is scanner-safe the same way. A "fresh sign-in" means signed in within the last 10 minutes. Two-factor sign-in comes later.

### Settings and who can change them

Every change is versioned, logged and visible in the app.

| Setting | Default | Who | Protection |
|---|---|---|---|
| Template mode: Ask → Autopilot | Ask | Owner | Fresh sign-in; every approver notified; Premium only |
| Back to Ask; Pause all sending | | Owner or Admin | Instant |
| "Always ask" accounts, exclusions | Empty | Owner or Admin | |
| Approvers and roles | Owner only | Owner | Fresh sign-in; everyone notified |
| Offer menu and caps | Empty | Owner | Fresh sign-in |
| Auto-pause limits | BPF values | Owner | Can only be tightened |
| Holdout share | 20% (range 10–50%) | Owner | Locked per mission at Check 2 |
| Lead rules: tiers, hot-lead owners, hours, time zones | | Owner or Admin | |
| Connected tools | | Owner | |

---

## 3. Agents, services and memory

Two layers run the orchestrator:

- the **Conversion Orchestrator** (an agent) decides *what* to work on;
- the **Workflow Engine** (code) decides *when* each step runs and *who* runs it.

### Agents

| Agent | Job | Model | Writes to | Budget per run |
|---|---|---|---|---|
| Buyer Brain | Source of truth on the product, buyers and what may be claimed | Sonnet 5.5 | Brain store | ~40k tokens per section builder |
| Conversion Analyst | Finds where accounts stall and what predicts paying | Sonnet 5.5 | Diagnostics | ~20k per diagnostic |
| Conversion Orchestrator | Picks the mission, writes the forecast, judges results | Sonnet 5.5 | Missions + Library | ~60k |
| Lead Follow-up | Plans treatment accounts, reads replies, owns each lead to an outcome | Sonnet 5.5 for replies; Haiku 5.5 for routine steps | Follow-up ledger | ~8k per lead |
| Conversion Messenger | Writes templates, free lines, claim ledgers, briefs | Sonnet 5.5 | Templates + drafts | ~12k per draft |
| Critic and Ethics Gateway | Pass, Revise or Block | Stronger same-provider model, fresh context, separate prompt, restricted evidence (HD-06/DL-010) | Verdict log | ~16k per review |

Lead scores (fit, usage, intent) are computed by code, never by a model.

### When a run would go over its budget

The budget covers the whole run: its inputs, every tool call and result, and its output. Code checks it **before each model call**. Nothing is ever cut silently; every step below is logged in the Results + audit log.

1. **Prevent.** Tools return results in pages with a total count, never full dumps, so no single tool result can flood a run.
2. **Trim optional inputs** in the fixed order shown below. Must-have inputs are never cut.
3. **Split the job** into smaller runs, then merge the results in one final run.
4. **Summarise long history** into a stored, versioned summary that cites the messages it replaces. This applies to lead threads only.
5. **Still too big? Stop and hand it to a person.** A run that failed is never retried with the same input.

| Agent | Never cut | Cut first, in order | Split by | If still too big |
|---|---|---|---|---|
| Buyer Brain | The section's current version; the passage under review | Lowest-ranked passages (they move to the next batch) | Source batches; long pages by heading | Founder told the source is too large; no fact is proposed from it |
| Analyst | Metric contract; query ID; result totals | Detail rows beyond the top rows | Segment, then one merge run | Raises a data issue, not a finding |
| Orchestrator | Offer menu; shortlisted findings with measurability | Older lessons, then lower-ranked findings | Shortlist round, then a decision round | No mission is picked; the founder is flagged |
| Lead Follow-up | The lead's row; the latest reply | Older events; older replies (replaced by the stored thread summary) | | The lead is handed to its owner |
| Messenger | Template; evidence card; cited facts | Facts and proof the template step doesn't cite | | No draft; the account skips this step |
| Critic | Draft; claim ledger; evidence card; rulebook | Brand-guide example emails (the rules stay) | | No verdict; the draft goes to a person, never Pass |

**Cut-off output:** if a model reply stops at its output limit, the reply is thrown away and never committed. The run is retried once; if it is cut off again, it stops and goes to a person.

**Tuning:** budgets are Fleqi-team settings, versioned and changed by pull request. If an agent needs trimming, splitting or a stop in more than 1 in 20 runs, its budget is reviewed using the `llm_calls` data.

### Code services

| Service | Job | Runs on |
|---|---|---|
| Data Pipeline | Holds credentials; syncs, cleans and matches data | Workers; AWS KMS for every connector secret |
| Internal MCP server | Gives each agent only its own tools; checks the run token; logs every call | A Worker |
| Workflow Engine | Starts every run; timers, retries, handoffs; mints run tokens | Workflows, Cron Triggers (Premium schedules), one Durable Object per customer |
| Policy Engine | Caps, suppression, exclusions, approvals, Autopilot rules, auto-pause | Workers |
| Send Service | Live re-check, then send; takes in replies; sends approval emails | Amazon SES; the send queue sits in the customer's Durable Object |
| Measurement | Measurability check, holdout split, labels, forecast scoring | Workers + Postgres |

**Rest of the stack:** Next.js and Tailwind on Workers; PlanetScale Postgres via Hyperdrive with row-level security; the Anthropic API with caching and Batch through AI Gateway (same-model retries only, never a model switch); Sentry, the 100-draft quality test in CI and the cost tables.

### Memory: the 8 shared stores

No agent keeps private memory. Each run works in scratch space, then commits its results to a store.

| Store | Holds | Writer | Readers |
|---|---|---|---|
| Fleqi warehouse | Synced, cleaned tool data | Data Pipeline | Analyst (saved SQL only), Lead Follow-up, Measurement |
| Brain store | Profile, facts, trust facts, proof, objection map, offer menu, metric contract, brand guide | Buyer Brain | All agents |
| Diagnostics | Findings, query IDs, evidence cards, value numbers | Analyst | Orchestrator, Messenger, Critic |
| Missions + Library | Mission cards, forecasts, lessons, calibration | Orchestrator; code writes `status` only | All agents, founder |
| Follow-up ledger | Lead plans, steps, reply categories, outcomes, objection tags, owner tasks | Lead Follow-up; code writes timers only | Orchestrator (totals), Messenger (briefs), Brain (tags), founder |
| Templates + drafts | Templates with their mode (Ask/Autopilot), drafts, claim ledgers, briefs | Messenger; code writes the mode only | Critic, founder |
| Verdict log | Pass, Revise or Block, with the rule named | Critic | Orchestrator (totals), founder |
| Results + audit log | Holdout assignments, approvals, sends, suppression events, labels, forecast outcomes, every tool and model call | Code only, append-only | Agents see totals only; founder sees everything |

**Workspace settings** (everything in §2's settings table, plus the Critic's rulebook) live in platform tables. Only the web app writes them. They are not agent memory.

**Retention:** every version, ledger change and verdict is kept. Deleting the workspace deletes everything. For what happens when a tool is disconnected, see A-3.

### Tools (internal MCP server)

| Agent | Read | Write |
|---|---|---|
| Buyer Brain | search_sources (including ledger tags) | propose_fact, request_confirmation, add_proof_item, tag_text, commit_version |
| Analyst | run_saved_query | propose_query, write_finding, write_evidence_card, write_value_numbers\*, raise_data_issue |
| Orchestrator | get_ranked_findings, get_measurability\*, get_library, get_offer_menu, get_mission_result, get_mission_status\*, get_ledger_totals\*, get_verdict_totals\* | create_mission_card, write_library_entry, flag_mission\* |
| Lead Follow-up | get_lead, read_reply, get_offer_menu, get_blockers\* | update_ledger, schedule_step, create_owner_task, set_outcome, tag_for_brain |
| Messenger | get_evidence_card, get_facts, get_template | write_template\*, write_free_line, write_claim_ledger, create_brief, create_pack, draft_answer |
| Critic | get_draft, get_claim_ledger, get_evidence_card, get_policy | submit_verdict |

\* = added to cover duties the source files gave no tool. In total: 44 tool names, 46 grants.

- `get_lead` never returns holdout accounts.
- The totals tools return totals only.

---

## 4. The flow

### Setup: once per workspace

| Step | Who | What happens | Stops if | MVP |
|---|---|---|---|---|
| S1 Sign up | Platform | Verify the work email by magic link. Create the workspace ID and stamp it on every record. The person signing up becomes Owner. | Email not verified | Yes |
| S2 Onboard | Platform, Buyer Brain | Founder enters profile, product, segment, customers, goal and sender. The Brain reads the site; those facts are saved as *inferred*. | | Yes |
| S3 Connect | Data Pipeline | Read-only OAuth or API key per tool. The sending subdomain needs SPF, DKIM, DMARC, MX and a postal address. | Connection test fails; an unverified domain blocks sending only | Sample data; SES sandbox with test addresses |
| S4 Sync and match | Data Pipeline | Backfill 90 days (billing 180). Raw → normalised → resolved → verified. People match by email and accounts by domain; free-mail users become one-person accounts. | Match rate under 80% | Yes |
| S5 Metric contract | Buyer Brain | Drafts activated (per segment), paid and retained paid, with field mappings | | Yes |
| S6 Build the Brain | Buyer Brain: 5 builders, 1 committer | Facts; trust facts (each with a source document); proof (each with written permission); objection map; company settings | | Product, pricing, segments |
| S7 Check 1 | Founder | Confirms the metric contract, facts and trust facts. Baselines are frozen. Rejected facts stay *inferred* and are never used in an email. | Nothing confirmed | Yes |

### Mission loop: repeats for every mission

| Step | Who | What happens | Stops if | MVP |
|---|---|---|---|---|
| S8 Diagnose | Analyst, one run per diagnostic | Saved SQL (C01–C14); explanations with query IDs; aha search; value numbers | Data stale or under 80% matched (raises a data issue instead); a number with no query ID | One diagnostic: activation drop-off |
| S9 Rank and measure | Analyst, code, Measurement | Merge findings sharing 50% or more of accounts. Priority = impact × confidence × urgency. Add each finding's provable lift and runs needed. | | Rank by impact |
| S10 Select | Orchestrator | Picks one mission and its type; writes the card and forecast; says why if it skips the top finding. Code validates the card. | Invalid card goes back with the failed rule | Execute only |
| S11 Check 2 | Founder | Locks metric, target, windows, segment, holdout share and forecast | Rejected: the reason is saved and selection runs again | Yes |
| S12 Find accounts | Code | Applies segment, exclusions, suppression and the relationship rule. Scores and tiers A–D; sets the conversion state; picks one contact per account (the most recently active user). | | Yes |
| S13 Split, then plan | Measurement, then Lead Follow-up | Seeded account-level split (default 20% holdout); holdout accounts vanish from agent tools. Lead Follow-up then plans treatment accounts only. | | Yes |
| S14 Template | Messenger, Critic, founder | Fixed text, typed slots, one free line. The Critic reviews it and a person approves it. Every template starts in Ask mode. | Critic blocks | One template |
| S15 Draft | Code, then Messenger | Code fills the slots; the Messenger writes the free line and claim ledger (Batch API) | | Yes |
| S16 Gate | Policy Engine, then Critic | Policy checks, then Pass, Revise (at most twice) or Block. Still Revise after two revisions counts as Block. | Policy fails; Block | Yes |
| S17 Approve | Owner or Admin, or Autopilot | **Ask:** an approval email goes out and each exact email is approved on the review page (expires in 48 h). **Autopilot:** eligible drafts skip this step (§2); everything else is asked. | No approval | Ask only |
| S18 Send | Send Service | Live re-check: approval or Autopilot eligibility, suppression, caps, ledger, latest reply, mission not paused. Sent in the recipient's business hours. | Any check fails | Test inboxes |
| S19 Replies and events | Send Service, Lead Follow-up | Code suppresses bounces, complaints and unsubscribes. Each reply is sorted into 1 of 9 categories, then gets an outcome or is handed to a person. Questions go to the Messenger (draft answers are always asked). | Auto-pause limit reached | Simulated replies (optional) |
| S20 Measure | Measurement | End of the play window: lift against holdout → **provisional** label and forecast outcome. 30 days after first charge: retention → **final** label. | | Simulated, labelled data |
| S21 Learn | Orchestrator, Buyer Brain | Lesson and calibration go to the Library; new Brain version. The next Execute mission may start after the provisional label (paid accounts can't re-enter a free-to-paid mission). | | Provisional lesson |

### Hot leads (Premium)

A hand-raise (a free user hits a limit, or a reply is sorted as a hand-raise) skips the mission cycle.

- **If the account is not in a running mission's holdout:**
  1. The lead becomes A tier.
  2. Its owner is alerted at once with a Messenger brief.
  3. A fallback email is built from the workspace's fallback template.
  4. If the owner hasn't acted within one business hour:
     - **Autopilot:** the email sends.
     - **Ask:** it waits for approval (the approval email goes out at once).
- **If the account is in the holdout:** nothing from Fleqi (optional alert: A-2).
- **On Pro:** hot leads appear at the next app open.

MVP: later.

### Mission types

| Type | What it is | Runs | Closes | Counts as extra paid accounts? |
|---|---|---|---|---|
| Execute | An email play | S12–S21 | Final label | Yes, if Attributed |
| Advise | A change for the team to make | Becomes a team task; no emails | Before/after result after one play window; best label Directional | Never |
| Instrument | Missing tracking | Becomes a team task | When the event starts arriving | Never |

One Execute mission at a time per workspace. Advise and Instrument may run alongside it: they touch no accounts, and anything they change hits both groups equally. MVP: Execute only.

### What starts each run

On **Premium** these triggers fire as they happen. On **Pro**, every agent trigger waits for the next app open; code triggers always fire.

| Trigger | Run |
|---|---|
| Data refresh schedule; webhooks | Data Pipeline (code) |
| Unsubscribe, bounce, complaint, inbound reply, approved send due | Safety code: always, every plan |
| Nightly; new notes, tickets, calls or replies; a fact edited | Buyer Brain |
| Daily after the refresh; a mission needs numbers | Analyst |
| Daily after the Analyst; weekly review; a result labelled; a failed or stalled run | Orchestrator |
| Hourly ledger check; hand-raise; reply; payment; booked meeting | Lead Follow-up |
| Draft step due; brief or answer requested | Messenger |
| Every template, draft and revision | Critic |

A catch-up job runs any missed run. The Batch API takes the nightly and daily runs and bulk drafts; hot leads, replies and briefs always run in real time.

---

## 5. Missions and measurement

### The mission card

**Fields:** type, hypothesis, conversion state, play, offer (optional), metric, target, play window, retention check (30 days after first charge), segment, credit budget, holdout share (10–50%), **forecast** (locked at S11), **provable lift**, **runs needed**, skip reason, and status (written by code).

**Validation (code, at S10):**

1. All fields are present.
2. The metric is in the confirmed metric contract.
3. The play exists, the offer is on the menu, and the budget is within its cap.
4. Holdout share is between 10% and 50%.
5. Every fact used is confirmed.
6. The forecast midpoint is at least the provable lift, or more than one run is planned, or the card is marked *Directional by design*.
7. No other Execute mission is running or waiting for its provisional label.

**Statuses:**

- **Execute:** proposed → invalid / rejected / confirmed → preparing → awaiting approval → running ⇄ paused → measuring → provisional → final.
- **Advise and Instrument:** proposed → rejected / confirmed → in progress → closed.

**Priority = impact × confidence × urgency:**

- **Impact** = accounts in the finding × the paid-rate gap it shows.
- **Confidence** = (forecast hits + 1) ÷ (scored missions of that play type + 2). It starts at 0.5 and never reaches 0 or 1.
- **Urgency** = 1 + the share of accounts whose trial or free period ends inside the play window.

MVP: impact only.

### Formulas

```
Extra paid accounts = (p_t − p_h) × N_t
SE                  = √( p_t(1 − p_t)/N_t + p_h(1 − p_h)/N_h )
95% interval        = (p_t − p_h ± 1.96 × SE) × N_t
Provable lift       = (1.96 + 0.84) × √( p0(1 − p0) × (1/N_t + 1/N_h) )
Runs needed         = ⌈ (provable lift ÷ forecast midpoint)² ⌉
```

- `p` is the paid rate in the play window for treatment (`t`) and holdout (`h`).
- `p0` is the segment's paid rate over the last 90 days.
- 0.84 gives 80% power.
- Counting is by intention to treat.

Example: 1,000 accounts with a 20% holdout and p0 = 18% can prove 8.5 points. A 3-point lift needs about 8,000 accounts, or 9 runs.

### Labels

| Label | Rule |
|---|---|
| Attributed | Interval above zero, and no guardrail broke |
| Directional | Point estimate above zero, but the interval includes zero or a guardrail broke |
| Negative | Interval entirely below zero |
| Inconclusive | Anything else, or the outcome data was lost |

**Timing:**

- **Provisional label** at the end of the play window.
- **Final label** after the retention check; treatment must be no worse on retained paid.
- **Month 3** (AI products): reported only.

**Forecast and pooling:**

- **Forecast hit** = the measured lift falls inside the forecast range.
- **Pooling:** runs of the same play, segment, metric and windows are pooled by adding counts. Each run gets a fresh split, and an account joins only one run per play.

**Also reported:** revenue added (only when Attributed, otherwise "influenced"), cost per extra paid account, paid after a touch (context only), lead follow-up health (operations, never a conversion claim) and a running total with a combined interval.

---

## 6. Safety

**Five gates every email passes:**

1. Policy Engine
2. Critic
3. Approval (exact email or Autopilot eligibility)
4. Live re-check
5. Auto-pause watch

Any gate can stop an email; none can send one alone.

**Auto-pause:** a running mission pauses on any of these:

- bounces over 3%;
- unsubscribes over 2%;
- negative replies over 5%;
- a second spam complaint;
- any false claim.

The founder can tighten these limits, never loosen them. Only an Owner or Admin can resume, and a pause also drops that mission's templates back to Ask.

**False claims** are caught two ways:

- a reply sorted as "says something is wrong" pauses the mission for review;
- when a confirmed fact is edited or withdrawn, code finds every draft and sent email citing it, pauses the mission and voids the unsent drafts.

**Offers:** Fleqi never changes billing.

1. Lead Follow-up creates an owner task, for example "add 500 credits to X".
2. The company applies it in its own billing tool.
3. The billing sync confirms it.

Offer emails are always asked.

**Failures:**

| What fails | Response |
|---|---|
| Match rate under 80% | Setup blocked |
| Stale data (over 12 h for events and usage; over 48 h for CRM, billing, support) | Data issue raised; sending steps stop |
| Tool disconnected | Sync stops; dependent missions pause (A-3) |
| Any step fails | Fails closed; the Orchestrator flags the founder |
| A run would go over its budget | Trim, split or summarise; if must-haves still don't fit, it goes to a person (§3) |
| Monthly AI budget reached | Agents pause; safety code continues; Owner emailed |
| Model call fails | Same-model retry; then fails closed. The Critic is never replaced by another model |
| Approval expires | The draft re-runs S16, then goes back to the inbox |
| Live re-check fails | Not sent; logged |
| Lead with no next step | Escalated to its owner (Premium hourly check; Pro at app open) |

**Rejections:** a rejected fact stays *inferred*; a rejected mission saves its reason and selection runs again; a rejected template is redrafted (two-revision limit); a rejected email isn't sent and the account skips that step.

---

## 7. MVP

One Execute mission, one play, one diagnostic, labelled sample data. **Ask mode only**, because RM §6 makes approval mandatory in the demo. Sends go to test inboxes. The demo also shows the approval email and the settings screen.

| RM MVP step | Flow steps | Shows |
|---|---|---|
| 1. Connect data | S1–S4 | Sample data loaded; match rate |
| 2. Understand | S5–S7 | Product, pricing, segments confirmed |
| 3. Diagnose | S8–S9 | Activation drop-off with query IDs |
| 4. Recommend | S9–S11 | Mission, provable lift, forecast |
| 5. Select leads | S12–S13 | Tiers and holdout split |
| 6. Draft | S14–S15 | One template; personalised drafts |
| 7. Review and approve | S16–S17 | Critic verdicts; approval email and review page |
| 8. Measure | S20–S21 | Treatment vs holdout; observed vs causal; promised vs delivered |

- **MVP play, Activation nudge:** users who signed up but haven't activated get one email pointing to their next step, using their own usage. No offer.
- **Default catalogs** (replace them if the full source document has its own):
  - **Reply categories:** hand-raise, question, objection, not now, not interested, wrong person, out of office, unsubscribe request, says something is wrong.
  - **Conversion states:** new, activated but not paying, at a free limit, trial ending, gone quiet.
  - **Brain sections:** facts, trust facts, proof, objections, company settings.
  - **Diagnostics:** C01–C14 must come from the full source document. Don't invent them; new SQL is reviewed as a pull request.

---

## 8. Decisions and validation

### What a founder review changed in this version

| Flaw | Fix |
|---|---|
| Approving every email made Premium pointless and turns approvals into a rubber stamp | Autopilot with a trust ramp, an "always ask" list and digest samples |
| "Pro runs only with the browser open" would have stopped unsubscribe handling | Only agents depend on the plan; safety code always runs |
| Mail scanners trigger one-click approval links | Review page plus a signed-in click; same for sign-in links |
| Autopilot with a same-model Critic has no independent check | Stronger same-provider model, separate prompt and restricted evidence required before Autopilot (HD-06/DL-010; former A-1 superseded); Ask mode doesn't need it |
| 24/7 agents had no cost ceiling | Monthly AI budget per plan |
| Hot leads at night waited for a human click | Fallback template can run on Autopilot |
| A hijacked Admin account could switch on mass sending | Raising autonomy: Owner only, fresh sign-in; lowering is instant |
| A send burst from a new subdomain hurts deliverability | Per-contact caps and auto-pause; no daily Autopilot limit, by your choice |

### New decisions in this version

| ID | Decision | Status |
|---|---|---|
| N-01 | Pro runs agents only in-session (catch-up on open); Premium runs them 24/7; code services run on every plan | DECIDED |
| N-02 | Two sending modes, Ask and Autopilot; Autopilot on Premium only; approval requests by email | DECIDED |
| N-03 | Trust ramp: 20 unchanged approvals per template | CONFIRM |
| N-04 | "Always ask" categories (§2) | CONFIRM |
| N-05 | No daily Autopilot limit; 5 sampled sent emails in the daily digest | DECIDED |
| N-06 | Approval and sign-in by review page plus click; magic-link sign-in through SES; fresh sign-in = within 10 minutes | CONFIRM |
| N-07 | Settings access rules (§2) | CONFIRM |
| N-08 | Monthly AI budget per plan (the amount is your pricing call) | CONFIRM |
| N-09 | MVP stays in Ask mode (RM §6) | FIXED |
| N-10 | Over-budget runs: prevent, trim, split, summarise, then hand to a person. This refines BPF §6: a run still never drops context silently, but no longer stops at the first overflow | CONFIRM |

### Approve before building

- **A-1. [SUPERSEDED by HD-06/DL-010] A second model provider for the Critic.** Independence is now a stronger same-provider model in a fresh context with a separate prompt and restricted evidence; no different model family is required. The former second-provider upgrade is no longer a precondition for Autopilot.
- **A-2. Optional: a code-only owner alert for holdout hand-raises.** This amends BPF §8. Until then, holdout hand-raises get nothing.
- **A-3. Keep synced data frozen after a tool is disconnected**, so missions already running can still be measured. Until then, the data is removed and affected missions close as Inconclusive.

### Decisions log: the 46 items from the audit

| ID | Problem → fix | Status |
|---|---|---|
| C-01 | Critic on the Messenger's model → second provider (A-1) → SUPERSEDED by HD-06/DL-010: stronger same-provider model, separate prompt, restricted evidence | SUPERSEDED |
| C-02 | Planning happened before the split → code tiers (S12), split, then plan (S13) | FIXED |
| C-03 | Hot lead inside the holdout → nothing from Fleqi (BPF §8); optional A-2 | FIXED |
| C-04 | Fallback email unapproved → Ask: approved first; Autopilot: an approved fallback template | CONFIRM |
| C-05 | No "strongest" model → Sonnet 5.5, per TT | CONFIRM |
| C-06 | Lead scores by code or Haiku → code | CONFIRM |
| C-07 | Reply model → Sonnet 5.5 | CONFIRM |
| C-08 | One or many missions → one Execute at a time; Advise and Instrument may overlap | CONFIRM |
| C-09 | Duties with no tool → 8 tools added (§3) | CONFIRM |
| C-10 | "Policy Store" missing → workspace settings tables | CONFIRM |
| C-11 | Disconnect vs replay → A-3 | APPROVE |
| C-12 | Dashboard priority → basic in the MVP | FIXED |
| C-13 | Two writers in one store → one writer per field | FIXED |
| C-14 | Founder touchpoints undercounted → §2 and §4 | FIXED |
| C-15 | Domain check order → setup (S3) | FIXED |
| C-16 | Digest cadence → daily for actions, weekly for results | CONFIRM |
| C-17 | Auto-pause limits → BPF defaults; tighten only | CONFIRM |
| C-18 | Brain search → Postgres full-text | FIXED |
| C-19 | MCP placement → a Worker | CONFIRM |
| C-20 | Alert channels → email always; Slack if connected | CONFIRM |
| C-21 | Langfuse in two roles → kept apart | FIXED |
| C-22 | Mixed terminology → mission/play; company vs run workspace | FIXED |
| C-23 | PDF figures garbled → $72 ($78), $29–$199, $66–$499; re-export | FIXED |
| U-01 | Who applies offers → the company, through an owner task | CONFIRM |
| U-02 | Free-mail users → one-person accounts | CONFIRM |
| U-03 | When a mission ends → provisional label, then final | CONFIRM |
| U-04 | Advise and Instrument flow → §4 | CONFIRM |
| U-05 | After two revisions → Block | CONFIRM |
| U-06 | Records with no home → §3 | CONFIRM |
| U-07 | Holdout scope and pooling → §5 | CONFIRM |
| U-08 | Which contact → the most recently active user | CONFIRM |
| U-09 | Missing catalogs → §7 defaults | CONFIRM |
| U-10 | Missing rules → §5 | CONFIRM |
| U-11 | Limits and rejections → §6 | CONFIRM |
| U-12 | Plan tiers → Pro and Premium (§2); Free undefined | CONFIRM |
| U-13 | CRM write-back → off in the MVP | CONFIRM |
| U-14 | Connector build → in-house for the four TT tools | CONFIRM |
| U-15 | Usage source → analytics events; Stripe meters | CONFIRM |
| U-16 | Gateway fallbacks → same-model retry only | CONFIRM |
| U-17 | Runtime placement → §3 | CONFIRM |
| U-18 | Batch API use → §4 | CONFIRM |
| U-19 | Add-later triggers → when a need appears (HA, Langfuse, ClickHouse, dedicated IP, SOC 2, DBOS) | CONFIRM |
| U-20 | KMS scope → every connector secret | CONFIRM |
| U-21 | Roles → Owner and Admin, with §2 access rules | CONFIRM |
| U-22 | Does the MVP send? → to test inboxes, Ask only | CONFIRM |
| U-23 | Connectors with no reader → enrichment feeds fit; AI observability feeds the Analyst; both later | CONFIRM |

Settings for the approved idea (CONFIRM): 80% power and a 95% interval; a 90-day baseline; a hit means the lift lands inside the forecast range; Confidence = (hits + 1) ÷ (missions + 2).

### Validation

Every fix was checked against the source files, the rules in §1 and the other fixes.

- **Autopilot can't** reach the holdout (never enrolled), skip caps or suppression (S18 unchanged), run without an independent Critic (stronger same-provider model under HD-06/DL-010; former A-1 superseded), or skip a person on money, trust or conversation emails ("always ask").
- **Pro can't** miss an unsubscribe (safety code runs on every plan), and **a mail scanner can't** approve anything (signed-in click required).
- **Numbers reproduce:** +24 (−24 to +72) and +120 (+12 to +228); 8.5 points and 9 runs; 44 tools and 46 grants; every BPF threshold unchanged.
- **File checks:** 46 items logged once, 21 steps each with an MVP entry, every table row matches its header.
