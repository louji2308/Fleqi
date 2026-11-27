# @fleqi/qa-harness — independent reset/run/assert harness (TD-1-08, LN-05)

A QA-owned harness that runs a scenario under a pinned fixture, revision, mode
and clock, refuses an unsafe reset, and records the result in an evidence index
whose verifier is structurally independent of the operator.

| Module | What it does | Source |
|---|---|---|
| `src/reset.ts` | Validates `ResetRequestSchema`; refuses an unapproved environment (`E_ENVIRONMENT_NOT_APPROVED`) or unresolved dispatch (`E_DISPATCH_UNRESOLVED`) before any storage call; always preserves audit, evidence and approval records | ARCH §8.11, INV-26, EX-01 |
| `src/run.ts` | `runPinned` records fixture hash, build revision, mode and clock with the outcome | implementation-plan exits, workflow-and-ui-demo SD-04 |
| `src/assert.ts` | Assertions keep expected and actual; `summarize` never reports an empty run as a pass | DOD-01/02 |
| `src/evidence.ts` | Builds `EvidenceEntry` / `EvidenceIndex`; the schema rejects a same-actor or same-lane verifier | DOD-08 |

## Commands

```sh
pnpm --filter @fleqi/qa-harness typecheck
pnpm --filter @fleqi/qa-harness test
pnpm --filter @fleqi/qa-harness build
```

## Adverse fixtures

- `fixtures/reset/invalid.reset-unapproved-environment.json`
- `fixtures/reset/invalid.reset-unresolved-dispatch.json`
- `fixtures/evidence/invalid.evidence-same-actor.json`

The suite runs the two reset refusals twice and asserts the same code each
time, so a different actor can repeat the adverse path. Fixture values are
structural placeholders; the valid evidence entry is a shape example, not a
claim that the run happened.
