# A3 agent eval: live

All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data.

- Prompts: brain.section_builder@1.0.0, analyst.explain@1.0.0
- Served model ids: claude-sonnet-5-5
- Runs passed: 7/7; model calls 7
- Tokens: input 8377, output 8760, cache read 24841, cache write 10179
- Spend: ledger delta $0.1323; sum of call estimates $0.1323; pre-run worst-case estimate $1.1181 (cap $3.0000)

| Group | Runs | Passed | Pipeline completed | Mean recall | Mean precision |
|---|---|---|---|---|---|
| brain.facts | 2 | 2 | 2 | 0.75 | 1 |
| brain.trust_facts | 2 | 2 | 2 | 1 | 1 |
| analyst.explain | 3 | 3 | 3 | n/a | n/a |

## Runs

| Run | Status | Calls | Repaired | Result | Failures |
|---|---|---|---|---|---|
| brain-facts-1 | completed | 1 | no | PASS | none |
| brain-facts-2 | completed | 1 | no | PASS | none |
| brain-trust_facts-1 | completed | 1 | no | PASS | none |
| brain-trust_facts-2 | completed | 1 | no | PASS | none |
| analyst-explain-1 | completed | 1 | no | PASS | none |
| analyst-explain-2 | completed | 1 | no | PASS | none |
| analyst-explain-3 | completed | 1 | no | PASS | none |

## Recall misses
- brain-facts-1: F-03
- brain-facts-2: F-03, P-03

## Analyst explanations (token values substituted from cells for reading only)
- analyst-explain-1: stalled step "Not shown by this result": The result shows activation by segment, not accounts reaching each step, so it does not show at which step accounts stall or why. Across all segments, 412 of 1000 trial accounts were activated within 14 days, an activation rate of 0.412.
- analyst-explain-2: stalled step "Activation not reached": The result shows activation across all trial accounts, not a step-by-step path. Of 1000 trial accounts in a 14 day window, 412 became activated, an activation rate of 0.412. The result does not show at which step accounts stall or why.
- analyst-explain-3: stalled step "Not shown by this result": The result shows activation by segment, not accounts at each step, so it does not show where accounts stall or why. Across all segments, 412 of 1000 trial accounts were activated within 14 days, an activation rate of 0.412.

