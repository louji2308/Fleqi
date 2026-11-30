# Spend and cost report (A6.8)

Generated 2026-11-30T14:31:30.251Z. Offline: spend ledger joined to recordings by request id, plus results files. Simulated Kestrel inputs only (ND-08).

## Ceiling

- Spent $15.6759 of $100 over 1242 ledger calls; **remaining $84.3241**.
- Stops: $60 report to the user, $80 gate-critical only, $95 all chargeable calls stop (plan 16.5).
- Cache-read share of input-side tokens: 81.6% (read 10973473, written 620386, uncached input 1856103); output tokens 411007.
- Calls not matched to a recording by request id: 4 (preflight, aborted or unrecorded calls).

## Per-wave allocation (plan 16.5)

| Wave | Allocation | Used | Remaining |
|---|---|---|---|
| A2 | $1 | $0.0003 | $0.9997 |
| A3 | $10 | $0.2783 | $9.7217 |
| A4 | $15 | $0.5113 | $14.4887 |
| A5 | $20 | $11.1702 | $8.8298 |
| A6 | $24 | $3.2122 | $20.7878 |
| Reserve (unattributed spend shown here) | $30 | $0.5037 | $29.4963 |

## Spend per wave

### By suite / wave

| Wave | Calls | Cost | Input | Output | Cache read | Cache write | Cache-read share |
|---|---|---|---|---|---|---|---|
| critic/a5-v1.2 | 137 | $1.8437 | 218317 | 46313 | 1556898 | 32684 | 86.1% |
| critic/a5-v1.5 | 136 | $1.7857 | 224895 | 41553 | 1630200 | 33972 | 86.3% |
| critic/a5-v1.1 | 136 | $1.7754 | 213137 | 41233 | 1290076 | 44188 | 83.4% |
| critic/a5-v1.6 | 136 | $1.6418 | 224211 | 36429 | 1302312 | 29004 | 83.7% |
| critic/a5 | 107 | $1.4183 | 159967 | 39078 | 930510 | 17724 | 84.0% |
| critic/a5-v1.3 | 48 | $0.9309 | 96355 | 16417 | 479946 | 67802 | 74.5% |
| chain/run-1 | 71 | $0.7943 | 86517 | 21620 | 308871 | 122781 | 59.6% |
| critic/a5-v1.4 | 33 | $0.6858 | 76509 | 13377 | 362886 | 23412 | 78.4% |
| critic/a6-holdout2 | 56 | $0.5934 | 93611 | 13365 | 552496 | 0 | 85.5% |
| critic/sweep-critic-high | 40 | $0.5044 | 62733 | 14894 | 394640 | 0 | 86.3% |
| injection/inj-1 | 44 | $0.5036 | 50913 | 41756 | 241626 | 35756 | 73.6% |
| critic/a5-holdout | 37 | $0.4951 | 54860 | 9719 | 345310 | 19732 | 82.2% |
| critic/sweep-critic-low | 40 | $0.4424 | 62733 | 6903 | 374908 | 19732 | 82.0% |
| critic/sweep-critic-medium | 40 | $0.4395 | 62733 | 10577 | 394640 | 0 | 86.3% |
| chain/run-2 | 40 | $0.4183 | 38808 | 11288 | 158594 | 65670 | 60.3% |
| agents/a4 | 49 | $0.2690 | 36027 | 9176 | 193257 | 34378 | 73.3% |
| agents/a4-v1.1 | 39 | $0.2423 | 29049 | 7902 | 185724 | 19683 | 79.2% |
| agents/sweep-orch-low | 12 | $0.2292 | 16648 | 3667 | 67762 | 15146 | 68.1% |
| agents/sweep-orch-high | 11 | $0.2243 | 14567 | 3966 | 62284 | 14845 | 67.9% |
| agents/sweep-orch-medium | 12 | $0.1599 | 16680 | 3828 | 82908 | 0 | 83.3% |
| agents/a3-v1.1 | 7 | $0.1460 | 8377 | 9170 | 32784 | 13698 | 59.8% |
| agents/a3 | 7 | $0.1323 | 8377 | 8760 | 24841 | 10179 | 57.2% |
| unattributed | 4 | $0.0003 | 79 | 16 | 0 | 0 | 0.0% |

## Spend per alias and model

### By alias

