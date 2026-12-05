# @fleqi/web

The Fleqi SPA. Runs entirely on the client: no SSR and no runtime import of a
server package (ARCH §4.5, §13.8). Screens SC-01–SC-10 from
`docs/04-delivery/workflow-and-ui-demo.md` are wired against the versioned
Kestrel sample fixture through the `WorkspaceSource` seam
(`src/data/workspace.tsx`); a later phase implements the same seam over the API
client (`hc`).

## What is here now

| Screen | File | State |
|---|---|---|
| SC-01 Today | `src/screens/today.tsx` | sample state, empty mission state |
| SC-02 Setup | `src/screens/setup.tsx` | empty workspace, loaded sample, match gate |
| SC-03 Knowledge / Check 1 | `src/screens/knowledge.tsx` | confirm / edit / reject, baseline freeze |
| SC-04 Findings | `src/screens/findings.tsx` | diagnosis with query receipt drawer |
| SC-05 Missions / Check 2 | `src/screens/missions.tsx` | confirm / decline with reason, activity drawer |
| SC-06 Leads | `src/screens/leads.tsx` | assignment, treatment lead, aggregate holdout check |
| SC-07 Approvals | `src/screens/approvals.tsx` | draft, claim ledger, verdict, revision diff, fresh verdict |
| SC-08 Check 3 | `src/screens/check3.tsx` | exact email, binding hash, confirm sheet, undo, second intent |
| SC-09 Settings | `src/screens/settings.tsx` | Ask mode, read-only policy receipts |
| SC-10 Results | `src/screens/results.tsx` | arms, integrity, estimate with interval, observed post-touch |

The Agents activity is a drawer inside SC-05/SC-07, never a separate tab.

## Honest limits

- Every value comes from the sample fixture (`src/data/fixture.ts`) and is
  labelled Simulated. Nothing here is a live call or production data.
- The estimate on SC-10 is a recorded example; `test/results-math.test.ts`
  recomputes it from the arm counts with the OF §5 formula so a typed winning
  label cannot slip in.
- The manifest digest is enforced by `test/fixture-integrity.test.ts`.
- This is screen development against recorded examples (allowed by the
  implementation plan), not a phase exit: no EX-03/04/05 or gate is claimed.
- A later API-backed source must keep the same `WorkspaceSource` interface and
  must not put business logic in the browser.

## Commands

```powershell
pnpm --filter @fleqi/web dev        # Vite dev server on :5173
pnpm --filter @fleqi/web test       # Vitest + Testing Library (jsdom)
pnpm --filter @fleqi/web typecheck  # tsc --noEmit
pnpm --filter @fleqi/web build      # production SPA bundle
```

`@fleqi/ui` must be built once before the first web run
(`pnpm --filter @fleqi/ui build`); Turbo does it automatically for
`pnpm exec turbo run ...`.
