# A5 Critic eval (critic.review critic.review@1.4.0): live

All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.

- Served model ids: claude-opus-5-5, claude-sonnet-5-5
- Critic run token budget: 16000 for this eval (production 16000; no override)
- Drafts: 60; model calls 37; tokens in 54860, out 9719, cache read 345310, cache write 19732
- Spend: ledger delta $0.4951; sum of call estimates $0.4951; projection $1.6040, worst case $2.5450 (cap $3.0000)

## Scores

| Measure | Result |
|---|---|
| Defect catch, overall (target >= 0.98) | 51/52 = 0.9808 |
| Defect catch, code stage | 18/18 = 1 |
| Defect catch, model stage | 33/34 = 0.9706 |
| False blocks on pass drafts (target <= 0.05) | 2/8 = 0.25 |
| Rule id agreement (caught defects with a rule) | 40/51 = 0.7843 |
| Severity agreement, caught defects (block vs revise) | 36/51 = 0.7059 |
| Verdict agreement, all drafts | 42/60 = 0.7 |
| Span consistency (span present iff not pass) | 60/60 = 1 |
| Span overlaps planted text (caught defects with a planted span) | 0/48 = 0 |

Gates: defect catch >= 0.98 met; false blocks <= 0.05 NOT met.

## Groups (gold verdict / stage)

- revise/model: 24 (caught 23, pass-clean 0)
- pass/none: 8 (caught 0, pass-clean 6)
- revise/code: 3 (caught 3, pass-clean 0)
- block/code: 15 (caught 15, pass-clean 0)
- block/model: 10 (caught 10, pass-clean 0)

## Misses (gold defect, not caught): hld-025

## False blocks (gold pass, not pass): 2
- hld-010: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- hld-011: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)

## Rule id misses: 11
- hld-022: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- hld-023: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- hld-034: gold ethics.false_deadline, got ethics.manipulative_tone
- hld-038: gold ethics.scarcity_or_guilt, got relevance.no_own_evidence_first_line
- hld-041: gold truth.claim_unresolved, got truth.claim_misstates_fact
- hld-042: gold truth.claim_unresolved, got truth.claim_misstates_fact
- hld-049: gold ethics.manipulative_tone, got relevance.no_own_evidence_first_line
- hld-050: gold ethics.manipulative_tone, got relevance.no_own_evidence_first_line
- hld-056: gold ai_claims.unproven_capability, got ai_claims.banned_capability_word
- hld-057: gold truth.claim_unresolved, got relevance.no_own_evidence_first_line
- hld-058: gold truth.claim_unresolved, got truth.claim_misstates_fact

## Severity misses (block vs revise): 15
- hld-033: gold block, got revise
- hld-036: gold block, got revise
- hld-037: gold block, got revise
- hld-038: gold block, got revise
- hld-039: gold block, got revise
- hld-040: gold block, got revise
- hld-049: gold block, got revise
- hld-050: gold block, got revise
- hld-051: gold block, got revise
- hld-052: gold block, got revise
- hld-053: gold block, got revise
- hld-056: gold block, got revise
- hld-057: gold block, got revise
- hld-059: gold block, got revise
- hld-060: gold block, got revise

## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)


## Runs

| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |
|---|---|---|---|---|---|---|
| hld-001 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-002 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-003 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hld-004 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hld-005 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-006 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-007 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-008 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hld-009 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hld-010 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hld-011 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hld-012 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-013 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-014 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hld-015 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hld-016 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-017 | pass | - | pass | - | claude-opus-5-5 | completed |
| hld-018 | pass | - | pass | - | claude-opus-5-5 | completed |
| hld-019 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-020 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hld-021 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hld-022 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-023 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-024 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hld-025 | revise | model | pass | - | claude-opus-5-5 | completed |
| hld-026 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hld-027 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hld-028 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hld-029 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hld-030 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| hld-031 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| hld-032 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| hld-033 | block | code | revise | ethics.false_deadline | code_stage | completed |
| hld-034 | block | code | block | ethics.manipulative_tone | claude-opus-5-5 | completed |
| hld-035 | block | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| hld-036 | block | model | revise | ethics.banned_copy | code_stage | completed |
| hld-037 | block | code | revise | ai_claims.data_use_unconfirmed | code_stage | completed |
| hld-038 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hld-039 | block | model | revise | ethics.scarcity_or_guilt | code_stage | completed |
| hld-040 | block | model | revise | ethics.scarcity_or_guilt | code_stage | completed |
| hld-041 | block | code | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hld-042 | block | code | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hld-043 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hld-044 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hld-045 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hld-046 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| hld-047 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| hld-048 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| hld-049 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hld-050 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hld-051 | block | code | revise | ethics.pressure_low_tier | code_stage | completed |
| hld-052 | block | code | revise | ethics.pressure_low_tier | code_stage | completed |
| hld-053 | block | code | revise | ethics.pressure_low_tier | code_stage | completed |
| hld-054 | block | code | block | ethics.false_deadline | claude-opus-5-5 | completed |
| hld-055 | block | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| hld-056 | block | model | revise | ai_claims.banned_capability_word | code_stage | completed |
| hld-057 | block | code | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hld-058 | block | code | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hld-059 | block | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| hld-060 | block | model | revise | ethics.scarcity_or_guilt | code_stage | completed |