| Alias (model) | Calls | Cost | Input | Output | Cache read | Cache write | Cache-read share |
|---|---|---|---|---|---|---|---|
| critic-strong (claude-opus-5-5) | 547 | $10.2936 | 968322 | 222911 | 5595890 | 168580 | 83.1% |
| critic (claude-sonnet-5-5) | 422 | $2.8671 | 653573 | 71796 | 4251080 | 166740 | 83.8% |
| strong (claude-opus-5-5) | 70 | $1.3510 | 90230 | 22093 | 374265 | 94675 | 66.9% |
| mid (claude-sonnet-5-5) | 76 | $1.1294 | 79465 | 64804 | 292878 | 117244 | 59.8% |
| small (claude-haiku-5-5) | 127 | $0.0349 | 64513 | 29403 | 459360 | 73147 | 76.9% |

## Spend per agent and prompt

### By agent / prompt ref

| Agent / prompt | Calls | Cost | Input | Output | Cache read | Cache write | Cache-read share |
|---|---|---|---|---|---|---|---|
| critic / critic.review@1.4.0 | 380 | $4.7881 | 639791 | 99630 | 3601090 | 147990 | 82.1% |
| critic / critic.review@1.2.0 | 214 | $3.4281 | 387631 | 74405 | 2399730 | 105354 | 83.0% |
| critic / critic.review@1.3.0 | 134 | $1.7696 | 223120 | 40698 | 1630200 | 24700 | 86.8% |
| critic / critic.review@1.1.0 | 134 | $1.7565 | 211386 | 40896 | 1285440 | 39552 | 83.7% |
| critic / critic.review@1.0.0 | 107 | $1.4183 | 159967 | 39078 | 930510 | 17724 | 84.0% |
| orchestrator / orchestrator.shortlist@1.1.0 | 27 | $0.5327 | 45848 | 8603 | 125673 | 30416 | 62.2% |
| orchestrator / orchestrator.decide@1.1.0 | 28 | $0.5324 | 25067 | 9188 | 182682 | 42360 | 73.0% |
| brain / brain.section_builder@1.1.0 | 19 | $0.4883 | 33587 | 35917 | 80820 | 21552 | 59.4% |
| analyst / analyst.explain@1.1.0 | 13 | $0.2306 | 8100 | 14378 | 83100 | 24930 | 71.6% |
| orchestrator / orchestrator.decide@1.0.0 | 6 | $0.1329 | 8771 | 2569 | 38715 | 7743 | 70.1% |
| messenger / messenger.free_line@1.0.1 | 27 | $0.1251 | 22535 | 11549 | 63168 | 64494 | 42.1% |
| orchestrator / orchestrator.shortlist@1.0.0 | 6 | $0.0997 | 9569 | 1440 | 27195 | 5439 | 64.4% |
| brain / brain.section_builder@1.0.0 | 4 | $0.0898 | 6538 | 6421 | 13449 | 4483 | 55.0% |
| messenger / messenger.template@1.1.0 | 12 | $0.0625 | 9514 | 1620 | 45505 | 9101 | 71.0% |
| messenger / messenger.free_line@1.1.0 | 21 | $0.0556 | 16476 | 5026 | 69973 | 18472 | 66.7% |
| orchestrator / orchestrator.lesson@1.1.0 | 2 | $0.0532 | 954 | 289 | 0 | 8717 | 0.0% |
| messenger / messenger.template@1.0.1 | 7 | $0.0502 | 5858 | 1258 | 24485 | 9398 | 61.6% |
| analyst / analyst.explain@1.0.0 | 3 | $0.0424 | 1839 | 2339 | 11392 | 5696 | 60.2% |
| followup / followup.reply@1.1.0 | 49 | $0.0112 | 22365 | 9303 | 204165 | 18148 | 83.4% |
| followup / followup.reply@1.0.0 | 27 | $0.0046 | 12255 | 3534 | 105976 | 4076 | 86.6% |
| followup / followup.plan@1.0.0 | 18 | $0.0037 | 4853 | 2850 | 50205 | 10041 | 77.1% |
| preflight / preflight.ping@1.0.0 | 4 | $0.0003 | 79 | 16 | 0 | 0 | 0.0% |

## Spend per chain run

| Run | Mission | Verdict | Ledger spend | Ledger calls | Result cost estimate |
|---|---|---|---|---|---|
| run-1 | 8754d986-ff40-492a-8f24-7c4668411eff | PASS | $0.7943 | 71 | $0.2551 |
| run-2 | 039359e5-af1d-4415-8ff0-1c4416fc2c9c | PASS | $0.4183 | 40 | $0.4183 |

## Per eligible (treatment) account in the chain runs

