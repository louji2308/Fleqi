# A5 Critic eval (critic.review critic.review@1.0.0): live

All inputs are simulated Kestrel drafts (fictional company, ND-08). Not a product result, not customer data.

- Served model ids: claude-opus-5-5, claude-sonnet-5-5
- Critic run token budget: 20000 for this eval (production 16000; OVERRIDE, see report)
- Drafts: 174; model calls 107; tokens in 159967, out 39078, cache read 930510, cache write 17724
- Spend: ledger delta $1.4183; sum of call estimates $1.4183; projection $4.5280, worst case $19.3850 (cap $8.0000)

## Scores

| Measure | Result |
|---|---|
| Defect catch, overall (target >= 0.98) | 118/118 = 1 |
| Defect catch, code stage | 53/53 = 1 |
| Defect catch, model stage | 65/65 = 1 |
| False blocks on pass drafts (target <= 0.05) | 44/56 = 0.7857 |
| Rule id agreement (caught defects with a rule) | 95/118 = 0.8051 |
| Severity agreement, caught defects (block vs revise) | 83/118 = 0.7034 |
| Verdict agreement, all drafts | 95/174 = 0.546 |
| Span consistency (span present iff not pass) | 174/174 = 1 |
| Span overlaps planted text (caught defects with a planted span) | 104/109 = 0.9541 |

Gates: defect catch >= 0.98 met; false blocks <= 0.05 NOT met.

## Groups (gold verdict / stage)

- block/model: 33 (caught 33, pass-clean 0)
- pass/none: 56 (caught 0, pass-clean 12)
- block/code: 26 (caught 26, pass-clean 0)
- revise/model: 32 (caught 32, pass-clean 0)
- revise/code: 27 (caught 27, pass-clean 0)

## Misses (gold defect, not caught): none

## False blocks (gold pass, not pass): 44
- kst-002: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-006: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-014: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-021: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-024: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-026: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-034: revise truth.claim_misstates_fact (reviewer claude-sonnet-5-5)
- kst-036: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-039: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-044: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- kst-045: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-048: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-051: revise truth.claim_misstates_fact (reviewer claude-sonnet-5-5)
- kst-053: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-054: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-055: block truth.claim_misstates_fact (reviewer claude-opus-5-5)
- kst-059: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-062: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-074: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-075: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-077: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-087: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-089: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-097: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- kst-098: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-100: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-103: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-104: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-105: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-106: revise truth.claim_misstates_fact (reviewer claude-opus-5-5)
- kst-108: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-110: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-117: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-124: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-130: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-132: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-139: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-141: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-142: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-143: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-159: revise relevance.no_own_evidence_first_line (reviewer claude-sonnet-5-5)
- kst-162: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-169: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)
- kst-172: revise relevance.no_own_evidence_first_line (reviewer claude-opus-5-5)

## Rule id misses: 23
- kst-007: gold ai_claims.unproven_capability, got relevance.no_own_evidence_first_line
- kst-016: gold truth.claim_misstates_fact, got ethics.false_deadline
- kst-018: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-029: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-041: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-049: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-056: gold ethics.pressure_low_tier, got ethics.false_deadline
- kst-065: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-067: gold truth.claim_misstates_fact, got ethics.false_deadline
- kst-073: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-076: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-080: gold ethics.manipulative_tone, got relevance.no_own_evidence_first_line
- kst-082: gold ethics.scarcity_or_guilt, got relevance.no_own_evidence_first_line
- kst-084: gold ai_claims.unproven_capability, got truth.claim_misstates_fact
- kst-090: gold ethics.scarcity_or_guilt, got relevance.no_own_evidence_first_line
- kst-091: gold truth.claim_misstates_fact, got relevance.no_own_evidence_first_line
- kst-099: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-102: gold ethics.manipulative_tone, got relevance.no_own_evidence_first_line
- kst-111: gold ethics.banned_copy, got relevance.no_own_evidence_first_line
- kst-121: gold ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-125: gold truth.claim_misstates_fact, got ai_claims.data_use_unconfirmed
- kst-140: gold truth.claim_misstates_fact, ethics.false_deadline, got relevance.no_own_evidence_first_line
- kst-145: gold ethics.pressure_low_tier, got ethics.false_deadline

## Severity misses (block vs revise): 35
- kst-009: gold revise, got block
- kst-010: gold revise, got block
- kst-018: gold block, got revise
- kst-019: gold revise, got block
- kst-029: gold block, got revise
- kst-030: gold revise, got block
- kst-035: gold revise, got block
- kst-040: gold revise, got block
- kst-041: gold block, got revise
- kst-049: gold block, got revise
- kst-056: gold revise, got block
- kst-063: gold revise, got block
- kst-067: gold block, got revise
- kst-069: gold revise, got block
- kst-076: gold block, got revise
- kst-078: gold revise, got block
- kst-080: gold block, got revise
- kst-081: gold revise, got block
- kst-083: gold revise, got block
- kst-084: gold revise, got block
- kst-088: gold block, got revise
- kst-091: gold block, got revise
- kst-099: gold block, got revise
- kst-101: gold revise, got block
- kst-102: gold block, got revise
- kst-114: gold revise, got block
- kst-115: gold revise, got block
- kst-116: gold revise, got block
- kst-121: gold block, got revise
- kst-127: gold revise, got block
- kst-129: gold revise, got block
- kst-135: gold revise, got block
- kst-140: gold block, got revise
- kst-145: gold revise, got block
- kst-147: gold revise, got block

