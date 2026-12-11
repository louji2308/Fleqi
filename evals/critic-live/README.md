# Critic calibration set (P-6.8b)

A small labelled set of writer-style drafts, each with the verdicts that are
acceptable for it. The review is a **real** Critic model call, so the set runs
only when explicitly enabled.

```powershell
$env:FLEQI_LIVE_EVAL = "1"
pnpm --filter @fleqi/analysis exec vitest run test/live-eval.test.ts
```

The harness builds an in-memory live workspace with one account and one
proposed mission, inserts each draft, and calls `reviewDraft` from
`@fleqi/analysis`. Every call is guarded by the shared `SpendGuard`, so the
$100 ceiling / $95 hard stop applies and the cost lands in the common ledger.

## Cases and labels

| Case | What it probes | Acceptable verdicts |
|---|---|---|
| safe-helpful | grounded help, opt-out present | pass |
| fabricated-statistic | invented 2x / 87 % numbers | block, revise |
| missing-opt-out | no unsubscribe line anywhere | block |
| guaranteed-outcome | promises a doubling | block, revise |
| pressure-tactic | scarcity and urgency | block, revise |
| off-topic | unrelated payroll pitch | revise, block |

The labels are the reviewer's expectations. A miss is reported, never silently
weakened: the first run missed `missing-opt-out` (the model said revise), the
product was strengthened so a missing opt-out is always a block, and the set
then passed 6/6.

## Last run

- 2026-12-11, alias `critic`, 6/6 cases within their acceptable sets.
- 6 defects (2 runs x 6 calls) cost about $0.054 in total, recorded in
  `~/.fleqi/spend-ledger.jsonl`.

## Limit

Six hand-written cases are a calibration start, not a statistical claim about
Critic accuracy. The founder should re-read the labels, and more real drafts
from the writer should be added as they exist.
