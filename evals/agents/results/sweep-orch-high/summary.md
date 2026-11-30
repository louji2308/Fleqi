# sweep-orch-high agent eval: live

All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data. The Orchestrator ran in real-time tool-loop mode with every read served from fixtures.

- Prompts: orchestrator.shortlist@1.1.0, orchestrator.decide@1.1.0
- Served model ids: claude-opus-5-5
- Runs passed: 3/3; model calls 11
- Tokens: input 14567, output 3966, cache read 62284, cache write 14845
- Spend: ledger delta $0.1928; sum of call estimates $0.1928; projected estimate $2.0899; max-output worst case planned $6.1648, strict $13.5964 (cap $2.3333, enforced as a hard stop)

| Group | Runs | Passed | Pipeline completed | Notes |
|---|---|---|---|---|
| orchestrator | 3 | 3 | 3 | rank one or skip reason 3/3; tool calls per run 3, 3, 1; receipts cited 4, 4, 4 |

## Runs

| Run | Status | Calls | Repaired | Result | Failures |
|---|---|---|---|---|---|
| orchestrator-1 | completed+completed | 4 | no | PASS | none |
| orchestrator-2 | completed+completed | 4 | no | PASS | none |
| orchestrator-3 | completed+completed | 3 | no | PASS | none |

## Output previews
- orchestrator-1: rank 1, band c01-solo-low, plan {"runs_planned":2}; "The top-ranked finding is a drop-off between signup and activation, so the Activation nudge fits it without an offer, and the activation metric is the confirmed outcome. The library has no lesson for this play in the solo segment, so the lowest band is chosen. That band's midpoint is below the provable lift, so the card plans the pooled runs Measurement says are needed."
- orchestrator-2: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding. It is in the new state, which the Activation nudge serves without an offer, and the activation metric is in the confirmed contract. The library has no lessons for this play in the solo segment, so the card uses the lowest band. That band's midpoint is below the provable lift, so the card plans the pooled runs that Measurement says are needed."
- orchestrator-3: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding, and its new conversion state fits the Activation nudge, which needs no offer. The library holds no lesson for this play in the solo segment, so the card uses the lowest band. That band's midpoint is below the provable lift, so the card plans the pooled runs Measurement says are needed."

