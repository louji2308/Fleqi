# A3 agent eval (prompts v1.1.0): live

All inputs are simulated Kestrel fixtures (fictional company, ND-08). Not a product result, not customer data.

- Prompts: brain.section_builder@1.1.0, analyst.explain@1.1.0
- Served model ids: claude-sonnet-5-5
- Runs passed: 7/7; model calls 7
- Tokens: input 8377, output 9170, cache read 32784, cache write 13698
- Spend: ledger delta $0.1460; sum of call estimates $0.1460; pre-run worst-case estimate $1.1754 (cap $3.0000)

| Group | Runs | Passed | Pipeline completed | Mean recall | Mean precision |
|---|---|---|---|---|---|
| brain.facts | 2 | 2 | 2 | 1 | 1 |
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

## Analyst explanations (token values substituted from cells for reading only)
- analyst-explain-1: stalled step "Activated within the window": Accounts stall before activation: of 1000 trial accounts, 412 were activated within 14 days, an activation rate of 0.412, and the rest did not reach activation in the window. The solo segment is weakest at 0.4 and the enterprise segment strongest at 0.47. The result does not show why accounts stop.
- analyst-explain-2: stalled step "Activated within the window": Accounts stall before activation: of 1000 trial accounts, 412 were activated within 14 days, an activation rate of 0.412, and the rest did not reach activation in the window. The solo segment is weakest at 0.4 and the enterprise segment strongest at 0.47. The result does not show why accounts stop.
- analyst-explain-3: stalled step "Activated within the window": Accounts stall before activation: of 1000 trial accounts, 412 were activated within 14 days, an activation rate of 0.412, and the rest did not reach activation in the window. The solo segment is weakest at 0.4 and the enterprise segment strongest at 0.47. The result does not show why accounts stop.

