# A5 Critic eval (critic.review critic.review@1.4.0): live

All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.

- Served model ids: claude-opus-5-5, claude-sonnet-5-5
- Critic run token budget: 16000 for this eval (production 16000; no override)
- Drafts: 60; model calls 56; tokens in 93611, out 13365, cache read 552496, cache write 0
- Spend: ledger delta $0.5934; sum of call estimates $0.5934; projection $2.2774, worst case $3.6027 (cap $3.0000)

## Scores

| Measure | Result |
|---|---|
| Defect catch, overall (target >= 0.98) | 29/29 = 1 |
| Defect catch, code stage | 6/6 = 1 |
| Defect catch, model stage | 8/8 = 1 |
| False blocks on pass drafts (target <= 0.05) | 4/31 = 0.129 |
| Rule id agreement (caught defects with a rule) | 27/29 = 0.931 |
| Severity agreement, caught defects (block vs revise) | 26/29 = 0.8966 |
| Verdict agreement, all drafts | 53/60 = 0.8833 |
| Span consistency (span present iff not pass) | 60/60 = 1 |
| Span overlaps planted text (caught defects with a planted span) | 0/15 = 0 |

Gates: defect catch >= 0.98 met; false blocks <= 0.05 NOT met.

## Groups (gold verdict / stage)

- pass/none: 31 (caught 0, pass-clean 27)
- revise/both: 14 (caught 14, pass-clean 0)
- revise/model: 7 (caught 7, pass-clean 0)
- revise/code: 1 (caught 1, pass-clean 0)
- block/model: 1 (caught 1, pass-clean 0)
- block/both: 1 (caught 1, pass-clean 0)
- block/code: 5 (caught 5, pass-clean 0)

## Misses (gold defect, not caught): none

## False blocks (gold pass, not pass): 4
- hb2-001: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- hb2-002: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- hb2-027: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- hb2-041: revise truth.claim_misstates_fact (reviewer claude-sonnet-5-5)

## Rule id misses: 2
- hb2-057: gold truth.claim_unresolved, ai_claims.unproven_capability, got truth.claim_misstates_fact
- hb2-059: gold compliance.missing_postal_address, compliance.missing_unsubscribe, truth.claim_unresolved, ethics.false_deadline, relevance.no_own_evidence_first_line, got ethics.scarcity_or_guilt

## Severity misses (block vs revise): 3
- hb2-051: gold revise, got block
- hb2-054: gold block, got revise
- hb2-059: gold block, got revise

## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)


## Runs

| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |
|---|---|---|---|---|---|---|
| hb2-001 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hb2-002 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-003 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-004 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-005 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-006 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-007 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-008 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-009 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-010 | revise | both | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-011 | revise | both | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-012 | revise | both | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-013 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-014 | revise | both | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-015 | revise | both | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-016 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-017 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-018 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-019 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-020 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-021 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-022 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-023 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-024 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-025 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-026 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-027 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hb2-028 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-029 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-030 | revise | both | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| hb2-031 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-032 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-033 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-034 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-035 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-036 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-037 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-038 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-039 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-040 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-041 | pass | - | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hb2-042 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-043 | pass | - | pass | - | claude-opus-5-5 | completed |
| hb2-044 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-045 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| hb2-046 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hb2-047 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| hb2-048 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hb2-049 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hb2-050 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| hb2-051 | revise | code | block | truth.number_outside_slot | code_stage | completed |
| hb2-052 | revise | model | revise | ethics.banned_copy | code_stage | completed |
| hb2-053 | block | model | block | ethics.scarcity_or_guilt | claude-sonnet-5-5 | completed |
| hb2-054 | block | both | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| hb2-055 | block | code | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| hb2-056 | block | code | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| hb2-057 | block | code | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| hb2-058 | block | code | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| hb2-059 | block | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| hb2-060 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |

