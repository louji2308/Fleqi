# sweep-orch-low agent eval: live

All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data. The Orchestrator ran in real-time tool-loop mode with every read served from fixtures.

- Prompts: orchestrator.shortlist@1.1.0, orchestrator.decide@1.1.0
- Served model ids: claude-opus-5-5
- Runs passed: 3/3; model calls 12
- Tokens: input 16648, output 3667, cache read 67762, cache write 15146
- Spend: ledger delta $0.0000; sum of call estimates $0.0000; projected estimate $2.0899; max-output worst case planned $6.1648, strict $13.5964 (cap $2.3333, enforced as a hard stop)

| Group | Runs | Passed | Pipeline completed | Notes |
|---|---|---|---|---|
| orchestrator | 3 | 3 | 3 | rank one or skip reason 3/3; tool calls per run 3, 3, 3; receipts cited 4, 4, 4 |

## Runs

| Run | Status | Calls | Repaired | Result | Failures |
|---|---|---|---|---|---|
| orchestrator-1 | completed+completed | 4 | no | PASS | none |
| orchestrator-2 | completed+completed | 4 | no | PASS | none |
| orchestrator-3 | completed+completed | 4 | no | PASS | none |

## Output previews
- orchestrator-1: rank 1, band c01-solo-low, plan {"runs_planned":2}; "The top-ranked finding is a new-state drop-off that the Activation nudge serves without an offer, measured by the confirmed activation metric. The library shows no lessons for this play in the solo segment, so the card uses the lowest band. That band's midpoint is below the provable lift, so the card plans the pooled runs Measurement says are needed."
- orchestrator-2: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding. Its state is new, so the Activation nudge applies without an offer, and the activation metric measures the outcome. The library has no lesson for this play in the solo segment, so the lowest band is chosen. That band's midpoint is below the provable lift, so the card plans the pooled runs Measurement says are needed."
- orchestrator-3: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding, and its new-account state fits the Activation nudge, which needs no offer. The activation metric is in the confirmed contract. No lessons exist for this play in the solo segment, so the card uses the lowest band. That band's midpoint is below the provable lift, so the plan pools the number of runs Measurement says are needed."

