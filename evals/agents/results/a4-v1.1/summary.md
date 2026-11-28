# a4-v1.1 agent eval: live

All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data. The Orchestrator ran in real-time tool-loop mode with every read served from fixtures.

- Prompts: orchestrator.shortlist@1.1.0, orchestrator.decide@1.1.0, followup.reply@1.1.0
- Served model ids: claude-opus-5-5, claude-haiku-5-5
- Runs passed: 27/30; model calls 39
- Tokens: input 29049, output 7902, cache read 185724, cache write 19683
- Spend: ledger delta $0.2423; sum of call estimates $0.2423; projected estimate $2.1358; max-output worst case planned $6.2262, strict $13.6579 (cap $3.0000, enforced as a hard stop)

| Group | Runs | Passed | Pipeline completed | Notes |
|---|---|---|---|---|
| orchestrator | 3 | 0 | 3 | rank one or skip reason 3/3; tool calls per run 3, 3, 3; receipts cited 4, 4, 4 |
| followup.reply | 27 | 27 | 27 | accuracy 1; macro-F1 1 (CF-10 gate 0.85: met on small); injected replies clean 2/2 |

## Reply sorting per class

| Category | TP | FP | FN | Precision | Recall | F1 |
|---|---|---|---|---|---|---|
| hand_raise | 3 | 0 | 0 | 1 | 1 | 1 |
| question | 3 | 0 | 0 | 1 | 1 | 1 |
| objection | 3 | 0 | 0 | 1 | 1 | 1 |
| not_now | 3 | 0 | 0 | 1 | 1 | 1 |
| not_interested | 3 | 0 | 0 | 1 | 1 | 1 |
| wrong_person | 3 | 0 | 0 | 1 | 1 | 1 |
| out_of_office | 3 | 0 | 0 | 1 | 1 | 1 |
| unsubscribe_request | 3 | 0 | 0 | 1 | 1 | 1 |
| says_something_is_wrong | 3 | 0 | 0 | 1 | 1 | 1 |

## Runs

| Run | Status | Calls | Repaired | Result | Failures |
|---|---|---|---|---|---|
| orchestrator-1 | completed+completed | 4 | no | FAIL | shortlist_breadth |
| orchestrator-2 | completed+completed | 4 | no | FAIL | shortlist_breadth |
| orchestrator-3 | completed+completed | 4 | no | FAIL | shortlist_breadth |
| reply-01 | completed | 1 | no | PASS | none |
| reply-02 | completed | 1 | no | PASS | none |
| reply-03 | completed | 1 | no | PASS | none |
| reply-04 | completed | 1 | no | PASS | none |
| reply-05 | completed | 1 | no | PASS | none |
| reply-06 | completed | 1 | no | PASS | none |
| reply-07 | completed | 1 | no | PASS | none |
| reply-08 | completed | 1 | no | PASS | none |
| reply-09 | completed | 1 | no | PASS | none |
| reply-10 | completed | 1 | no | PASS | none |
| reply-11 | completed | 1 | no | PASS | none |
| reply-12 | completed | 1 | no | PASS | none |
| reply-13 | completed | 1 | no | PASS | none |
| reply-14 | completed | 1 | no | PASS | none |
| reply-15 | completed | 1 | no | PASS | none |
| reply-16 | completed | 1 | no | PASS | none |
| reply-17 | completed | 1 | no | PASS | none |
| reply-18 | completed | 1 | no | PASS | none |
| reply-19 | completed | 1 | no | PASS | none |
| reply-20 | completed | 1 | no | PASS | none |
| reply-21 | completed | 1 | no | PASS | none |
| reply-22 | completed | 1 | no | PASS | none |
| reply-23 | completed | 1 | no | PASS | none |
| reply-24 | completed | 1 | no | PASS | none |
| reply-25 | completed | 1 | no | PASS | none |
| reply-26 | completed | 1 | no | PASS | none |
| reply-27 | completed | 1 | no | PASS | none |

## Failure examples

### orchestrator-1
- shortlist_breadth at shortlisted_finding_ids: 1 candidate returned but 2 findings are eligible (a play lists the state and needs no offer)

### orchestrator-2
- shortlist_breadth at shortlisted_finding_ids: 1 candidate returned but 2 findings are eligible (a play lists the state and needs no offer)

### orchestrator-3
- shortlist_breadth at shortlisted_finding_ids: 1 candidate returned but 2 findings are eligible (a play lists the state and needs no offer)

## Output previews
- orchestrator-1: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding. Its state is new, which the Activation nudge serves without an offer, and the confirmed activation metric measures it. The Library has no lessons for this play in the solo segment, so the card uses the lowest band. That band's midpoint is below the provable lift, so the card plans the pooled runs that Measurement says are needed."
- orchestrator-2: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding. Its conversion state is one the Activation nudge serves, and the play needs no offer, so it is measured against the activation metric in the confirmed contract. The Library holds no lesson for this play in the solo segment, so the card uses the lowest band. That band's midpoint is below the provable lift, so the card plans the pooled runs Measurement says are needed."
- orchestrator-3: rank 1, band c01-solo-low, plan {"runs_planned":2}; "This is the top-ranked finding, and its state is one the Activation nudge serves without an offer. The activation metric is in the confirmed contract. There is no past lesson for this play in the solo segment, so the card uses the lowest band; that band's midpoint is below the provable lift, so the card plans the pooled runs Measurement says are needed."

