# Fleqi

> **Durable rule — two-track build (current as of 2026-11-30).** **Track A = the six AI agents** (Buyer Brain, Conversion Analyst, Conversion Orchestrator, Lead Follow-up, Conversion Messenger, Critic & Ethics Gateway; prompts, output schemas, run loop, model layer, Critic prompts and evals). **Track B = everything else** (frontend, backend, code services, data/contracts, infra, tests, demo). **DL-101 superseded DL-085: the assistant builds both tracks under the user's ownership and approval**; the writer/Critic author separation (W/C), QA identity Q and the credential/spend ceiling rules in `TODO.md` still apply. Plan of record: `docs/04-delivery/agent-build-plan.md`; outcome: `docs/04-delivery/agent-build-report.md`. Parallel work = one worktree/branch per TD item, lead merges one by one, QA reruns each merge (DL-084). Publishing push and external actions stay with the user (ES-01). Full record: `TODO.md` top banner + DL-082–122 in `docs/04-delivery/hackathon.md`.

Navigation index only. This file adds no authority, criteria, evidence or claims. For rules, read `AGENTS.md`; for status, read `TODO.md`.

> **PRODUCT MODE (2026-12-09).** We are building the **real final product**, not a simulated test company. Real users, real workspace tenancy, real connected sources, real provider sends and real measured events. The Kestrel sample workspace is a labelled test fixture inside the product, never the product itself. `PRODUCT-TODO.md` §0 and phase P-6 are the live plan.

**Current code shape (2026-12-09):** `packages/{domain,llm,prompts,prompts/critic,policy,db,qa-harness,receipt-map,contract-compat,tool-gateway,workspace}`, `apps/{api,web,worker}/src` and `evals/{agents,critic,chain,injection,sweep,cost,recordings-index}` are present. The authoritative workspace list is `pnpm-workspace.yaml`. `packages/workspace` is the only writer: versioned SQLite read model, command layer, derived queries and receipts. `apps/api` serves it over REST + SSE; `apps/web` renders it. The demo workspace (Kestrel seed + simulated `advanceMission`) is scaffolding; the real product work — auth/tenancy, real connectors, real send/measurement, durable runner, design pass — is tracked in `PRODUCT-TODO.md` P-6. The sender adapter (`apps/sender`: exact MIME, pre-send re-checks, dry-run default, SES behind an explicit gate), the crawler (`apps/crawler`), and production hosting on Fly.io are present; the deployed instance is **https://fleqi-prod.fly.dev**.

## Run the product

```powershell
pnpm install
pnpm dev                                 # build servers, then API :4000 + worker + SPA :5173
node scripts/e2e.mjs                     # full walk twice from a clean database
```

`pnpm dev` is a one-command local run (`scripts/dev.mjs`): it builds `@fleqi/api`
and `@fleqi/worker`, starts the API, the durable job worker and the Vite SPA with
prefixed output, and stops all three on Ctrl+C.

The API starts from an empty database: the first account signs up in the SPA and
owns an empty live workspace. The Kestrel sample is loaded only by the explicit,
labelled action, so production never begins simulated. Configuration is validated
at boot (`FLEQI_DB_PATH`, `FLEQI_PORT`, `FLEQI_ORIGIN`, `FLEQI_SECURE_COOKIES`,
`FLEQI_SSE_HEARTBEAT_MS`); `/v1/health` is liveness and `/v1/ready` checks the
database and applied schema. Provider credentials live outside the repository
(see `remaining.md`). Product build status and evidence live in
`PRODUCT-TODO.md`; the sealed execution ledger is `TODO.md`.

## Tree

```
Fleqi/
├── AGENTS.md                     operating rules, lanes, IDs, prohibitions
├── README.md                     this index
├── TODO.md                       SEALED · execution ledger, TD/VP
└── docs/
    ├── 00-intent/
    │   └── product-intent.md     PROVISIONAL-IDEA; intent only, not architecture
    ├── 01-competition/
    │   ├── Create_AI_Agents_Championship_Dubai_Complete_Dossier.md   source register S1–S54, conflict ledger C1–C8
    │   ├── winners-playbook.md   SEALED · K/W/PT/MX/AC and evidence map
    │   └── scope.md              SEALED · BT/S-M/S-W/CUT/PC/ELIG/SUB
    ├── 02-product-sources/
    │   ├── Business problem flow.md        BPF · problem, agents, steps
    │   ├── ORCHESTRATOR_FLOW.md            OF · flow, plans, approvals, MVP
    │   ├── Fleqi_Product_Roadmap.docx      RM · MOD 01–12 owner, phases, metrics
    │   └── Fleqi-Product-Visualization.docx PV · brand and screen design handbook
    ├── 03-architecture/
    │   ├── Architecture.md       sole architecture authority · INV/CF/OD/AD/CMP/WF/RB/TH
    │   └── Tools_and_Technologies.md        TT · tools, grants, costs, D-exceptions
    ├── 04-delivery/
    │   ├── implementation-plan.md SEALED · PH/WV/EX/HP/GATE/BUF/SLIP
    │   ├── workflow-and-ui-demo.md SEALED · UF/SC/DS/SD/FB/VID/HOOK
    │   └── hackathon.md          append-only DL log, seal declarations and fingerprints
    └── 05-retired/
        └── modules-Fleqi.docx    frozen provenance only; MOD IDs resolved in RM §3 (DL-074)
```

## Start here

1. Read `AGENTS.md` §Re-anchor digest before any work.
2. Check `TODO.md` → Now / Next / Blocked and the latest phase.
3. Check the item’s trace line and the owner in the ID-identifier table before editing.
4. For sealed files, verify the fingerprint in `docs/04-delivery/hackathon.md` §“Sealed file fingerprints” before and after any change.

## Provenance notes

- The reorganisation moved files byte-identically into `docs/`; six planning files are sealed by content hash, not path. Content edits after the move were recorded in DL-071–DL-077 with controlled seal reopenings where required.
- `modules-Fleqi.docx` is retained for provenance, not as an active ID owner.
- `product-intent.md` is separate from `Architecture.md` by explicit decision (DL-075).
