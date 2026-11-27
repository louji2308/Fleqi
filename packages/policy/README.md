# @fleqi/policy — reviewer boundary policy (TD-1-07, LN-06)

Code-side policy for the reviewer/sender boundary. It does **not** contain or
describe a Critic prompt; prompt authoring is Track A.

| Module | What it enforces | Source |
|---|---|---|
| `src/binding.ts` | SHA-256 binding hash over the closed approved-field list; a mutated field fails `verifyBindingHash` with `E_STALE_DATA` | ARCH §13.9, workflow-and-ui-demo SC-08 |
| `src/review-input.ts` | Strict reviewer payload; prohibited keys (`writer_reasoning`, `draft_history`, `model_confidence`, …) are rejected with `E_POLICY_BLOCK` | workflow-and-ui-demo DS-07, ARCH §9 |
| `src/refusal.ts` | Redacted refusal receipt built from any typed `ContractError` | ARCH §13.4 |
| `src/readiness.ts` | Masked readiness receipt; refuses credentials, ARNs, account numbers, emails and tokens at any depth | implementation-plan HP-20–25/HP-30, ND-11 |

## Commands

```sh
pnpm --filter @fleqi/policy typecheck
pnpm --filter @fleqi/policy test
pnpm --filter @fleqi/policy build
```

## Fixtures

- `fixtures/binding/valid.review-payload.json` — approved payload.
- `fixtures/binding/invalid.review-payload-mutated.json` — same draft with an edited body and a stale hash.
- `fixtures/review/valid.reviewer-input.json` — permitted reviewer input.
- `fixtures/review/invalid.reviewer-prohibited-input.json` — carries `writer_reasoning` and `draft_history`.
- `fixtures/receipt/valid.refusal.json`, `valid.readiness-masked.json`, `invalid.readiness-leaks-secret.json`.

Fixture values are structural placeholders, not product claims or evidence.
