# Track A handoff brief — the six AI agents (user-coded)

> **Superseded in part — 2026-11-27, DL-101.** The user authorised the assistant to build Track A under the user's direction; the user stays owner and approver. The Boundary paragraph, the **Status** line and §5 steps 1–3 no longer apply. The plan of record is `docs/04-delivery/agent-build-plan.md`. §1 (agent table), §2 (frozen interfaces), §3 (Critic wording) and §4 (TD-1-06 acceptance cases) remain binding.

**Status:** handoff only. The assistant has not written, scaffolded, edited or run any AI-agent code, prompt, output schema, run loop or Critic prompt. This file names interfaces the user owns; it does not author them.

**Boundary (DL-085/086):** the user owns `packages/prompts/**`, `apps/worker/src/agents/**`, `packages/prompts/critic/**` and `evals/critic/**`. Before any AI-agent implementation step the assistant must announce it and wait for confirmation. Track B packages built so far import only `@fleqi/domain` and never from Track A.

**DG-01 trace:** `docs/03-architecture/Architecture.md` §4.3/§6.1/§6.3/§6.7, `docs/03-architecture/Tools_and_Technologies.md` §5.1/§5.2, `packages/domain/src/contracts/**` v0.1.1 → TD-1-06 (PH-1/WV-0) → S-M07, S-M08, S-M12 → K-02, K-07 → BT-6, BT-7 → EX-01, EX-02 → PROVISIONAL-IDEA, scope.md Re-anchor, BPF §§1–3 / OF §7.

## 1. What the user codes

| ID | Agent | Writes (tools) | Reads (tools) | DB role | Model alias | Never |
|---|---|---|---|---|---|---|
| CMP-07 | Buyer Brain | `propose_fact`, `request_confirmation`, `add_proof_item`, `tag_text`, `commit_version` | `search_sources` | `agent_brain` | `mid`, `embed` | Confirms its own fact; marks an inferred fact confirmed |
| CMP-08 | Conversion Analyst | `propose_query`, `write_finding`, `write_evidence_card`, `write_value_numbers`, `raise_data_issue` | `run_saved_query` | `agent_analyst` | `mid` | Writes a number without a `query_id`; runs unsaved SQL |
| CMP-09 | Conversion Orchestrator | `create_mission_card`, `write_library_entry`, `flag_mission` | `get_ranked_findings`, `get_measurability`, `get_library`, `get_offer_menu`, `get_mission_result`, `get_mission_status`, `get_ledger_totals`, `get_verdict_totals` | `agent_orchestrator` | `strong` | Confirms a card; sees raw untrusted text; opens a second Execute mission |
| CMP-10 | Lead Follow-up | `update_ledger`, `schedule_step`, `create_owner_task`, `set_outcome`, `tag_for_brain` | `get_lead`, `read_reply`, `get_offer_menu`, `get_blockers` | `agent_followup` | `small`; `mid` fallback (CF-10) | Sees a holdout account; sets a recipient or time; picks a play or offer outside the confirmed card; sends |
| CMP-11 | Conversion Messenger | `write_template`, `write_free_line`, `write_claim_ledger`, `create_brief`, `create_pack`, `draft_answer` | `get_evidence_card`, `get_facts`, `get_template` | `agent_messenger` | `mid` or `small` by §6.7 | Writes a numeral; sends; sorts replies; reads earlier revisions |
| CMP-12 | Critic and Ethics Gateway | `submit_verdict` | `get_draft`, `get_claim_ledger`, `get_evidence_card`, `get_policy` | `agent_critic` | `critic` or `critic-strong` (§6.7) | Sees writer reasoning or earlier drafts; reviews a draft its own model wrote |

Grant total: 46 grants over 44 tool names; `get_offer_menu` and `get_evidence_card` are shared. Do not invent tool names — the authoritative snapshot is ARCH §4.3 and the `packages/tool-gateway` test.

