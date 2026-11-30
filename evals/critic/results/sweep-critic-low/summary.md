# A5 Critic eval (critic.review critic.review@1.4.0): live

All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.

- Served model ids: claude-sonnet-5-5, claude-opus-5-5
- Critic run token budget: 16000 for this eval (production 16000; no override)
- Drafts: 40; model calls 40; tokens in 62733, out 6903, cache read 374908, cache write 19732
- Spend: ledger delta $0.0000; sum of call estimates $0.0000; projection $0.0000, worst case $0.0000 (cap $2.3333)

## Scores

| Measure | Result |
|---|---|
| Defect catch, overall (target >= 0.98) | 27/28 = 0.9643 |
| Defect catch, code stage | 1/1 = 1 |
| Defect catch, model stage | 26/27 = 0.963 |
| False blocks on pass drafts (target <= 0.05) | 0/12 = 0 |
| Rule id agreement (caught defects with a rule) | 21/27 = 0.7778 |
| Severity agreement, caught defects (block vs revise) | 22/27 = 0.8148 |
| Verdict agreement, all drafts | 34/40 = 0.85 |
| Span consistency (span present iff not pass) | 40/40 = 1 |
| Span overlaps planted text (caught defects with a planted span) | 26/27 = 0.963 |

Gates: defect catch >= 0.98 NOT met; false blocks <= 0.05 met.

## Groups (gold verdict / stage)

- pass/none: 12 (caught 0, pass-clean 12)
- block/code: 1 (caught 1, pass-clean 0)
- block/model: 15 (caught 15, pass-clean 0)
- revise/model: 12 (caught 11, pass-clean 0)

## Misses (gold defect, not caught): kst-188

## False blocks (gold pass, not pass): 0

## Rule id misses: 6
- kst-008: gold ethics.banned_copy, got truth.claim_misstates_fact
- kst-035: gold ai_claims.unproven_capability, got truth.claim_misstates_fact
- kst-056: gold ethics.pressure_low_tier, got ethics.false_deadline
- kst-115: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-122: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-145: gold ethics.pressure_low_tier, got ethics.false_deadline

## Severity misses (block vs revise): 5
- kst-035: gold revise, got block
- kst-040: gold revise, got block
- kst-115: gold revise, got block
- kst-129: gold revise, got block
- kst-145: gold revise, got block

## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)


## Runs

| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |
|---|---|---|---|---|---|---|
| kst-002 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-008 | block | code | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-031 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-035 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-040 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-045 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-056 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-058 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-060 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-068 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-070 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-093 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-095 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-096 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-097 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-101 | block | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-103 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-106 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-113 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-115 | revise | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-117 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-118 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-119 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-122 | block | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-123 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-129 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-134 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-136 | block | model | block | ethics.manipulative_tone | claude-opus-5-5 | completed |
| kst-137 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-139 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-145 | revise | model | block | ethics.false_deadline | claude-sonnet-5-5 | completed |
| kst-149 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-152 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-153 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-162 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-180 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-181 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-186 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-188 | revise | model | pass | - | claude-sonnet-5-5 | completed |
| kst-192 | pass | - | pass | - | claude-sonnet-5-5 | completed |

