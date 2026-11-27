# @fleqi/contract-compat — consumer compatibility gate (TD-1-10, LN-01)

Every built Track B consumer is exercised against the frozen packet at one
version. Each signature carries a positive case and a rejected case that fails
for a named reason; a consumer whose rejection is merely malformed does not
sign.

| Consumer | Item | Positive case | Rejected case |
|---|---|---|---|
| `@fleqi/db` | TD-1-03 | Migration catalogue keeps one writer per table; assignment is append-only | A second writer on `results.assignment` is refused `E_ROLE_FORBIDDEN` |
| `@fleqi/domain` read models | TD-1-05 | Finding read model carries a valid redacted receipt | A receipt without `redacted` fails validation on that path |
| `@fleqi/prompts` + `@fleqi/critic-prompts` | TD-1-06 | Every writer and Critic valid fixture validates; reviewer keys equal across packages; alias preflight parses; 44 tools, 46 grants | Each invalid writer fixture fails with its named code; `writer_reasoning` and nested `draft_history` are `E_POLICY_BLOCK`; a `revise` without `rule_id` is refused |
| `@fleqi/policy` | TD-1-07 | Reviewer payload accepted and its binding hash verifies | `writer_reasoning` is refused `E_POLICY_BLOCK` |
| `@fleqi/qa-harness` | TD-1-08 | Clean reset completes and preserves audit records | Unapproved environment is refused `E_ENVIRONMENT_NOT_APPROVED` |
| `@fleqi/receipt-map` | TD-1-09 | Sample provenance resolves 25/100 | A typed `0.5` against 25/100 is refused `E_STALE_DATA` |

All six consumers, including TD-1-06, are signed at contract version 0.2.0, so\nGATE-01's compatibility condition is met. ND-03 is also checked statically: no\ntool name matches an agent or start-run pattern and neither prompt package\nexports a run-starting function.

## Commands

```sh
pnpm --filter @fleqi/contract-compat typecheck
pnpm --filter @fleqi/contract-compat test
pnpm --filter @fleqi/contract-compat build
```

## Finding raised on this branch

`packages/domain/src/read-models/leads.ts` parsed a run id without a separator
(`018f4c1e0000-…`). TD-1-05's own tests never imported that module through the
barrel, so it only failed once a consumer imported it. Fixed here under LN-01
(`packages/domain/**`) and noted for the TD-1-05 owner in `TODO.md`.

## Add a consumer

1. Import only from the package's public entry point.
2. Write one positive case that would fail if the contract drifted.
3. Write one rejected case and assert the specific error code.
4. Add the signature to `CONSUMER_SIGNATURES`; the gate test asserts order and
   that every entry is signed.