## 2. Interfaces already frozen (import, do not redefine)

`@fleqi/domain` v0.1.1 exports everything below; see `README-CONTRACTS.md`.

| Concern | Export |
|---|---|
| Agent labels and DB roles | `AgentNameSchema`, `AgentName`, `AGENT_DB_ROLE`, `AgentDbRole` |
| Run token | `RunTokenClaimsSchema`, `RunTokenClaims` (issuer `fleqi-workflow-engine`, audience `tool-gateway`) |
| Run lifecycle | `AgentRunSchema`, `RunStepSchema`, `RunStatusSchema`, `RunStopReasonSchema`, `RunResultSchema` |
| Tool calls | `ToolCallSchema`, `ToolCallOutcomeSchema`; idempotent on `(run_id, tool, input_hash)` |
| Grants | `AgentGrantSchema`, `GrantMatrixSchema`, `GrantLevelSchema`, `StoreNameSchema` |
| Typed failures | `ContractResult<T>`, `ContractError`, `ErrorCodeSchema`, `ErrorActionSchema` |
| Receipts | `ReceiptSchema` — every displayed number resolves to `query_id`, manifest hash, source time, input, numerator and denominator |
| Evidence | `EvidenceEntrySchema`, `EvidenceIndexSchema` — verifier must differ in actor **and** lane |
| Environment | `EnvironmentIdentitySchema`, `EvidenceModeSchema` |
| Reset | `ResetRequestSchema`, `ResetOutcomeSchema` |

All Track B consumers sign version `0.1.1` in `packages/contract-compat`. If the user needs a new shared field, that is a contract change under LN-08: append a DL decision, bump the version and get consumer acknowledgement before code. Do not edit `packages/domain` directly from Track A.

## 3. Critic independence — exact wording

Independence is **a different, stronger model from the same provider**, never a different model family (D-03 / HD-06 / DL-010; ND-07 prohibits describing it otherwise). Sonnet reviews Haiku drafts; Opus reviews Sonnet drafts, templates and escalations. The reviewer never sees writer reasoning or earlier drafts. Code checks run first; a person approves every send. `packages/policy` already provides `computeBindingHash`, `inspectReviewerInput`, `buildRefusalReceipt` and `validateReadinessReceipt` — import them; do not duplicate the check.

## 4. Acceptance cases for TD-1-06

1. Versioned synthetic writer input/output fixtures: one valid and one rejected case per agent, with the named error code.
2. Reviewer-bound payload: `inspectReviewerInput` accepts allowed fields and refuses `writer_reasoning`, `draft_history`, `model_confidence`, `chain_of_thought`, `prompt_text`, `raw_provider_payload`, `holdout_identity` with `E_POLICY_BLOCK`.
3. Alias preflight input: expected served pins, usage, approved spend ceiling and a redacted provider receipt. **No live provider call is authorised** — that is TD-1-13 and stays blocked until the user grants credentials and a ceiling.
4. Evidence entries carry a verifier in a different lane and actor from the operator.
5. No agent starts a run or invokes another agent (ND-03); the Workflow Engine is the only starter.

## 5. Handoff procedure

1. User implements Track A on a user-owned branch; assistant does not touch it.
2. User publishes the public contract and acceptance fixtures (no writer reasoning, no earlier drafts).
3. Assistant announces the verification step and waits for confirmation before any agent-adjacent work.
4. A different lane independently replays the cases; findings route back to the user as owner.
5. TD-1-13 and TD-1-14 remain blocked on authorised cloud/model/identity access; no probe is simulated as live.

## 6. Current gate state

GATE-01 is blocked on TD-1-06 only. The five built Track B consumers (`@fleqi/db`, `@fleqi/domain` read models, `@fleqi/policy`, `@fleqi/qa-harness`, `@fleqi/receipt-map`) are signed at `0.1.1`. PH-2/WV-1 cannot start until GATE-01 passes. No claim of a working end-to-end mission is made.
