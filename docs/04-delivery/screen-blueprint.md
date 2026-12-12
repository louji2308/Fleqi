# Fleqi screen blueprint (as built)

**Status:** factual inventory of the app at revision `17d0427` (2026-12-08), not a design proposal.
**Scope:** every route, every rendered element, every control, what a click actually does, which server command runs, what changes, where it navigates, and how it fails.
**Source of truth:** the code below, not the older workflow docs. Where the copy claims something the code does not do, the gap is listed in [§17](#17-honest-gaps-in-the-current-build).

| Layer | File |
|---|---|
| Routes | `apps/web/src/router.tsx` |
| Shell / navigation | `apps/web/src/app-shell.tsx` |
| Screen frame | `apps/web/src/components/screen.tsx` |
| Screens | `apps/web/src/screens/{today,setup,knowledge,findings,missions,leads,approvals,check3,settings,results}.tsx` |
| Overlays | `apps/web/src/components/receipt-drawer.tsx`, `packages/ui/src/dialog.tsx` |
| UI primitives | `packages/ui/src/{primitives,metric,dialog}.tsx` |
| Browser data seam | `apps/web/src/data/{client,workspace}.tsx` |
| Read model | `packages/workspace/src/{contract,view}.ts` |
| Commands | `packages/workspace/src/commands.ts` |
| HTTP API | `apps/api/src/app.ts` |

---

## 1. Shape of the app

- **10 screens** on 10 hash routes (`#/…`). One persistent shell, no nested routes, no modals-as-routes, no login screen, no custom 404 screen.
- **5 overlays**: 4 drawers and 1 confirm sheet (all rendered by the screen that owns them).
- **11 commands** in the browser client; **10 are exposed as UI controls**. Every product mutation goes through the API; the SPA never computes a business number and never writes local product state.
- The read model is fetched once by the provider, then replaced whole after every accepted command, and re-fetched when the server's SSE revision is higher than the local one.
- Sample-derived **numbers** carry the persistent page header badge and per-value badges. The header is on every screen.

### Route table

| # | Route | Screen component | Nav label | Screen `h1` |
|---|---|---|---|---|
| 1 | `#/` | `TodayScreen` | Today | Today |
| 2 | `#/setup` | `SetupScreen` | Setup | Setup |
| 3 | `#/knowledge` | `KnowledgeScreen` | Knowledge | Knowledge |
| 4 | `#/findings` | `FindingsScreen` | Findings | Findings |
| 5 | `#/missions` | `MissionsScreen` | Mission | Mission |
| 6 | `#/leads` | `LeadsScreen` | Leads | Leads |
| 7 | `#/approvals` | `ApprovalsScreen` | Draft review | Draft review |
| 8 | `#/check3` | `Check3Screen` | Approve email | Approve the exact email |
| 9 | `#/settings` | `SettingsScreen` | Settings | Settings |
| 10 | `#/results` | `ResultsScreen` | Results | Results |

Hash history is deliberate (`createHashHistory`), so navigation never leaves the page. The root route is the shell; all 10 screens are its children.

---

## 2. Global shell (present on all screens)

| Element | Content | Behaviour |
|---|---|---|
| Sidebar brand | `Fleqi` | Static text |
| Sidebar subtitle | `Kestrel • sample workspace • rev {revision}` | Revision updates after every accepted command |
| Nav (`aria-label="Screens"`) | The 10 labels above, fixed order | TanStack `<Link>`; `#/` only highlights when exact; active item gets accent background, accent text, bold |
| Main column | Renders the active screen | Max width 1120 px, padded |

### Screen frame (every screen)

| Element | Content | Notes |
|---|---|---|
| Simulated header | Badge `Simulated` + “Simulated data: Kestrel and Priya are fictional, and every number comes from the versioned sample fixture. No customer data is shown.” | `role="note"`, always rendered, not dismissible |
| `h1` | Screen title | |
| Lede | Per-screen sentence (listed per screen) | Optional |
| As-of clock | `Frozen as-of {YYYY-MM-DD HH:mm UTC}` from `workspace.asOf` | Rewrites the ISO string; it is the fixture's as-of, not the browser clock |
| Actions slot | Right of the clock | Per-screen badge only (see each screen) |

### Provider states (before any screen renders)

| Condition | Rendered |
|---|---|
| No view yet, no fatal error | `Loading the workspace…` |
| Fetch failed | `Couldn’t load the workspace` + `Retry` button + fatal message |
| Empty server store | Client auto-calls `POST /v1/workspace/load`, then renders; there is no user-facing “Load sample” button |
| Ready | The shell + active screen |

`Retry` calls `refresh()` → `GET /v1/workspace` (or the auto-load path). The provider subscribes to `GET /v1/events` (SSE); if a frame carries a revision greater than the local one it re-fetches the whole view.

### Command feedback model

- `run(command)` sets `pending = command.type`, clears the previous error, POSTs/PATCHes, then either replaces the view (success) or stores a typed error (failure).
- `pending` is global: any control that checks `pending !== null` disables while *any* command is in flight.
- Errors render as an inline `Callout tone="danger"` **on the screen that issued the command** (Setup, Knowledge, Mission, Approve email, Results). Findings, Leads, Draft review, Today and Settings have no command controls and no error slot.
- `clearError()` exists in the context but no screen calls it. An error therefore stays visible until the next command starts or that screen stops rendering it (navigation does **not** clear it).
- The optimistic path does not exist: the UI waits for the server response.

---

## 3. State model the screens read

### Mission status

`proposed → confirmed → (running) → closed`, or `proposed → declined`. The current build never writes `running`; it is only a rendering branch.

### Approval state

`queued → approved → sent`, or `queued → revoked → approved` (second intent), or `queued/approved → expired` on a refused command.

### Capability flags (computed server-side, rendered as enable/disable)

| Flag | Server rule | Where used |
|---|---|---|
| `canReset` | always true in the current build | Setup |
| `canFreezeBaseline` | baseline not frozen, every fact decided, ≥ 1 confirmed | Knowledge |
| `canConfirmMission` | latest mission `proposed` and baseline frozen | Mission |
| `canDeclineMission` | latest mission `proposed` | Mission |
| `canApprove` | a mission exists, not `declined`, and it has an approval row | Approve email |
| `canAdvance` | latest mission `confirmed` or `running` | Results |
| `canUndo` | current approval `queued` and zero touches | Approve email |
| `canSecondIntent` | current approval `revoked` | Approve email |
| `canLoadSample` | always false | unused |

### Seed state (what the founder sees on first boot, revision 0)

| Area | Value |
|---|---|
| Workspace | `Kestrel`, founder `Priya`, plan `Pro • sample plan`, as-of `2026-12-05T09:00:00.000Z`, baseline unfrozen |
| Sources | CRM accounts 1,240 @ 98.2%; Product usage events 1,973 @ 91.4% (**weakest**); Billing invoices 310 @ 99.7%; gate 90% |
| Facts | 2 `proposed` (activation definition, 14-day trial), 1 `rejected` (price, rejected source) |
| Finding | eligible **800**, activated **168**, rate **21.0%**, window `2026-10-06 → 2026-11-05 (30 days)`, `q-activation-v1`, `metric-contract-v1` |
| Current mission | `proposed`, goal “Nudge invited solo accounts to open their first project dashboard.”, segment “Solo-seat trial accounts stalled at the first project step for 5+ days”, forecast +6.0%, detectable +5.5%, window `next 14 days` |
| Assignment (Leads) | **empty** — latest mission is only proposed; holdout check shows share 20%, 0/0/0 |
| Draft | One draft for the current mission, recipient `founder.0002@kestrel.example`, subject “A quicker first project”, verdict `pass`, presenter revision shown |
| Approval | `queued`, issued one hour before the seeding clock, expires 48 h after issue, sender “SES sandbox • verified test inbox” |
| Settings | Ask mode, worker `worker heartbeat ok • simulated`, 12 policy rows |
| Results | **Prior closed mission** is rendered: window `2026-11-21 → 2026-12-05`, control 117 / treatment 117, paid 4 / 7, estimate **+6** (`−7 → +19`), label “Directional • not proven”, post-touch **7** |

The seed deliberately contains a prior closed mission, so Results is populated at boot even though Leads is empty and the current mission has not been confirmed.

---

## 4. Screen 1 — Today

**Lede:** “Where do new trial teams stall? Kestrel is a fictional AI startup.”
**Actions:** none.

| Element | Content / source | Condition |
|---|---|---|
| Card “The founder's decision” | Subtitle “Priya decides which stalled trial team to nudge first.” + paragraph “Fleqi helps AI-startup founders find where trial teams stall and choose a follow-up worth testing.” | always |
| → `Open sample workspace` (primary anchor) | `href="#/setup"` | always |
| → `See the diagnosis` (anchor) | `href="#/findings"` | always |
| Card “Mission” + status badge | Badge text = `mission.status` (`proposed` warn, `declined` danger, other ok) | always |
| Mission goal paragraph | `mission.goal` or “No mission has been proposed yet.” | always |
| Mission subline | If `proposed`: “The contract is waiting on the fact review and the mission.” Else: `Revision {revision} • segment {sum of assigned arms} accounts assigned.` | always |
| → `Review facts` (anchor) | `href="#/knowledge"` | always |
| → `Review mission` (anchor) | `href="#/missions"` | always |
| Card “Review evidence” | Subtitle “Provenance, cost, limits and entry cards tied to this revision.” | always |
| Provenance row | `Fixture {fixtureId} • sample site • frozen as-of {asOf} • revision {revision}` | always; “sample site” is hardcoded |
| Contract row | `View {viewVersion} • domain {domainContractVersion}` | always |
| Cost row | “Unknown for this sample revision (no run cost recorded here).” | static |
| Limits row | `Ask mode • send caps {1} / {3} • approval expiry {48} • simulated data only.` (values read from the policy rows by label) | always |
| Entry row | “Unknown (entry provenance is not yet verified).” | static |

**Clicks:** only hash navigation. No command, no state change.
**Empty state:** none; the provider guarantees a view.

---

## 5. Screen 2 — Setup

**Lede:** “These sample records connect signups, usage and later payments.”

| Element | Content / source | Condition |
|---|---|---|
| Card “Workspace sources” | Subtitle `Frozen as-of {workspace.asOf}. The fixture is versioned; importing it twice must produce the same counts.` | always |
| Card action → `Review extracted facts` (anchor) | `href="#/knowledge"` | always |
| Data table (caption “Loaded sample sources with row counts and match rates”) | Columns: Source, Rows, Match rate, As-of. One row per source; label + `Weakest source` badge when flagged; rows and match rate wrapped in the per-value `Simulated` badge; as-of is raw ISO | always |
| Match-gate callout | If weakest `matchRate < matchGate` → warn: “**Match rate below the {gate} gate** for {label} ({rate}). Review the failing mapping before continuing.” Otherwise ok: “Weakest source {label} is at {rate}, above the {gate} gate. Overall match is limited by this source.” | always (seed is above gate) |
| Error callout | Typed command error | only after a failed command |
| → `Review extracted facts` (primary anchor) | `href="#/knowledge"` | always |
| `Reset workspace` / `Resetting…` (danger button) | Disabled when any command is pending or `canReset` false | always (capability true) |
| Small print | “Reset deletes the sample rows and reseeds the same versioned fixture. The revision advances, so every receipt from the previous run stays traceable to its own revision.” | always |

**Click: `Reset workspace`**
1. Sends `resetWorkspace`.
2. `POST /v1/workspace/reset`.
3. Server deletes every product row, reseeds the deterministic fixture anchored at the server clock, bumps the revision once.
4. Response is the new view; the SPA replaces it. Every screen now shows the fresh seed; the approval window is live again relative to the boot clock.

**Failure:** server error is shown in the inline callout. No partial reset is possible (one transaction).

---

## 6. Screen 3 — Knowledge

**Lede:** “Confirm what Fleqi believes before the diagnosis runs.”
**Top actions:** none.

### One card per fact (3 cards)

| Element | Content / source | Condition |
|---|---|---|
| Card title | `fact.statement` | always |
| Card subtitle | `Source: {fact.sourceLabel}` | always |
| Status badge | `confirmed` ok, `rejected` danger, `proposed` warn | always |
| Blockquote | `“{fact.excerpt}”` | always |
| Trust badge | `verified source` ok, `rejected source` danger, `inferred` warn | always |
| Decision line | `Confirmed by Priya (sample) at {updatedAt}` or `Rejected by Priya (sample) at {updatedAt}`, inside `<time>` | only when status ≠ proposed |
| Receipt line | `receipt {receiptId.slice(0,13)}…` in mono | only when a receipt exists |
| Definition list | Activation field, Paid field, Metric version | always |
| Editor | Label “Edit the confirmed statement (the source excerpt does not change)”, textarea rows 3, prefilled with the statement | only while that card is being edited |
| `Save edit` / `Saving…` (primary) | Disabled when any command is pending or `draft.trim().length < 10` | editor |
| `Cancel` | Closes the editor locally | editor |
| `Confirm` (primary) | Disabled when any command is pending or the fact is already `confirmed` | not editing |
| `Edit` | Always enabled; opens the editor and seeds it with the statement | not editing |
| `Reject` | Disabled when any command is pending or the fact is already `rejected` | not editing |

### Baseline card

| Element | Content | Condition |
|---|---|---|
| Warning | If all facts decided: “At least one fact must be confirmed before the baseline can be frozen.” Else: “Every fact must be confirmed or rejected before the baseline can be frozen.” | not frozen and `canFreezeBaseline` false |
| Success | “Baseline frozen at {baselineFrozenAt} with {n} confirmed fact(s). Open the diagnosis.” + link `#/findings` | frozen |
| Error callout | Typed command error | after a failed fact/freeze command |
| `Freeze baseline and run diagnosis` / `Freezing…` (primary) | Disabled when `canFreezeBaseline` false or any command is pending | always rendered |

### Interaction outcomes

| Control | Command → route | Server effect | Screen after success |
|---|---|---|---|
| `Confirm` | `decideFact(confirmed)` → `POST /v1/facts/:id/decision` | `fact.status=confirmed`, `updated_at` set, revision +1 (unless it was already confirmed) | Badge turns ok; decision line appears; freeze capability may become true |
| `Reject` | `decideFact(rejected)` → same route | `fact.status=rejected`, `updated_at`, revision +1 | Badge turns danger |
| `Edit` → `Save edit` | `editFact(statement)` → `PATCH /v1/facts/:id` | statement replaced, **status reset to `proposed`**, revision +1 | Editor closes only after success; fact must be re-confirmed |
| `Cancel` | none | none | Editor closes |
| `Freeze baseline and run diagnosis` | `freezeBaseline` → `POST /v1/baseline/freeze` | requires every fact decided and ≥ 1 confirmed; writes `baseline_frozen_at`; revision +1 | Success callout; button becomes disabled (capability false) |

**Failure paths:** unknown fact (`E_NOT_FOUND`), statement shorter than 10 characters (`E_VALIDATION`), frozen baseline (`E_STATE`), undecided facts at freeze (`E_STATE` with `pendingFacts`), no confirmed fact (`E_STATE`). The error is displayed in the Baseline card, not beside the fact.
**Honest rendering detail:** after the baseline freezes, the per-fact `Edit`/`Reject`/`Confirm` controls are **not** disabled by the UI; the server refuses and the refusal is what appears in the Baseline card.

---

## 7. Screen 4 — Findings

**Lede:** “The diagnosis opens here once the facts are confirmed. No second diagnostic is run from this screen.”
**Top actions:** badge `Diagnosis receipt attached` (info).

| Element | Content / source | Condition |
|---|---|---|
| Card title | `finding.title` → “Activation drop-off” | always |
| Card subtitle | `Stalled step: {finding.stalledStep} • Window {finding.window}` | always |
| Card action → `Inspect proposed mission` (primary anchor) | `href="#/missions"` | always |
| Metric “Eligible trials” | `formatNumber(800)`, simulated badge, tappable value + “Open query receipt” | always |
| Metric “Activated” | `formatNumber(168)`, simulated, opens a derived receipt labelled “Activated trials (numerator)” | always |
| Metric “Activation rate” | `formatPercent(168/800) = 21.0%`, simulated, opens a derived receipt labelled “Activation rate = completions / eligible trials” | always |
| Metric “Metric version” | `metric-contract-v1`, **not** simulated, **no** receipt control | always |
| Query line | mono `q-activation-v1` + `run {finding.runId}` | always |
| Match-gate callout | Danger: “A source mapping is below the match gate. Return to Setup to fix it.” + link `#/setup` | any source below gate (false at seed) |
| Receipt drawer | Opens on any of the first three metrics | state-local |

**Clicks:** all three metric values and their “Open query receipt” links open the same `QueryReceipt` drawer shape. “Inspect proposed mission” navigates. No server command.
**Honest detail:** the “Activated” and “rate” receipts are the single activation receipt with `queryId` and `subject` overridden in the screen; the numerator/denominator and inputs are the activation query's, not a separate numerator-only query.

---

## 8. Screen 5 — Mission

**Lede:** “Review the goal, evidence, forecast and proposed contract. Nothing runs until you confirm.”
**Top actions:** one status badge — `Waiting on you` (warn, proposed), `Declined` (danger), `Running` (info), `Closed` (ok), otherwise `Locked` (ok).

| Element | Content / source | Condition |
|---|---|---|
| Card “Mission trace” | Subtitle “Each field opens the underlying receipt.” | always |
| Trace list | Desired outcome `goal`; Code trigger `trigger` (mono); Allowed tool `tool`; Arguments (redacted) `toolArgs` (mono); Tool result `toolResult` (mono); Why this nudge `reason` | always |
| `Mission activity` | Opens a drawer | always |
| Drawer “Mission activity” | Run `finding.runId` (mono); Agent `conversion_orchestrator`; Step 1 “Read diagnosis receipt (query q-activation-v1)”; Step 2 “Call {tool} • {toolResult}”; Step 3 “Record brain decision receipt and propose the contract”; Stop reason “completed (no autonomous send, no nested agent)” | on open |
| Card “Proposed contract” | Segment; Metric / window; Forecast lift; Detectable lift; Comparison | always |
| Confirmed callout | “Mission confirmed. Inputs are pinned and cannot change after confirmation. The split is {n control • n holdout • n treatment}. Open leads.” + link `#/leads` | status confirmed/running/closed |
| Declined callout | “Mission declined: “{reason}”. No drafts were created.” | status declined |
| Baseline warning | “The fact baseline is not frozen yet. Finish the fact review before confirming this mission.” + link `#/knowledge` | proposed and baseline unfrozen |
| Decline label + textarea | “If you decline, record why (required)”, textarea rows 2 | proposed |
| `Confirm mission` / `Confirming…` (primary) | Disabled when any command is pending or `canConfirmMission` false | proposed |
| `Decline` / `Declining…` | Disabled when any command is pending, reason is blank, or `canDeclineMission` false | proposed |
| Error callout | Typed command error | after a failed command |

**Click: `Confirm mission`**
1. `POST /v1/mission/confirm`.
2. Server requires the latest mission to be `proposed` and the baseline frozen; recomputes the segment, makes the holdout/control/treatment split once, writes assignment rows, sets the mission to `confirmed`, revision +1.
3. View update: top badge `Locked`, confirmed callout with real split, Leads becomes assigned, Draft review and Approve email already had rows and remain, Results gains the “current mission is ready to measure” card once an approval is approved.
4. Navigation: none automatic.

**Click: `Decline`**
1. `POST /v1/mission/decline` with the reason.
2. Server requires `proposed` and reason length 3–500; sets `declined`, saves the reason, revision +1.
3. View update: top badge `Declined`, danger callout, no split, no drafts created by the command.
4. Navigation: none automatic.

**Server refusals:** no mission (`E_NOT_FOUND`); wrong status (`E_STATE`); no frozen baseline (`E_STATE`); segment smaller than 4 (`E_STATE`); blank/short reason (`E_VALIDATION`).

---

## 9. Screen 6 — Leads

**Lede:** “The split already exists before any draft. Only eligible treatment accounts reach the writer.”
**Top actions:** badge `Experiment assigned` (ok) when any arm exists, otherwise `Not assigned yet` (warn).

### When no split exists (seed state)

| Element | Content |
|---|---|
| Card “Assignment pending” | |
| Empty state | Title “No experiment split yet”; hint “Confirm the mission first. Confirmation creates the immutable holdout / control / treatment split.” |
| → `Open the mission` (primary anchor) | `href="#/missions"` |

### When a split exists

| Element | Content / source |
|---|---|
| Card “Assignment” | Subtitle `Allocated {allocatedAt} • immutable receipt {receiptId}` |
| Table (caption “Assigned totals by arm”) | Columns Arm, Assigned (Simulated); rows ordered control, holdout, treatment |
| Small print | “Every randomly assigned account stays in its original arm, even if its email is cancelled. Repeated execution reads this same split.” |
| Card “Treatment lead” | Subtitle “Holdout identities are never listed here.” |
| Definition list | Alias, Tier, Reason (reason includes seat count logic from the lead account) |
| `Check untouched holdout` | Opens drawer |
| → `Open drafts and approvals` (anchor) | `href="#/approvals"` |
| Drawer “Holdout check (aggregate only)” | Holdout share (percent), Holdout assigned, Messages, Tasks; callout `holdoutCheck.note`; small print “No drill-through, search, export or task path returns a holdout identity; the single logged owner lookup is not part of this sample.” |

**Clicks:** drawer open/close and navigation only. No command; Leads cannot mutate the split.
**After `Confirm mission`:** totals come from the real assignment rows (E2E run: 68 holdout / 136 control / 136 treatment; seed prior mission was 58 / 117 / 117).

---

## 10. Screen 7 — Draft review (`#/approvals`)

**Lede (with draft):** “A revised render returns for independent review. No standalone Critic desk exists.”
**Lede (no draft):** “A revised render returns for independent review.”
**Top actions:** badge `Passed` (ok) when the fresh verdict is `pass`, otherwise `Revise` (warn). With a draft that has no presenter revision, there is no fresh verdict, so the badge reads `Revise`.

### No-draft state

| Element | Content |
|---|---|
| Card “No draft yet” | Empty state title “The writer has not produced a draft”; hint “Confirm the mission first. The writer only runs against the treatment arm of a confirmed mission.” |

### Draft state

| Element | Content / source |
|---|---|
| Card “Draft to treatment recipient” | Subtitle `Recipient alias {alias} • treatment arm only • receipt {receiptId}`; Subject; body; footer separated by a top border |
| Card “Claim ledger” | Subtitle “Every claim in the draft resolves to its evidence and query.” Table Columns Claim, Evidence; each evidence cell has a `Simulated` badge and the query ID in mono |
| Card “Current verdict” + decision badge | `pass` ok, `block` danger, `revise` warn. Rows: Rule (mono or —), Offending phrase (quoted or —), Source excerpt, Reviewed at, Independence |
| Independence row (static copy) | “Independent Critic • separate prompt and restricted evidence access. Writer reasoning and earlier drafts are unavailable to the reviewer.” |
| Card “Revision diff (presenter view)” | Subtitle “Visible in the demo view only; the reviewer saw the current draft alone.” Danger block `− {before}`; ok block `+ {after}` |
| Card “Fresh verdict on corrected text” + badge | Rows: Rule, Source excerpt, Reviewed at |
| → `Review exact email` (primary anchor) | Only when the fresh verdict is `pass`; `href="#/check3"` |
| Warning when not passed | “The exact email cannot be reviewed until the fresh verdict is a Pass. A repeated Revise at the bound shows “Blocked • revision limit reached”.” |

**Clicks:** only `Review exact email` (when allowed). No command; the Critic cannot be run from the UI.
**Seed:** the current draft has a `pass` verdict and a revision, so the anchor is visible.

---

## 11. Screen 8 — Approve email (`#/check3`)

**Lede:** “Signed-in review with a second factor. This page shows the exact email and binds the approval to it.”
**Lede (no approval):** “Signed-in review of the exact email.”
**Top actions:** badge `Founder • aal2 verified` (info, static — there is no auth in the build).

### No-approval state

Card “No approval is queued” with empty state “There is nothing to approve” / “Confirm the mission first. A queued draft produces an approval bound to its exact text.”

### Approval state

| Element | Content / source |
|---|---|
| Card “Exact email under review” | Subtitle `Sender: {approval.sender}` |
| Definition list | Recipient alias, Subject, Send window (`issuedAt → expiresAt`), Footer |
| Sub-heading | “MIME-rendered body” (actually a plain `<pre>` of the stored body) |
| `Show full binding hash` / `Hide full binding hash` | Toggles the full hash inline; no command |
| Small print | “The hash binds the canonical MIME (without the Date header), the recipients and the offer terms. Any edit creates a new render, re-runs the Critic and invalidates this approval.” |
| Card “First intent” + state badge | `Approved` ok, `Sent (simulated)` info, `Revoked` danger, `Expired` danger, else `Queued` warn |
| Queued + `canApprove` | Callout “Queued for {alias}. Nothing has been picked up yet, so it can still be undone.” + `Confirm this exact email` (primary) |
| Approved | Ok callout “Approved and bound to the exact email. The sender will only use this intent inside the send window and the per-contact caps.” + → `Run the window` (`#/results`) |
| Sent | Neutral callout “Sent to the treatment arm only. The message is simulated; provider acceptance is not an inbox receipt.” |
| Revoked | Danger callout “Revoked • nothing sent. Intent {id} was cancelled before pickup at {at}.” |
| Other queued (e.g. mission declined) | Danger callout “The approval window expired at {expiresAt}. Review the email again to create a fresh approval.” |
| Card “Undo” | Text “Undo is available until the sender picks the intent up. Revoking does not send anything.” + `Undo this queued intent` / `Revoking…` (danger) |
| Card “Second intent (separately reviewed)” + badge | `Provider accepted` (ok) when a second intent exists; `Awaiting review` (warn) when revoked and available; otherwise `Not available` (neutral) |
| Second-intent result | Rows: Intent, State, Provider status, Provider message ID (mono), Delivery “Delivery unconfirmed: a provider acceptance is not an inbox receipt.” + warn callout “Provider accepted is not delivery. The test-inbox receipt is separate evidence and is not claimed here.” |
| Second-intent action | Paragraph “A cancellation must never look like a send…” + `Authorise the second intact intent` / `Authorising…` (primary) |
| Not available | “A second intent becomes available only after the first queued intent is undone. It is a separate review, never a reuse of the first approval.” |
| Error callout | Typed error message, plus JSON of `error.detail` in mono when present |

### Controls and effects

| Control | Enabled when | Command → route | Server effect | Result |
|---|---|---|---|---|
| `Confirm this exact email` | state `queued` + `canApprove` + nothing pending | opens the confirm sheet | — | No state change until the sheet is confirmed |
| Sheet `Cancel` | always | closes sheet | none | Focus returns to the trigger |
| Sheet `Confirm send` | nothing pending | `approve` → `POST /v1/approvals/:id/approve` | validates state, expiry, binding hash, recipient, per-contact caps; creates an `initial` intent; state `approved`; revision +1 | First-intent card becomes Approved; `Run the window` link appears |
| `Undo this queued intent` | state `queued` + `canUndo` + nothing pending | `undo` → `POST /v1/approvals/:id/undo` | refuses if sent; creates an `undo` intent; state `revoked`; revision +1 | Revoked callout; second-intent card becomes available |
| `Authorise the second intact intent` | state `revoked` + `canSecondIntent` + nothing pending | `secondIntent` → `POST /v1/approvals/:id/second-intent` | requires revoked; re-checks expiry, binding, recipient, caps; creates a `second` intent; state `approved`; revision +1 | “Provider accepted” block appears (provider message ID is blank in the current store) |
| `Show/Hide full binding hash` | always | none | none | Inline hash toggles |
| → `Run the window` | state `approved` | navigation to `#/results` | none | Results shows the run card if the mission is confirmed |

**Confirm sheet contract:** `role="alertdialog"`, labelled by its title, scrim click = cancel, `Escape` = cancel, focus starts on `Cancel`, `Tab`/`Shift+Tab` cycle inside the sheet, close restores focus to the trigger. Confirm is a danger button.
**Sheet content:** Recipient, Expires, Binding hash; “This approval covers the exact text and recipient shown. It is bound per ARCH §10.”
**Refusals:** unknown approval (`E_NOT_FOUND`), revoked/sent (`E_STATE`), expired (`E_EXPIRED`, and the store marks it `expired`), binding mismatch (`E_CONFLICT`, store marks `revoked`), recipient missing (`E_NOT_FOUND`), cap reached (`E_CAPPED` with `last7Days`/`last30Days`).
**Important flow fact:** the UI offers Undo only while the approval is still `queued`. Once it is `approved`, the Undo card disappears even though nothing has been picked up. The seed approval is already queued and `canApprove` is true even while the current mission is still `proposed`, so the approval can be confirmed before the mission is confirmed.

---

## 12. Screen 9 — Settings

**Lede:** “Current plan and trigger source are explicit. Safety policy is read-only here.”
**Top actions:** badge `Ask mode` (info).

| Element | Content / source |
|---|---|
| Card “Run mode” | Subtitle “Ask mode: every external action needs an authorised person.” |
| Definition list | Plan (`Pro • sample plan`); Last presence (`workspace.asOf`); Worker event (`worker heartbeat ok • simulated`); Safety receipt (mono, receipt of the 7-day send-cap row) |
| Callout | “Autonomy cannot be raised from this screen. Raising it needs the Owner, a fresh sign-in and notice to approvers; always-ask items never auto-send.” |
| Card “Policy (read-only)” | Subtitle “Each row links to its configuration receipt.” |
| Policy table (caption “Read-only safety policy rows”) | Columns Policy, Value, Receipt; 12 rows sorted by policy key; each receipt cell has a link-styled `Open receipt` button |
| Drawer “Configuration receipt” | `Simulated` badge; Receipt (mono), Policy, Value, Source (“Sample configuration receipt (fixture SD-02-kestrel-v1).”) |

**Policy rows rendered:** Approval reminder 24; Approval expiry 48; Finding window end; Finding window start; Stale-hold test 6; Holdout share 0.2; Match gate 0.9; Metric version `metric-contract-v1`; Pause state “Not paused; automatic pause on bounce/complaint thresholds”; Send cap (30 days) 3; Send cap (7 days) 1; Suppression list “Honoured before every send; unsubscribe is immediate”.
**Clicks:** `Open receipt` opens the drawer; drawer close via ✕, scrim or Escape. No command, no editable control, no Autopilot switch.

---

## 13. Screen 10 — Results

**Lede (no results):** “The estimate appears only after an assigned mission closes its window.”
**Lede (results):** “Same mission, closed window. The estimate is shown in accounts with its interval and label.”

### No-results state

| Element | Content |
|---|---|
| Top badge | `results.status` = “No closed mission yet” (neutral) |
| Card “No closed window yet” | Empty state “Nothing has been measured yet” / “Confirm the mission, approve the exact email, then run the simulated window here.” |
| Error callout | Typed command error |
| `Run the window (simulated)` / `Running…` (primary) | Disabled when any command is pending or `canAdvance` false |
| → `Review the exact email first` (anchor) | `href="#/check3"` |
| Small print | “This step sends only to the treatment arm, records touches below the per-contact caps, and closes the window. Everything it produces is simulated and labelled.” |

In the current seed the prior mission is closed, so this state is not what the founder sees at boot; it is the state after a hypothetical reset with no closed mission.

### Results state

| Element | Content / source |
|---|---|
| Top badge | `results.status` = “Window closed • provisional” (warn) |
| Card “The current mission is ready to measure” | Only when `canAdvance`. Subtitle “The numbers below are the last closed window. Running this window replaces them with the current mission.” Error callout, `Run the window (simulated)` button, `Review the exact email first` link, small print |
| Card “Two assigned arms” | Subtitle `Window {results.window}. Every assigned account stays in its original arm.` |
| Arms table | If every integrity check is `pass`: columns Arm, Assigned, Paid, Paid rate; control then treatment; each number carries the Simulated badge. Otherwise danger callout “Comparison invalid: an integrity check failed. See below.” |
| Card “Integrity checks” | Table Columns Check, Result (ok/danger badge), Detail. Three rows: Split integrity, Holdout untouched, Guardrails |
| Card “Estimated extra paid accounts” | Two metrics plus badges and prose |
| Metric “Estimated extra paid accounts” | `signed(value)` with unit `accounts`, simulated, opens the results receipt |
| Metric “95% interval” | `signed(low) → signed(high)` with unit `accounts`, simulated, opens a derived receipt labelled “95% interval for the estimate” |
| Badges | `estimate.label` (warn), `Guardrails: {estimate.guardrails}` (ok), `Retention: {estimate.retention}` (neutral) |
| Forecast paragraph | `estimate.forecastComparison` |
| Zero-span callout | Warn “The sample is compatible with no gain: the interval spans zero.” when `low ≤ 0 ≤ high` |
| Method paragraph | `estimate.method` |
| `How we count` | Toggles an inline dashed card |
| → `Open mission trace` (anchor) | `href="#/missions"` |
| Error callout | Typed command error |
| Card “Paid after a touch • observed” | Metric `postTouchObserved`, simulated, opens a receipt whose subject/queryId/receiptId are overridden to `q-post-touch-v1`; small print “Observed only. It can include purchases that would have happened anyway and is never added to the estimated extra paid accounts.” |
| Receipt drawer | Shared `QueryReceipt` drawer |
| Inline “How we count” card | Title, paragraph about assignment, paid rates, scaling and the 95% Wald interval; small line Query / metric version / source as-of; `Open query receipt` (opens drawer) and `Close` (collapses) |

**Click: `Run the window (simulated)`**
1. `POST /v1/mission/advance`.
2. Server requires the latest mission `confirmed`/`running`; expires stale queued approvals; requires at least one `approved` approval; selects the treatment arm and inserts one touch per account while the 1/7-day and 3/30-day caps allow; skips capped accounts; marks the approval `sent`; deterministically generates simulated replies and paid events/invoices; sets the mission `closed`; revision +1.
3. View update: the card disappears, the window becomes the mission's own dates, arms/paid/estimate/integrity/post-touch are recomputed from rows, and the “Run” capability turns false.
4. Navigation: none; the screen re-renders itself.

**Seed numbers shown:** prior window `2026-11-21 → 2026-12-05`; control 117 assigned / 4 paid (3.4%); treatment 117 / 7 paid (6.0%); estimate +6 accounts, interval −7 → +19; label “Directional • not proven”; post-touch 7. After the E2E run on the current mission the same screen shows revision 7, estimate +6, interval −8 → +20, post-touch 8.
**Refusals:** no mission (`E_NOT_FOUND`), wrong mission status (`E_STATE`), no approved approval (`E_STATE` with `queued`/`expired` counts), no treatment accounts (`E_STATE`).

---

## 14. Overlays

| Overlay | Opened by | Content | Close paths | Keyboard |
|---|---|---|---|---|
| Query receipt drawer | Findings metrics, Results metrics and `Open query receipt` | Receipt ID, Query ID, Subject, Mission (if present), Run (if present), Source / as-of, Metric version, Numerator (if present), Denominator (if present), Inputs list; badges `Simulated` and `Query` | ✕, scrim click, Escape | Focus moves into the drawer; focus restored on close; **no focus trap** |
| Mission activity drawer | Mission → `Mission activity` | Run, Agent, Step 1–3, Stop reason | ✕, scrim, Escape | Same as above |
| Holdout drawer | Leads → `Check untouched holdout` | Share, assigned, messages, tasks, note, privacy small print | ✕, scrim, Escape | Same as above |
| Configuration receipt drawer | Settings → `Open receipt` | Receipt, policy, value, source | ✕, scrim, Escape | Same as above |
| Confirm sheet | Approve email → `Confirm this exact email` | Recipient, expires, binding hash, binding sentence | `Cancel`, scrim, Escape | `alertdialog`, focus trap, Cancel focused first, focus restored |

All overlays portal to `document.body`; the drawer scrim and sheet scrim are separate test ids (`drawer-scrim`, `sheet-scrim`). Only one overlay is open at a time in practice because each is local to its screen.

---

## 15. Consolidated interaction index

### Navigation (no server call)

| Control | From | Destination |
|---|---|---|
| 10 sidebar links | Any screen | `#/` … `#/results` |
| `Open sample workspace` | Today | `#/setup` |
| `See the diagnosis` | Today | `#/findings` |
| `Review facts` | Today | `#/knowledge` |
| `Review mission` | Today | `#/missions` |
| `Review extracted facts` (card action and primary) | Setup | `#/knowledge` |
| `Open the diagnosis` | Knowledge success callout | `#/findings` |
| `Finish the fact review` | Mission warning | `#/knowledge` |
| `Inspect proposed mission` | Findings | `#/missions` |
| `Return to Setup` | Findings gate callout | `#/setup` |
| `Open leads` | Mission confirmed callout | `#/leads` |
| `Open the mission` | Leads empty state | `#/missions` |
| `Open drafts and approvals` | Leads | `#/approvals` |
| `Review exact email` | Draft review (pass only) | `#/check3` |
| `Run the window` | Approve email (approved) | `#/results` |
| `Review the exact email first` | Results | `#/check3` |
| `Open mission trace` | Results | `#/missions` |

### Commands (server call)

| Control | Command | HTTP | Preconditions | Main effect | Revision |
|---|---|---|---|---|---|
| Setup `Reset workspace` | `resetWorkspace` | `POST /v1/workspace/reset` | seeded (always) | delete all rows, reseed at clock | +1 |
| Knowledge `Confirm` | `decideFact(confirmed)` | `POST /v1/facts/:id/decision` | baseline not frozen, fact exists | status confirmed, `updated_at` | +1 unless already confirmed |
| Knowledge `Reject` | `decideFact(rejected)` | same | baseline not frozen, fact exists | status rejected | +1 unless already rejected |
| Knowledge `Save edit` | `editFact` | `PATCH /v1/facts/:id` | baseline not frozen, 10–2,000 chars | statement replaced, status reset to proposed | +1 |
| Knowledge `Freeze baseline and run diagnosis` | `freezeBaseline` | `POST /v1/baseline/freeze` | all decided, ≥ 1 confirmed, not already frozen | `baseline_frozen_at` set | +1 |
| Mission `Confirm mission` | `confirmMission` | `POST /v1/mission/confirm` | latest proposed, baseline frozen, segment ≥ 4 | assignment rows + status confirmed | +1 |
| Mission `Decline` | `declineMission` | `POST /v1/mission/decline` | latest proposed, reason 3–500 | status declined, reason saved | +1 |
| Approve email `Confirm send` | `approve` | `POST /v1/approvals/:id/approve` | queued, unexpired, binding valid, recipient known, caps open | initial intent, status approved | +1 |
| Approve email `Undo this queued intent` | `undo` | `POST /v1/approvals/:id/undo` | not sent, not already revoked | undo intent, status revoked | +1 |
| Approve email `Authorise the second intact intent` | `secondIntent` | `POST /v1/approvals/:id/second-intent` | revoked, unexpired, binding valid, recipient known, caps open | second intent, status approved | +1 |
| Results `Run the window (simulated)` | `advanceMission` | `POST /v1/mission/advance` | confirmed/running, ≥ 1 approved approval, treatment non-empty | cap-checked touches, simulated replies/payments, approval sent, mission closed | +1 |

`loadSample` exists in the client (`POST /v1/workspace/load`) but has no user control; it is only called automatically when `GET /v1/workspace` returns “empty workspace” (HTTP 409, `E_STATE`).

### Error envelope and HTTP status

```json
{ "error": { "code": "E_STATE", "message": "…", "detail": { "…": "…" } } }
```

| Code | HTTP | Typical cause |
|---|---|---|
| `E_VALIDATION` | 400 | Zod body failure, statement < 10 chars, reason < 3 chars |
| `E_FORBIDDEN` | 403 | reserved/fail-closed policy path (no current UI path) |
| `E_HOLDOUT` | 403 | reserved holdout protection (no current UI path) |
| `E_NOT_FOUND` | 404 | unknown fact, mission, approval, receipt, or route |
| `E_STATE` | 409 | wrong mission/approval state, unfrozen baseline, caps of state, no approved send |
| `E_CONFLICT` | 409 | binding hash no longer matches the draft (also marks approval revoked) |
| `E_EXPIRED` | 410 | approval window passed (also marks approval expired) |
| `E_CAPPED` | 429 | 1/7-day or 3/30-day per-contact cap reached |

SSE `revision` frames are published only after a successful command response. Expiry/revocation side effects written during a refused command are neither revision-bumped nor published; the next read reflects them.

---

## 16. State walkthrough (the path the E2E proves)

| Step | Command | Resulting revision | Visible consequence |
|---|---|---|---|
| Reset (start of E2E) | `resetWorkspace` | 1 | Fresh seed, live approval window, prior closed window still in Results |
| Confirm fact 1 | `decideFact` | 2 | One fact confirmed |
| Confirm fact 2 | `decideFact` | 3 | Both facts confirmed; `canFreezeBaseline` true |
| Freeze | `freezeBaseline` | 4 | Baseline frozen; `canConfirmMission` true |
| Confirm mission | `confirmMission` | 5 | Mission locked; split 68 holdout / 136 control / 136 treatment; Leads populated; `canAdvance` true |
| Approve exact email | `approve` | 6 | Approval approved; `Run the window` link appears |
| Run window | `advanceMission` | 7 | Treatment-only simulated touches, approval sent, mission closed, results recomputed |

The recorded E2E result for the new window is revision 7, estimate +6 accounts, interval −8 → +20, post-touch 8, receipt chain 24.

---

## 17. Honest gaps in the current build

These are visible in the delivered code and are **not** hidden by this document. None of them is a visual-design issue.

**Triaged 2026-12-12 (P-7.3).** Each gap is tagged: `resolved` (the P-6 product work fixed it), `partial` (one half is real, the other stays a limitation), a `P-6.x` item that owns it, or `limitation` (documented, not scheduled). The P-6.x references are in `PRODUCT-TODO.md`; a tag is a pointer, not a claim that a limitation is gone.

**Access and identity**
1. No login, session, role or tenancy. The actor is fixed (`actor:founder`), and “Founder • aal2 verified” is static copy. — **resolved (P-6.1)**: real accounts, hashed sessions and session-scoped tenancy.
2. `workspace_id` exists as the chain key but there is no multi-workspace switching. **limitation**: a session belongs to one workspace; membership rows exist but there is no switch UI.

**External effects and claims**
3. There is no sender app and no crawler app. `advanceMission` writes simulated touches/replies/payments; the sender label still says “SES sandbox • verified test inbox”. — **partial (P-6.4a)**: the sender exists with an exact-MIME archive, pre-send re-checks and an SES gate; the crawler is still absent and `advanceMission` stays a labelled sample fixture.
4. `secondIntent` stores no provider message ID, so the “Provider accepted” block renders a blank provider message ID; it is an internal state, not a provider receipt. **limitation**.
5. The “MIME-rendered body” heading renders a plain text body, not MIME. **limitation** in the review screen; the sender archives the exact MIME in the `message` table.
6. There is no suppression/unsubscribe endpoint and no 24-hour reminder job; both exist only as policy rows. — **partial (P-6.5a/6.5b/6.6b)**: suppression is fed by replies (webhook and mailbox), and `approval_reminder` is a real durable job; a public unsubscribe endpoint is still not built.

**Flow and gating**
7. A queue approval exists at seed while the current mission is still `proposed`, and `canApprove` does not require confirmation, so the email can be approved before the mission is confirmed. **limitation** (`canApprove` still checks only the mission not being declined).
8. Undo is offered only while `queued`. After `approve` the Undo card disappears even though the copy says undo is available “until the sender picks it up”. **limitation** (`canUndo` requires `queued`).
9. Declining the mission while its approval is still `queued` makes Check 3 fall through to the “approval window expired” callout, which is the wrong explanation. **limitation**.
10. `running` is rendered but no command sets it; `confirmed → closed` is the only path. — **resolved (P-6.6b)**: the `mission_window` job moves a confirmed mission to running.
11. Fact controls stay enabled after the baseline freezes; the refusal appears only in the Baseline card. **limitation**.

**Receipts and provenance**
12. Findings reuses one activation receipt for the “Activated” and “rate” values by overriding `queryId`/`subject` in the screen. **limitation** (receipt split).
13. The Results post-touch drawer keeps the estimate's inputs/numerator while swapping in the post-touch receipt ID and query ID. **limitation** (receipt split).
14. The Settings configuration drawer hardcodes fixture `SD-02-kestrel-v1` (the seed is `SD-02-kestrel-kestrel-v2`) and always says `Simulated`; it ignores the row's real source. **limitation**.
15. Mission's subtitle says “Each field opens the underlying receipt”; the trace fields are plain text with no click target. **limitation**.

**Evidence framing**
16. At seed, Results shows the **prior** mission's closed window without naming that mission; the lede says “Same mission, closed window.” **limitation**.
17. Today's Cost and Entry rows are static “Unknown” strings; “sample site” is hardcoded in the provenance row. **limitation**.
18. Mission activity is static copy that names `conversion_orchestrator`; no agent run is displayed or provable from this screen. — **partial (P-6.3b-ii)**: real agent runs are now recorded in the `agent_run` ledger and executed from the product; the Mission screen still shows static copy instead of them.

**Interaction plumbing**
19. `clearError()` is never called; a failed command's error stays until the next command or until that screen stops rendering it. **limitation**.
20. There is no toast, global error banner, undo timer, search, filter, pagination, sorting or per-screen loading skeleton. **limitation**.
21. Drawers do not trap focus (only the confirm sheet does). **limitation**.
22. There is no custom not-found route. **limitation**.
23. `canLoadSample` is always false and the load command is not exposed in the UI. **limitation** for the UI; the API command exists.

---

## 18. One-line build contract for the Figma pass

Build **10 screens** with the element hierarchy above; keep the shell, the persistent simulated header, the per-value simulated badges, the as-of clock, the receipt drawer on every metric, inline command errors, the 4 drawers, and the single destructive confirm sheet. Do not invent new numbers in the UI: every value, label, disabled state and navigation target in this file is bound to the read model and the 11 commands listed in §15.