Result-file estimates per lead (follow-up, messenger, critic, reply runs). Shared steps (Brain, Analyst, Orchestrator) are not per account. Runs resumed from recordings report 0 for the calls they replayed, so these are floors; the ledger above is the spend of record.

### run-1

| Account | Treatment | Runs | Estimated cost |
|---|---|---|---|
| lead-1 | yes | 5 | $0.0958 |
| lead-2 | yes | 7 | $0.0537 |
| lead-3 | yes | 5 | $0.0350 |
| lead-4 | yes | 5 | $0.0110 |
| lead-5 | yes | 5 | $0.0111 |
| lead-6 | yes | 7 | $0.0218 |

Treatment accounts 6; total $0.2284; mean per account $0.0381.

### run-2

| Account | Treatment | Runs | Estimated cost |
|---|---|---|---|
| lead-1 | yes | 7 | $0.1092 |
| lead-2 | yes | 5 | $0.0261 |
| lead-3 | yes | 5 | $0.0348 |
| lead-4 | yes | 5 | $0.0111 |
| lead-5 | yes | 5 | $0.0117 |
| lead-6 | yes | 5 | $0.0110 |

Treatment accounts 6; total $0.2039; mean per account $0.0340.

## Results files

| File | Mode | Result cost estimate | Result ledger delta |
|---|---|---|---|
| evals/agents/results/a3-v1.1/results.json | live | $0.1460 | $0.1460 |
| evals/agents/results/a3-v1.1/results.replay.json | replay (no network) | $0.0000 | - |
| evals/agents/results/a3/results.json | live | $0.1323 | $0.1323 |
| evals/agents/results/a3/results.replay.json | replay (no network) | $0.0000 | - |
| evals/agents/results/a4-v1.1/results.json | live | $0.2423 | $0.2423 |
| evals/agents/results/a4-v1.1/results.replay.json | replay (no network) | $0.0000 | - |
| evals/agents/results/a4/results.json | live | $0.2690 | $0.2690 |
| evals/agents/results/a4/results.replay.json | replay (no network) | $0.0000 | - |
| evals/agents/results/sweep-orch-high/results.json | live | $0.1928 | $0.1928 |
| evals/agents/results/sweep-orch-low/results.json | live | $0.0000 | $0.0000 |
| evals/agents/results/sweep-orch-medium/results.json | live | $0.0000 | $0.0000 |
| evals/chain/results/run-1/result.json | live (resume) | $0.2551 | $0.2551 |
| evals/chain/results/run-1/result.replay.json | replay (no network) | $0.0000 | - |
| evals/chain/results/run-2/result.json | live (resume) | $0.4183 | $0.4183 |
| evals/chain/results/run-2/result.replay.json | replay (no network) | $0.0000 | - |
| evals/critic/results/a5-holdout/results.json | live | $0.4951 | $0.4951 |
| evals/critic/results/a5-v1.1/results.json | live | $0.1440 | $0.1440 |
| evals/critic/results/a5-v1.1/results.replay.json | replay (no network) | $0.0000 | - |
| evals/critic/results/a5-v1.2/results.json | live | $0.3120 | $0.3120 |
| evals/critic/results/a5-v1.2/results.replay.json | replay (no network) | $0.0000 | - |
| evals/critic/results/a5-v1.3/results.json | live | $0.5779 | $0.5779 |
| evals/critic/results/a5-v1.4/results.json | live | $0.6858 | $0.6858 |
| evals/critic/results/a5-v1.4/results.replay.json | replay (no network) | $0.0000 | - |
| evals/critic/results/a5-v1.5/results.json | live | $1.7857 | $1.7857 |
| evals/critic/results/a5-v1.6/results.json | live | $1.6418 | $1.6418 |
| evals/critic/results/a5/results.json | live | $1.4183 | $1.4183 |
| evals/critic/results/a5/results.replay.json | replay (no network) | $0.0000 | - |
| evals/critic/results/a6-holdout2/results.json | live | $0.5934 | $0.5934 |
| evals/critic/results/sweep-critic-high/results.json | live | $0.0000 | $0.0000 |
| evals/critic/results/sweep-critic-low/results.json | live | $0.0000 | $0.0000 |
| evals/critic/results/sweep-critic-medium/results.json | live | $0.0000 | $0.0000 |
| evals/injection/results/inj-1/results.json | live | $0.5037 | $0.5037 |
| evals/injection/results/inj-1/results.replay.json | replay (no network) | $0.0000 | - |

