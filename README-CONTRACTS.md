# Fleqi contract packet (draft v0.1.1)

**Item:** TD-1-02 · **Lane:** LN-01 lead/integration · **Status:** draft for consumer feedback
**Version:** `0.1.1` (`CONTRACT_VERSION` in `packages/domain/src/version.ts`)

This is the WV-0 typed contract packet: the shared shapes a producer and consumer must agree on before GATE-01. It contains schemas and fixtures only. It contains no product behaviour, no DB GRANT statements or migrations, and no AI-agent code.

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

`pnpm -r test` runs the Vitest suite in `packages/domain/test/contracts.test.ts`. Turbo equivalents are `pnpm typecheck`, `pnpm test` and `pnpm build`.

## Version policy (LN-08)

- Consumers record the `CONTRACT_VERSION` they compiled against.
- Any shared-shape change after freeze bumps the version, notifies every consumer and needs each compatibility acknowledgement or migration plan.
- Adding a field is a version change. Renaming or removing one is a breaking change.
- The draft is not frozen until GATE-01; consumer feedback is expected on this packet.

## Deliberate non-goals

- **No AI-agent files.** This tree contains no `packages/prompts/**`, no `apps/worker/src/agents/**` and no `apps/` code. Track B only.
- **No frozen list duplicated.** ARCH §16.6 freezes 44 tools and 46 tool grants. This packet exports the counts (`FROZEN_TOOL_COUNT`, `FROZEN_TOOL_GRANT_COUNT`) and validates grant shape/duplicates, but the authoritative names stay in ARCH §4.3/§8.4 and the `packages/tool-gateway` snapshot test. Tool names in fixtures are `tool_0001`-style placeholders.
- **No production profile.** `EnvironmentIdentity.production` is the literal `false`; the packet describes the isolated nonproduction environment only.
- **No DB GRANT statements or migrations.** The packet includes the grant-matrix *shape* (`GrantMatrixSchema`) for validation only; catalogue grants, per-table ownership and migrations are TD-1-03/LN-02 work.

## Open points for consumer feedback

1. **F4 (open):** `RunTokenClaims.write_scopes` validates store names but cannot enforce that a scope is the agent's own store. The agent→store mapping is needed from TD-1-03/LN-02 before this can be a hard check.
2. **F5 (open):** `GrantLevelSchema` cannot express the analyst's "saved SQL via DuckDB" warehouse cell in ARCH §8.4. The authoritative matrix stays in `packages/tool-gateway`; this packet does not model that cell.
3. `RunTokenClaims` mirrors ARCH §6.3 exactly; consumers should confirm whether `mission_id` is optional for non-mission agents.
4. Event type/source enums are a draft classification; connector payload schemas stay with each connector.
5. `ErrorCode` starts from ARCH §7.7 and §6.3 plus reset/validation codes. Additions need an owner decision.
6. `EvidenceEntry` enforces DOD-08 identity separation structurally (different actor **and** lane). Confirm this matches the QA harness.
7. Runtime target is Node 22 LTS (TT §2). The build host used Node 24; `engines` allows `>=22` and the mismatch is recorded in the handoff.
