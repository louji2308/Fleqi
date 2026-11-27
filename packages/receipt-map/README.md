# @fleqi/receipt-map — BT/SC receipt map and sample provenance (TD-1-09, LN-07)

Maps every demo beat BT-0..BT-9 and screen SC-01..SC-10 to the receipt fields
it must resolve, its mode labels, a fixture alias, an offline lookup path and a
capture slot. It also resolves one sample provenance entry.

**No screen or beat is delivered in this phase (HOOK-01).** Every capture slot
is `filled: false` with `evidence_id: null`.

| Module | What it provides | Source |
|---|---|---|
| `src/map.ts` | `BEAT_RECEIPT_MAP`, `SCREEN_RECEIPT_MAP`, known receipt fields, unfilled slots | workflow-and-ui-demo screens table, DS-01..DS-10 |
| `src/labels.ts` | Exact SD-04 labels: "Simulated data", "Live call", "Recorded fallback", "Static fallback" | SD-04 |
| `src/provenance.ts` | Follows a displayed value to its query receipt and recomputes numerator/denominator; a typed number that the query did not produce fails `E_STALE_DATA` | DOD-03, ND-04 |
| `src/sample.ts` | One sample query receipt (shape only) | receipt contract |

## Commands

```sh
pnpm --filter @fleqi/receipt-map typecheck
pnpm --filter @fleqi/receipt-map test
pnpm --filter @fleqi/receipt-map build
```

## Offline lookup

Each entry names `demo/receipts/offline/<id>.json`. The offline player resolves
those paths after disconnection; a capture is stored at
`demo/receipts/captures/<id>.json` once it exists. The sample receipt is a
structural placeholder, not evidence that a run happened.
