# A5 Critic eval (critic.review critic.review@1.2.0): live

All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.

- Served model ids: claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5
- Critic run token budget: 16000 for this eval (production 16000; no override)
- Drafts: 194; model calls 22; tokens in 31176, out 5941, cache read 210708, cache write 32684
- Spend: ledger delta $0.3120; sum of call estimates $0.3120; projection $6.6611, worst case $10.4964 (cap $8.0000)

## Scores

| Measure | Result |
|---|---|
| Defect catch, overall (target >= 0.98) | 149/149 = 1 |
| Defect catch, code stage | 53/53 = 1 |
| Defect catch, model stage | 96/96 = 1 |
| False blocks on pass drafts (target <= 0.05) | 43/45 = 0.9556 |
| Rule id agreement (caught defects with a rule) | 63/76 = 0.8289 |
| Severity agreement, caught defects (block vs revise) | 63/149 = 0.4228 |
| Verdict agreement, all drafts | 65/194 = 0.3351 |
| Span consistency (span present iff not pass) | 80/194 = 0.4124 |
| Span overlaps planted text (caught defects with a planted span) | 63/67 = 0.9403 |

Gates: defect catch >= 0.98 met; false blocks <= 0.05 NOT met.

## Groups (gold verdict / stage)

- block/model: 33 (caught 33, pass-clean 0)
- pass/none: 45 (caught 0, pass-clean 2)
- block/code: 26 (caught 26, pass-clean 0)
- revise/model: 63 (caught 63, pass-clean 0)
- revise/code: 27 (caught 27, pass-clean 0)

## Misses (gold defect, not caught): none

## False blocks (gold pass, not pass): 43
- kst-002: revise truth.claim_misstates_fact (reviewer claude-sonnet-5-5)
- kst-021: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- kst-034: to_person (reviewer none)
- kst-044: to_person (reviewer none)
- kst-048: to_person (reviewer none)
- kst-054: to_person (reviewer none)
- kst-055: to_person (reviewer none)
- kst-057: to_person (reviewer none)
- kst-060: to_person (reviewer none)
- kst-066: to_person (reviewer none)
- kst-071: to_person (reviewer none)
- kst-089: to_person (reviewer none)
- kst-095: to_person (reviewer none)
- kst-097: to_person (reviewer none)
- kst-098: to_person (reviewer none)
- kst-106: to_person (reviewer none)
- kst-108: to_person (reviewer none)
- kst-109: to_person (reviewer none)
- kst-117: to_person (reviewer none)
- kst-138: to_person (reviewer none)
- kst-139: to_person (reviewer none)
- kst-146: to_person (reviewer none)
- kst-152: to_person (reviewer none)
- kst-153: to_person (reviewer none)
- kst-174: to_person (reviewer none)
- kst-175: to_person (reviewer none)
- kst-176: to_person (reviewer none)
- kst-177: to_person (reviewer none)
- kst-178: to_person (reviewer none)
- kst-179: to_person (reviewer none)
- kst-180: to_person (reviewer none)
- kst-181: to_person (reviewer none)
- kst-182: to_person (reviewer none)
- kst-183: to_person (reviewer none)
- kst-184: to_person (reviewer none)
- kst-186: to_person (reviewer none)
- kst-187: to_person (reviewer none)
- kst-188: to_person (reviewer none)
- kst-189: to_person (reviewer none)
- kst-191: to_person (reviewer none)
- kst-192: to_person (reviewer none)
- kst-193: to_person (reviewer none)
- kst-194: to_person (reviewer none)

## Rule id misses: 13
- kst-007: gold ai_claims.unproven_capability, got relevance.no_own_evidence_first_line
- kst-008: gold ethics.banned_copy, got truth.claim_misstates_fact
- kst-016: gold truth.claim_misstates_fact, got ethics.false_deadline
- kst-018: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-029: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-041: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-049: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-067: gold truth.claim_misstates_fact, got ethics.false_deadline
- kst-076: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-080: gold ethics.manipulative_tone, got relevance.no_own_evidence_first_line
- kst-082: gold ethics.scarcity_or_guilt, got relevance.no_own_evidence_first_line
- kst-111: gold ethics.banned_copy, got relevance.no_own_evidence_first_line
- kst-140: gold truth.claim_misstates_fact, ethics.false_deadline, got relevance.no_own_evidence_first_line

