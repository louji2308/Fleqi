# @fleqi/db — Fleqi database-facing derivations (TD-1-03, LN-02)

This package holds the backend-lane derivations that are already derivable
from the frozen draft contract packet (`@fleqi/domain`, packet v0.2.0 from
TD-1-02) and the architecture store catalogue. It is intentionally minimal and
does not invent duplicate schemas.

## Scope

- `src/migration-catalogue.ts` — versioned migration/catalogue snapshot
  (source: ARCH A8.2/A8.4, decision AD-27) plus the typed one-writer-per-table
  check that refuses a second writer (`E_ROLE_FORBIDDEN`).
- `src/seed.ts` — seed CLI inputs/outputs views (source, snapshot URI, SHA-256,
  row count, zone, expected counts, lineage), the UTC frozen as-of clock helper
  and the empty-workspace seed import gate.
- `src/assignment.ts` — assignment uniqueness key `(mission_id, account_id)`,
  duplicate-key detection and the draft-after-assignment ordering guard
  (`E_STATE_CONFLICT`).

## Explicitly not derivable here (recorded gaps for the independent reviewer)

- Snapshot bytes behind `snapshot_uri` and the manifest content hash.
- Recomputed expected counts from source rows.
- Generator-side assignment lineage beyond the frozen lineage links.

Concrete Drizzle table objects and migration SQL are backend migration work and
are deliberately not scaffolded in this package.

## Commands

```sh
pnpm install
pnpm -r typecheck
pnpm -r build
pnpm -r test
```
