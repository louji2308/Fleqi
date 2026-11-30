# Fleqi contract packet (draft v0.2.0)

**Item:** TD-1-02, TD-1-06 (A1.1) · **Lane:** LN-01 lead/integration · **Status:** frozen at GATE-01 (DL-115, 2026-11-27); consumer signatures at v0.2.0 recorded in `packages/contract-compat`
**Version:** `0.2.0` (`CONTRACT_VERSION` in `packages/domain/src/version.ts`). v0.2.0 is additive over v0.1.1 except the version literal (LN-08); every consumer fixture and test was re-signed at 0.2.0.

This is the typed contract packet: the shared shapes a producer and consumer must agree on before GATE-01. It contains schemas and fixtures only. It contains no product behaviour, no DB GRANT statements or migrations, and no agent runtime code. v0.2.0 adds the AI-agent layer contracts (tools, llm, verdict, slots, agent enums); prompts and the LLM port are not part of this packet.

## What a consumer opens

Governing sections are defined **once** in `CONTRACT_FAMILIES` (`packages/domain/src/version.ts`). The third column below names the family id there; `fixtures/packet.json` points at the same list instead of copying it.

| Family | Package file | Source list id |
|---|---|---|
| Event | `src/contracts/event.ts` | `event` |
| Run, tool call, grant | `src/contracts/run.ts` | `run-tool-grant` |
| Seed manifest | `src/contracts/seed.ts` | `seed` |
| Result and typed error | `src/contracts/result.ts` | `result-error` |
| Receipt | `src/contracts/receipt.ts` | `receipt` |
| Evidence index | `src/contracts/evidence.ts` | `evidence` |
| Environment identity | `src/contracts/environment.ts` | `environment` |
| Restricted reset | `src/contracts/reset.ts` | `reset` |
| Agent tools: 44 names, 46 grants, own-store map, per-tool I/O (v0.2.0) | `src/contracts/tools.ts` | `tools` |
| Model alias, effort, prompt ref, `llm_call`, alias preflight (v0.2.0) | `src/contracts/llm.ts` | `llm` |
| Critic verdict: model-facing submission and stored record (v0.2.0) | `src/contracts/verdict.ts` | `verdict` |
| Number slots and bindings (v0.2.0) | `src/contracts/slots.ts` | `slots` |
| Reply categories, conversion states, Brain sections, mission types, lead tiers (v0.2.0) | `src/contracts/enums.ts` | `agent-enums` |

Additive v0.2.0 items outside those files: branded agent-layer IDs in `ids.ts` and the four ARCH Appendix D error codes `E_AI_BUDGET_EXHAUSTED`, `E_PLAN_ENTITLEMENT`, `E_RATE_LIMITED`, `E_MATCH_RATE_LOW` in `result.ts`.

Every schema is Zod-first: parse at the boundary, never cast (TT §3). Each file exports the schema, its inferred TypeScript type and a doc comment naming the source section.

```ts
import {
  CONTRACT_VERSION,
  EventRecordSchema,
  validateContract
} from "@fleqi/domain";

const result = validateContract(EventRecordSchema, body, "event-ingest");
if (!result.ok) {
  // result.error is a typed ARCH §13.4 failure: code, what_failed,
  // what_was_protected, retryable, action, reference_id and failing paths.
  return result.error;
}
```

`validateContract` returns `{ ok: true, value }` or `{ ok: false, error }`. A rejected parse always uses `E_VALIDATION` and lists the failing paths.

## Fixtures

`packages/domain/fixtures/packet.json` is the index. Each family has at least one valid and one rejected example:

- `valid.*.json` must parse.
- `invalid.*.json` must be rejected **for the named reason**, not merely be malformed JSON. The test asserts the expected issue path.
- `packet.json` must list every fixture and stay at the same contract version.

Fixture values (IDs, counts, hashes) are structural placeholders, not product claims. The evidence fixture is a **shape example only**; it is not run evidence.

## Commands

```sh
pnpm install
pnpm -r typecheck
pnpm -r test
pnpm build
```

`pnpm -r test` runs the Vitest suites in `packages/domain/test/contracts.test.ts` (fixtures) and `packages/domain/test/agent-contracts.test.ts` (44 names, 46 grants, own-store, forbidden keys, verdict and slot rules). Turbo equivalents are `pnpm typecheck`, `pnpm test` and `pnpm build`.

## Version policy (LN-08)

- Consumers record the `CONTRACT_VERSION` they compiled against.
- Any shared-shape change after freeze bumps the version, notifies every consumer and needs each compatibility acknowledgement or migration plan.
- Adding a field is a version change. Renaming or removing one is a breaking change.
- The packet was frozen at GATE-01 (DL-115); later changes follow LN-08 with a version bump and every consumer's acknowledgement or migration plan.

## Deliberate non-goals

- **No AI-agent files in this packet.** The packet itself defines shared schemas only. Since DL-101 the repository does contain `packages/prompts/**`, `packages/llm/**` and `apps/worker/src/agents/**`; they are Track A, owned by LN-04/LN-06, and are not part of this contract packet.
- **Tool list (changed in v0.2.0).** v0.1.1 only exported the counts (`FROZEN_TOOL_COUNT`, `FROZEN_TOOL_GRANT_COUNT`) and kept names out. v0.2.0 adds `TOOL_NAMES` (exactly 44), `AGENT_TOOL_GRANTS` (exactly 46) and `TOOL_SPECS`, transcribed from ARCH §4.3 and ORCHESTRATOR_FLOW §3; `agent-contracts.test.ts` snapshots them. `ToolNameSchema` is unchanged (a loose snake_case string); `GrantedToolNameSchema` is the closed list. Older `tool_0001`-style fixtures stay valid.
- **Tool I/O authority.** The input and output Zod schemas in `TOOL_SPECS` are the authority for Track B
- **No production profile.** `EnvironmentIdentity.production` is the literal `false`; the packet describes the isolated nonproduction environment only.
- **No DB GRANT statements or migrations.** The packet includes the grant-matrix *shape* (`GrantMatrixSchema`) for validation only; catalogue grants, per-table ownership and migrations are TD-1-03/LN-02 work.

## Open points for consumer feedback

''s own store. The agent→store mapping is needed from TD-1-03/LN-02 before this can be a hard check.
2. **F5 (open):** `GrantLevelSchema` cannot express the analyst's "saved SQL via DuckDB" warehouse cell in ARCH §8.4. The authoritative matrix stays in `packages/tool-gateway`; this packet does not model that cell.
3. `RunTokenClaims` mirrors ARCH §6.3 exactly; consumers should confirm whether `mission_id` is optional for non-mission agents.
4. Event type/source enums are a draft classification; connector payload schemas stay with each connector.
5. `ErrorCode` starts from ARCH §7.7 and §6.3 plus reset/validation codes. Additions need an owner decision.
6. `EvidenceEntry` enforces DOD-08 identity separation structurally (different actor **and** lane). Confirm this matches the QA harness.
7. **v0.2.0 open points:** (a) read-tool `store` is the store the tool reads from; ARCH §8.4 gives agents only `T` on `results`, so `get_ranked_findings`, `get_measurability` and `get_mission_result` are tagged `results_audit` for the producer to confirm; (b) `independence_level` in `VerdictRecord` is the literal `tier` (ARCH §6.7 also names `family`); widening needs a decision tied to OD-01; (c) `get_offer_menu` and `get_policy` are tagged `platform_settings`.
8. Runtime target is Node 22 LTS (TT §2). The build host used Node 24; `engines` allows `>=22` and the mismatch is recorded in the handoff.
