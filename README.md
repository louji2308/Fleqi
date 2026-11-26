# Fleqi

> **Durable rule — two-track build.** **Track A = the six AI agents** (Conversion Orchestrator + worker agents; prompts, output schemas, agent run loop, Critic prompts) — **you code, I never touch it (DL-085)**. **Track B = everything else** (frontend, backend, code services, data/contracts, infra, tests, demo) — **I build it with worktrees + subagents (DL-086)**. I announce before any AI-agent step. Parallel work = one worktree/branch per TD item, lead merges one by one, QA reruns each merge (DL-084). Full record: `TODO.md` top banner + DL-082–086 in `docs/04-delivery/hackathon.md`.

Navigation index only. This file adds no authority, criteria, evidence or claims. For rules, read `AGENTS.md`; for status, read `TODO.md`.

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