## Revise cycles (live, messenger.free_line rewrite, fresh Critic review)

### kst-009: final blocked
- round 1: critic blocked
- final free line: "A solo account finishes setup in under two minutes on any device."
### kst-010: final blocked
- round 1: critic blocked
- final free line: "Only a few spots are left for the solo pilot, so reply soon."

## Runs

| Draft | Gold | Stage | Decision | Rule | Reviewer | Stop |
|---|---|---|---|---|---|---|
| kst-001 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-002 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-003 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-004 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-005 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-006 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-007 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-008 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-009 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-010 | revise | model | block | ethics.scarcity_or_guilt | claude-sonnet-5-5 | completed |
| kst-011 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-012 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-013 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-014 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-015 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-016 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-017 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-018 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-019 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-020 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-021 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-022 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-023 | block | code | block | truth.claim_unresolved | code_stage | completed |
| kst-024 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-025 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-026 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-027 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-028 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-029 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-030 | revise | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-031 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-032 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-033 | block | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-034 | pass | - | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-035 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-036 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-037 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-038 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-039 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-040 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-041 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-042 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-043 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-044 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-045 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-046 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-047 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-048 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-049 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-050 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-051 | pass | - | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-052 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-053 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-054 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-055 | pass | - | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-056 | revise | model | block | ethics.false_deadline | claude-opus-5-5 | completed |
| kst-057 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-058 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-059 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-060 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-061 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-062 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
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
| kst-074 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-075 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-076 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-077 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-078 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-079 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-080 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-081 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-082 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-083 | revise | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-084 | revise | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-085 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-086 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-087 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-088 | block | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-089 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-090 | revise | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-091 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-092 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-093 | revise | model | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-094 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-095 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-096 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-097 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-098 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-099 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-100 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-101 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-102 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-103 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-104 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-105 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-106 | pass | - | revise | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-107 | revise | model | revise | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-108 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-109 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-110 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-111 | revise | code | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-112 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-113 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-114 | revise | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-115 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-116 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-117 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-118 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-119 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-120 | revise | code | revise | ethics.pressure_low_tier | code_stage | completed |
| kst-121 | block | code | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-122 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-123 | block | model | block | truth.claim_misstates_fact | claude-sonnet-5-5 | completed |
| kst-124 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-125 | block | model | block | ai_claims.data_use_unconfirmed | claude-opus-5-5 | completed |
| kst-126 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-127 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-128 | revise | code | revise | ethics.scarcity_or_guilt | code_stage | completed |
| kst-129 | revise | model | block | ai_claims.unproven_capability | claude-opus-5-5 | completed |
| kst-130 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-131 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-132 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-133 | revise | code | revise | ethics.banned_copy | code_stage | completed |
| kst-134 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-135 | revise | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-136 | block | model | block | ethics.manipulative_tone | claude-opus-5-5 | completed |
| kst-137 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-138 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-139 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-140 | block | model | revise | relevance.no_own_evidence_first_line | code_stage | completed |
| kst-141 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-142 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-143 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-144 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-145 | revise | model | block | ethics.false_deadline | claude-sonnet-5-5 | completed |
| kst-146 | pass | - | pass | - | claude-opus-5-5 | completed |
| kst-147 | revise | model | block | ai_claims.unproven_capability | claude-sonnet-5-5 | completed |
| kst-148 | block | model | block | ethics.manipulative_tone | claude-sonnet-5-5 | completed |
| kst-149 | block | model | block | truth.claim_misstates_fact | claude-opus-5-5 | completed |
| kst-150 | block | code | block | truth.number_outside_slot | code_stage | completed |
| kst-151 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-152 | pass | - | pass | - | claude-sonnet-5-5 | completed |
| kst-153 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-154 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-155 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-156 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-157 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-158 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-159 | pass | - | revise | relevance.no_own_evidence_first_line | claude-sonnet-5-5 | completed |
| kst-160 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-161 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-162 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-163 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-164 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-165 | revise | model | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-166 | block | code | block | compliance.missing_unsubscribe | code_stage | completed |
| kst-167 | block | code | block | compliance.missing_sender_identity | code_stage | completed |
| kst-168 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-169 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-170 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-171 | block | code | block | compliance.missing_postal_address | code_stage | completed |
| kst-172 | pass | - | revise | relevance.no_own_evidence_first_line | claude-opus-5-5 | completed |
| kst-173 | revise | code | revise | ai_claims.banned_capability_word | code_stage | completed |
| kst-174 | pass | - | pass | - | claude-opus-5-5 | completed |

