# Track B Integration Pack -- Agent Layer -> Real Tool Gateway / Workflow Engine / DB

Handoff from LN-01 (lead) to LN-02 (backend). Source: `apps/worker/src/agents/ports/index.ts`, `docs/04-delivery/agent-build-plan.md` sec. 8, `docs/03-architecture/Architecture.md`.

## 1. What the agent layer is (and is not)

- Agents **never** start a run and **never** call each other (ND-03, INV-13). The Workflow Engine starts every run and mints the `RunToken` (ARCH 6.3).
- The agent runtime depends only on the port interfaces in `apps/worker/src/agents/ports/index.ts`; Track B supplies real adapters. Each adapter must pass the matching suite in `apps/worker/src/agents/contract-kit/`.
- All writes flow through `ToolGatewayPort` under a run token; the runtime never trusts decoded claims for access.

## 2. Ports

| Port | Interface (file) | Track B implementer | Failure codes | Idempotency | Test double |
|---|---|---|---|---|---|
| `ToolGatewayPort` | `call(token, tool, input)` | `packages/tool-gateway` | `E_TOKEN_INVALID`, `E_RUN_CLOSED`, `E_TOOL_NOT_GRANTED`, `E_SCOPE_DENIED`, `E_VALIDATION` | Writes idempotent on `(run_id, tool, toolInputHash(input))` | contract-kit fake gateway |
| `RunLedgerPort` | `openRun`, `appendStep`, `closeRun` | `packages/db` (results.agent_run / run_step) | `E_RUN_CLOSED` on double close / append-after-close | close is terminal | in-memory ledger double |
| `PolicyGatePort` | `preflight(request)` | `packages/policy` | `E_PLAN_ENTITLEMENT`, `E_AI_BUDGET_EXHAUSTED`, `E_BUDGET_EXCEEDED`, `E_CRITIC_UNAVAILABLE` | n/a (gate) | stub policy gate |
| `UsageSink` | `recordLlmCall`, `recordVerdict` | `packages/db` | ContractResult | idempotent on request id | in-memory sink |
| `Clock` | `now()`, `sleep(ms)` | runtime | n/a | n/a | fake clock |
| `IdSource` | `uuid()` | runtime | n/a | n/a | sequential id source |
| `ContextSourcePort` | `read(token, request)` | worker assembler | ContractResult | reads only | fake context source |

Contract kit: `apps/worker/src/agents/contract-kit/**`. Run against a real adapter by swapping the double for the adapter and rerunning the same suite.

## 3. Context source keys (via ContextSourcePort)

Requested by name with IDs only (INV-34). Schema refs in `packages/prompts` (context-schemas).

- `confirmed_card` -- confirmed mission card text.
- `revision_request` -- revision request text (untrusted).
- `slot_catalogue` -- slot catalogue entries.
- `critic_query_metadata` -- Critic query metadata including bound-row labels.
- `critic_code_stage` -- Critic code-stage facts (structured `data`, never rendered).

## 4. Sequencing per workflow

- WF-03/04/05/07/08/15/16: Workflow Engine opens run -> agent preflight via `PolicyGatePort` -> context reads via `ContextSourcePort` -> LLM call -> `UsageSink.recordLlmCall` -> Critic gate before any send -> Ask-mode approval points -> store writes via `ToolGatewayPort` -> `RunLedgerPort.closeRun`.
- Holdout exclusion: read outputs never carry a holdout account (ToolGatewayPort contract).
- Critic gate must clear before send; false-block gate tracked (DL-117...119).

## 5. LLM wiring

- Aliases from `packages/llm` (`LlmAlias`), spend guard `SpendGuard`, ledger via `UsageSink`.
- Replay/recorded fallback labelled `FB-01 "Recorded fallback * model call"` (workflow-and-ui-demo.md).

## 6. Known limitations / open items

- Analyst no-finding signal handled by data issue.
- `runs_needed` is per finding, not per band.
- Batch receipts.
- Critic false-block gate not met on blind n=8.
- EX-02 blocked.
- Critic blind false-block: held-out 1 (n=8): 2/8; held-out 2 (n=31): 4/31, 3 of which appear to be label errors where the Critic correctly flagged "stalls at {{n:activation_rate}}" as an inverted measure (run once, no relabel; gate <=5% not met); Critic catch on blind sets 80/81.
- Messenger free_line (1.1.0, maxTokens 1,800): one call fits the 12k ARCH budget on alias small (about 7.1k; the call completed in both live chain runs). A repair fits only if the first exchange is not re-counted (about 9.1k by the prompt test arithmetic); the worker re-counts the first call, giving about 13k, so a repair on small would exceed 12k and fail closed. Repair path not measured live.
- Template fixed text carries no claims (messenger.template 1.1.0).
- Effort sweep: critic pinned medium; orchestrator low passed n=3 but ARCH high kept.
- packages/tool-gateway is merged as a development-only ToolGatewayPort adapter under TD-1-17/DL-124; DB-backed adapters and EX-02 are still open.
- DL-117...DL-119.

## 7. Acceptance checklist for LN-02

- [ ] Every port adapter passes contract-kit suite.
- [ ] Holdout exclusion verified on read outputs.
- [ ] Critic gate before send exercised (adverse path).
- [ ] Ask-mode approval points enforced.
- [ ] Spend guard + ledger rows present.
- [ ] Recorded fallback label survives rendering (DOD-04).

**TD-1-17 evidence (DL-124).** Merge `5c3a22a` implements and locally verifies the `ToolGatewayPort` row only: 21/21 targeted tasks, 11/11 gateway tests, uncached forced run 33/33 tasks and 854/854 tests; independent LN-05 replay and finding recheck PASS (session `ses_dd4537960ffeKhwUEEEvlRAQAe`). The suite covers token refusal, grants/scopes, strict I/O, idempotency, holdout-free read output and SHA-256-only receipts. Remaining port adapters and the Critic, Ask-mode, spend and fallback rows are not verified by this item, so the checklist stays open; the in-memory store is development-only and closes no gate.