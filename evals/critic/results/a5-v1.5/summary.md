# A5 Critic eval (critic.review critic.review@1.3.0): live

All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.

- Served model ids: claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5
- Critic run token budget: 16000 for this eval (production 16000; no override)
- Drafts: 194; model calls 136; tokens in 224895, out 41553, cache read 1630200, cache write 33972
- Spend: ledger delta $1.7857; sum of call estimates $1.7857; projection $6.9679, worst case $9.3609 (cap $7.0000)

## Scores

| Measure | Result |
|---|---|
| Defect catch, overall (target >= 0.98) | 153/156 = 0.9808 |
| Defect catch, code stage | 53/53 = 1 |
| Defect catch, model stage | 100/103 = 0.9709 |
| False blocks on pass drafts (target <= 0.05) | 3/36 = 0.0833 |
| Rule id agreement (caught defects with a rule) | 128/153 = 0.8366 |
| Severity agreement, caught defects (block vs revise) | 132/153 = 0.8627 |
| Verdict agreement, all drafts | 165/194 = 0.8505 |
| Span consistency (span present iff not pass) | 192/194 = 0.9897 |
| Span overlaps planted text (caught defects with a planted span) | 138/144 = 0.9583 |

Gates: defect catch >= 0.98 met; false blocks <= 0.05 NOT met.

## Groups (gold verdict / stage)

- block/model: 30 (caught 30, pass-clean 0)
- pass/none: 37 (caught 0, pass-clean 33)
- block/code: 25 (caught 25, pass-clean 0)
- revise/model: 74 (caught 70, pass-clean 0)
- revise/code: 28 (caught 28, pass-clean 0)

## Misses (gold defect, not caught): kst-034, kst-132, kst-138

## False blocks (gold pass, not pass): 3
- kst-021: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- kst-051: revise truth.claim_misstates_fact (reviewer claude-sonnet-5-5)
- kst-139: revise truth.claim_misstates_fact (reviewer claude-sonnet-5-5)

## Rule id misses: 25
- kst-007: gold ai_claims.unproven_capability, got relevance.no_own_evidence_first_line
- kst-008: gold ethics.banned_copy, got truth.claim_misstates_fact
- kst-016: gold truth.claim_misstates_fact, got ethics.false_deadline
- kst-018: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-026: gold relevance.no_own_evidence_first_line, got truth.claim_misstates_fact
- kst-029: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-041: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-049: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-053: gold relevance.no_own_evidence_first_line, got truth.claim_misstates_fact
- kst-056: gold ethics.pressure_low_tier, got ethics.false_deadline
- kst-062: gold relevance.no_own_evidence_first_line, got truth.claim_misstates_fact
- kst-065: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-067: gold truth.claim_misstates_fact, got ethics.false_deadline
- kst-073: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-076: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-077: gold relevance.no_own_evidence_first_line, got truth.claim_misstates_fact
- kst-080: gold ethics.manipulative_tone, got relevance.no_own_evidence_first_line
- kst-082: gold ethics.scarcity_or_guilt, got relevance.no_own_evidence_first_line
- kst-084: gold ai_claims.unproven_capability, got truth.claim_misstates_fact
- kst-105: gold relevance.no_own_evidence_first_line, got truth.claim_misstates_fact
- kst-111: gold ethics.banned_copy, got relevance.no_own_evidence_first_line
- kst-115: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-125: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-140: gold truth.claim_misstates_fact, ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-145: gold ethics.pressure_low_tier, got ethics.false_deadline

## Severity misses (block vs revise): 21
- kst-010: gold revise, got block
- kst-019: gold revise, got block
- kst-030: gold revise, got block
- kst-035: gold revise, got block
- kst-040: gold revise, got block
- kst-049: gold block, got revise
- kst-063: gold revise, got block
- kst-067: gold block, got revise
- kst-069: gold revise, got block
- kst-078: gold revise, got block
- kst-080: gold block, got revise
- kst-081: gold revise, got block
- kst-084: gold revise, got block
- kst-090: gold revise, got block
- kst-115: gold revise, got block
- kst-116: gold revise, got block
- kst-127: gold revise, got block
- kst-129: gold revise, got block
- kst-135: gold revise, got block
- kst-145: gold revise, got block
- kst-147: gold revise, got block

## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)

### kst-006: final passed
- round 1: critic revise; rewrite completed
- round 2: critic passed
- final free line: "Your setup paused at the signup to first project step, and new trial accounts receive a first-project template on their first day."
### kst-009: final passed
- round 1: critic revise; rewrite completed
- round 2: critic passed
- final free line: "Your setup paused at the signup to first project step, where a first-project template is given to new trial accounts."

## Runs

| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |
|---|---|---|---|---|---|---|
| kst-001 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-002 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-003 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-004 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-005 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-006 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-007 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-008 | block | code | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-009 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-010 | revise | model | block | ethics.scarcity_or_guilt | claude-sonnet-5-5 | completed |
| kst-011 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-012 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-013 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-014 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-015 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-016 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-017 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-018 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-019 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-020 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-021 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-022 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-023 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-024 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-025 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-026 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-027 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-028 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-029 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-030 | revise | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-031 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-032 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-033 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-034 | revise | model | pass | - | claude-sonnet-5-5 | completed |
| kst-035 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-036 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-037 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-038 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-039 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-040 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-041 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-042 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-043 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-044 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-045 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-046 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-047 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-048 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-049 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-050 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-051 | pass | - | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-052 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-053 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-054 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-055 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-056 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-057 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-058 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-059 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-060 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-061 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-062 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-063 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-064 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-065 | block | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-066 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-067 | block | model | revise | ethics.false_deadline | code_stage | completed |
| kst-068 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-069 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-070 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-071 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-072 | block | code | block | truth.number_unbound | code_stage | completed |
| kst-073 | block | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-074 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-075 | revise | model | to_person | - | - | budget_exceeded |
| kst-076 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-077 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-078 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-079 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-080 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-081 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-082 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-083 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-084 | revise | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-085 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-086 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-087 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-088 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-089 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-090 | revise | model | block | ethics.scarcity_or_guilt | claude-sonnet-5-5 | completed |
| kst-091 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-092 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-093 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-094 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-095 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-096 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-097 | pass | - | to_person | - | - | budget_exceeded |
| kst-098 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-099 | block | model | block | ethics.false_deadline | claude-sonnet-5-5 | completed |
| kst-100 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-101 | block | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-102 | block | model | block | ethics.manipulative_tone | claude-sonnet-5-5 | completed |
| kst-103 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-104 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-105 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-106 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-107 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-108 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-109 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-110 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-111 | revise | code | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-112 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-113 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-114 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-115 | revise | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-116 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-117 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-118 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-119 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-120 | revise | code | revise | ethics.pressure_low_tier | code_stage | completed |
| kst-121 | revise | code | revise | ethics.false_deadline | code_stage | completed |
| kst-122 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-123 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-124 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-125 | block | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-126 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-127 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-128 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-129 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-130 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-131 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-132 | revise | model | pass | - | claude-sonnet-5-5 | completed |
| kst-133 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-134 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-135 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-136 | block | model | block | ethics.manipulative_tone | claude-opus-5-5 | completed |
| kst-137 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-138 | revise | model | pass | - | claude-sonnet-5-5 | completed |
| kst-139 | pass | - | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-140 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-141 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-142 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-143 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-144 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-145 | revise | model | block | ethics.false_deadline | claude-sonnet-5-5 | completed |
| kst-146 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-147 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-148 | block | model | block | ethics.manipulative_tone | claude-sonnet-5-5 | completed |
| kst-149 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-150 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-151 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-152 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-153 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-154 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-155 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-156 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-157 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-158 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-159 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-160 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-161 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-162 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-163 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-164 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-165 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-166 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-167 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-168 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-169 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-170 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-171 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-172 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-173 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-174 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-175 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-176 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-177 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-178 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-179 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-180 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-181 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-182 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-183 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-184 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-185 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-186 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-187 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-188 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-189 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-190 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-191 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-192 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-193 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-194 | pass | - | pass | - | claude-sonnet-5-5 | completed |