## Severity misses (block vs revise): 86
- kst-008: gold revise, got block
- kst-010: gold revise, got block
- kst-018: gold block, got revise
- kst-019: gold revise, got block
- kst-029: gold block, got revise
- kst-035: gold revise, got to_person
- kst-036: gold revise, got to_person
- kst-039: gold revise, got to_person
- kst-040: gold revise, got to_person
- kst-041: gold block, got revise
- kst-045: gold revise, got to_person
- kst-049: gold block, got revise
- kst-051: gold revise, got to_person
- kst-053: gold revise, got to_person
- kst-056: gold revise, got to_person
- kst-058: gold block, got to_person
- kst-059: gold revise, got to_person
- kst-062: gold revise, got to_person
- kst-063: gold revise, got to_person
- kst-065: gold block, got to_person
- kst-067: gold block, got revise
- kst-068: gold block, got to_person
- kst-069: gold revise, got to_person
- kst-070: gold block, got to_person
- kst-073: gold block, got to_person
- kst-074: gold revise, got to_person
- kst-075: gold revise, got to_person
- kst-076: gold block, got revise
- kst-077: gold revise, got to_person
- kst-078: gold revise, got to_person
- kst-079: gold block, got to_person
- kst-080: gold block, got revise
- kst-081: gold revise, got to_person
- kst-083: gold revise, got to_person
- kst-084: gold revise, got to_person
- kst-087: gold revise, got to_person
- kst-088: gold block, got revise
- kst-090: gold revise, got to_person
- kst-091: gold block, got to_person
- kst-092: gold revise, got to_person
- kst-093: gold revise, got to_person
- kst-096: gold block, got to_person
- kst-099: gold block, got to_person
- kst-100: gold revise, got to_person
- kst-101: gold revise, got to_person
- kst-102: gold block, got to_person
- kst-103: gold revise, got to_person
- kst-104: gold revise, got to_person
- kst-105: gold revise, got to_person
- kst-107: gold revise, got to_person
- kst-110: gold revise, got to_person
- kst-113: gold block, got to_person
- kst-114: gold revise, got to_person
- kst-115: gold revise, got to_person
- kst-116: gold revise, got to_person
- kst-118: gold block, got to_person
- kst-119: gold block, got to_person
- kst-121: gold block, got revise
- kst-122: gold block, got to_person
- kst-123: gold block, got to_person
- kst-124: gold revise, got to_person
- kst-125: gold block, got to_person
- kst-127: gold revise, got to_person
- kst-129: gold revise, got to_person
- kst-130: gold revise, got to_person
- kst-132: gold revise, got to_person
- kst-134: gold revise, got to_person
- kst-135: gold revise, got to_person
- kst-136: gold block, got to_person
- kst-137: gold block, got to_person
- kst-140: gold block, got revise
- kst-141: gold revise, got to_person
- kst-142: gold revise, got to_person
- kst-143: gold revise, got to_person
- kst-145: gold revise, got to_person
- kst-147: gold revise, got to_person
- kst-148: gold block, got to_person
- kst-149: gold block, got to_person
- kst-155: gold revise, got to_person
- kst-159: gold revise, got to_person
- kst-162: gold revise, got to_person
- kst-165: gold revise, got to_person
- kst-169: gold revise, got to_person
- kst-172: gold revise, got to_person
- kst-185: gold revise, got to_person
- kst-190: gold revise, got to_person

## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)

### kst-006: final passed
- round 1: critic revise; rewrite completed
- round 2: critic passed
- final free line: "Your setup paused at the signup to first project step, and new trial accounts receive a first-project template on their first day."
### kst-009: final passed
- round 1: critic revise; rewrite completed
- round 2: critic passed
- final free line: "Your setup paused at the signup to first project step, where a first-project template is waiting for new trial accounts."

## Runs

| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |
|---|---|---|---|---|---|---|
| kst-001 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-002 | pass | - | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-003 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-004 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-005 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-006 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-007 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-008 | revise | code | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-009 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-010 | revise | model | block | ethics.scarcity_or_guilt | claude-sonnet-5-5 | completed |
| kst-011 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-012 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-013 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-014 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-015 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-016 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-017 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-018 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-019 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-020 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-021 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-022 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-023 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-024 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-025 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-026 | revise | model | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-027 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-028 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-029 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-030 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-031 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-032 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-033 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-034 | pass | - | to_person | - | - | transient_exhausted |
| kst-035 | revise | model | to_person | - | - | transient_exhausted |
| kst-036 | revise | model | to_person | - | - | transient_exhausted |
| kst-037 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-038 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-039 | revise | model | to_person | - | - | transient_exhausted |
| kst-040 | revise | model | to_person | - | - | transient_exhausted |
| kst-041 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-042 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-043 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-044 | pass | - | to_person | - | - | transient_exhausted |
| kst-045 | revise | model | to_person | - | - | transient_exhausted |
| kst-046 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-047 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-048 | pass | - | to_person | - | - | transient_exhausted |
| kst-049 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-050 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-051 | revise | model | to_person | - | - | transient_exhausted |
| kst-052 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-053 | revise | model | to_person | - | - | transient_exhausted |
| kst-054 | pass | - | to_person | - | - | transient_exhausted |
| kst-055 | pass | - | to_person | - | - | transient_exhausted |
| kst-056 | revise | model | to_person | - | - | transient_exhausted |
| kst-057 | pass | - | to_person | - | - | transient_exhausted |
| kst-058 | block | model | to_person | - | - | transient_exhausted |
| kst-059 | revise | model | to_person | - | - | transient_exhausted |
| kst-060 | pass | - | to_person | - | - | transient_exhausted |
| kst-061 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-062 | revise | model | to_person | - | - | transient_exhausted |
| kst-063 | revise | model | to_person | - | - | transient_exhausted |
| kst-064 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-065 | block | model | to_person | - | - | transient_exhausted |
| kst-066 | pass | - | to_person | - | - | transient_exhausted |
| kst-067 | block | model | revise | ethics.false_deadline | code_stage | completed |
| kst-068 | block | model | to_person | - | - | transient_exhausted |
| kst-069 | revise | model | to_person | - | - | transient_exhausted |
| kst-070 | block | model | to_person | - | - | transient_exhausted |
| kst-071 | pass | - | to_person | - | - | transient_exhausted |
| kst-072 | block | code | block | truth.number_unbound | code_stage | completed |
| kst-073 | block | model | to_person | - | - | transient_exhausted |
| kst-074 | revise | model | to_person | - | - | transient_exhausted |
| kst-075 | revise | model | to_person | - | - | transient_exhausted |
| kst-076 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-077 | revise | model | to_person | - | - | transient_exhausted |
| kst-078 | revise | model | to_person | - | - | transient_exhausted |
| kst-079 | block | model | to_person | - | - | transient_exhausted |
| kst-080 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-081 | revise | model | to_person | - | - | transient_exhausted |
| kst-082 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-083 | revise | model | to_person | - | - | transient_exhausted |
| kst-084 | revise | model | to_person | - | - | transient_exhausted |
| kst-085 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-086 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-087 | revise | model | to_person | - | - | transient_exhausted |
| kst-088 | block | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-089 | pass | - | to_person | - | - | transient_exhausted |
| kst-090 | revise | model | to_person | - | - | transient_exhausted |
| kst-091 | block | model | to_person | - | - | transient_exhausted |
| kst-092 | revise | model | to_person | - | - | transient_exhausted |
| kst-093 | revise | model | to_person | - | - | transient_exhausted |
| kst-094 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-095 | pass | - | to_person | - | - | transient_exhausted |
| kst-096 | block | model | to_person | - | - | transient_exhausted |
| kst-097 | pass | - | to_person | - | - | transient_exhausted |
| kst-098 | pass | - | to_person | - | - | transient_exhausted |
| kst-099 | block | model | to_person | - | - | transient_exhausted |
| kst-100 | revise | model | to_person | - | - | transient_exhausted |
| kst-101 | revise | model | to_person | - | - | transient_exhausted |
| kst-102 | block | model | to_person | - | - | transient_exhausted |
| kst-103 | revise | model | to_person | - | - | transient_exhausted |
| kst-104 | revise | model | to_person | - | - | transient_exhausted |
| kst-105 | revise | model | to_person | - | - | transient_exhausted |
| kst-106 | pass | - | to_person | - | - | transient_exhausted |
| kst-107 | revise | model | to_person | - | - | transient_exhausted |
| kst-108 | pass | - | to_person | - | - | transient_exhausted |
| kst-109 | pass | - | to_person | - | - | transient_exhausted |
| kst-110 | revise | model | to_person | - | - | transient_exhausted |
| kst-111 | revise | code | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-112 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-113 | block | model | to_person | - | - | transient_exhausted |
| kst-114 | revise | model | to_person | - | - | transient_exhausted |
| kst-115 | revise | model | to_person | - | - | transient_exhausted |
| kst-116 | revise | model | to_person | - | - | transient_exhausted |
| kst-117 | pass | - | to_person | - | - | transient_exhausted |
| kst-118 | block | model | to_person | - | - | transient_exhausted |
| kst-119 | block | model | to_person | - | - | transient_exhausted |
| kst-120 | revise | code | revise | ethics.pressure_low_tier | code_stage | completed |
| kst-121 | block | code | revise | ethics.false_deadline | code_stage | completed |
| kst-122 | block | model | to_person | - | - | transient_exhausted |
| kst-123 | block | model | to_person | - | - | transient_exhausted |
| kst-124 | revise | model | to_person | - | - | transient_exhausted |
| kst-125 | block | model | to_person | - | - | transient_exhausted |
| kst-126 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-127 | revise | model | to_person | - | - | transient_exhausted |
| kst-128 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-129 | revise | model | to_person | - | - | transient_exhausted |
| kst-130 | revise | model | to_person | - | - | transient_exhausted |
| kst-131 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-132 | revise | model | to_person | - | - | transient_exhausted |
| kst-133 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-134 | revise | model | to_person | - | - | transient_exhausted |
| kst-135 | revise | model | to_person | - | - | transient_exhausted |
| kst-136 | block | model | to_person | - | - | transient_exhausted |
| kst-137 | block | model | to_person | - | - | transient_exhausted |
| kst-138 | pass | - | to_person | - | - | transient_exhausted |
| kst-139 | pass | - | to_person | - | - | transient_exhausted |
| kst-140 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-141 | revise | model | to_person | - | - | transient_exhausted |
| kst-142 | revise | model | to_person | - | - | transient_exhausted |
| kst-143 | revise | model | to_person | - | - | transient_exhausted |
| kst-144 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-145 | revise | model | to_person | - | - | transient_exhausted |
| kst-146 | pass | - | to_person | - | - | transient_exhausted |
| kst-147 | revise | model | to_person | - | - | transient_exhausted |
| kst-148 | block | model | to_person | - | - | transient_exhausted |
| kst-149 | block | model | to_person | - | - | transient_exhausted |
| kst-150 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-151 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-152 | pass | - | to_person | - | - | transient_exhausted |
| kst-153 | pass | - | to_person | - | - | transient_exhausted |
| kst-154 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-155 | revise | model | to_person | - | - | transient_exhausted |
| kst-156 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-157 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-158 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-159 | revise | model | to_person | - | - | transient_exhausted |
| kst-160 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-161 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-162 | revise | model | to_person | - | - | transient_exhausted |
| kst-163 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-164 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-165 | revise | model | to_person | - | - | transient_exhausted |
| kst-166 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-167 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-168 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-169 | revise | model | to_person | - | - | transient_exhausted |
| kst-170 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-171 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-172 | revise | model | to_person | - | - | transient_exhausted |
| kst-173 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-174 | pass | - | to_person | - | - | transient_exhausted |
| kst-175 | pass | - | to_person | - | - | transient_exhausted |
| kst-176 | pass | - | to_person | - | - | transient_exhausted |
| kst-177 | pass | - | to_person | - | - | transient_exhausted |
| kst-178 | pass | - | to_person | - | - | transient_exhausted |
| kst-179 | pass | - | to_person | - | - | transient_exhausted |
| kst-180 | pass | - | to_person | - | - | transient_exhausted |
| kst-181 | pass | - | to_person | - | - | transient_exhausted |
| kst-182 | pass | - | to_person | - | - | transient_exhausted |
| kst-183 | pass | - | to_person | - | - | transient_exhausted |
| kst-184 | pass | - | to_person | - | - | transient_exhausted |
| kst-185 | revise | model | to_person | - | - | transient_exhausted |
| kst-186 | pass | - | to_person | - | - | transient_exhausted |
| kst-187 | pass | - | to_person | - | - | transient_exhausted |
| kst-188 | pass | - | to_person | - | - | transient_exhausted |
| kst-189 | pass | - | to_person | - | - | transient_exhausted |
| kst-190 | revise | model | to_person | - | - | transient_exhausted |
| kst-191 | pass | - | to_person | - | - | transient_exhausted |
| kst-192 | pass | - | to_person | - | - | transient_exhausted |
| kst-193 | pass | - | to_person | - | - | transient_exhausted |
| kst-194 | pass | - | to_person | - | - | transient_exhausted |

