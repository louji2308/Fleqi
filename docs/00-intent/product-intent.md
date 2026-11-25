# Fleqi — Product intent

| Item | Detail |
|---|---|
| **Status** | PROVISIONAL-IDEA — owner confirmation still open (DL-025, DL-030, DL-075) |
| **Owner** | Founder/entrant. The lead holds this provisional version until the entrant confirms or supplies the authoritative IDEA. |
| **Authority** | Intent only. This file does **not** define architecture, storage, model choice, delivery evidence or judging criteria. `docs/03-architecture/Architecture.md` is the sole architecture authority; `docs/01-competition/scope.md` owns competition scope. |
| **Sources** | `docs/02-product-sources/Business problem flow.md` §§1–3 (BPF); `docs/02-product-sources/ORCHESTRATOR_FLOW.md` §7 (OF); `docs/02-product-sources/Fleqi_Product_Roadmap.docx` “Product vision” and §2 (RM) |
| **Created** | 25 November 2026, document reorganisation commission (DL-075) |

## 1. The intended decision

Connect an AI startup’s own tools, understand its product and buyers, identify a conversion opportunity, run a founder-approved follow-up with existing free or trial users, and measure the incremental impact on paid conversion against a randomized holdout.

The user’s intended decision is **which stalled activation step to address next**, backed by a query and a denominator — not a general-purpose marketing agent.

Four questions structure the intent (BPF §1):

1. Where do users stall, and what predicts paying? → Conversion Analyst, on the company’s own data.
2. Which problem do we fix first? → Conversion Orchestrator, one mission at a time.
3. Who hears from us, and what do they read? → Lead Follow-up selects accounts; Conversion Messenger writes from confirmed facts only; Critic and Ethics Gateway checks every draft; the founder approves every send.
4. Did it work? → Measurement against a randomized holdout.

The Buyer Brain sits under all four as the single source of truth about the product, buyers and what may be claimed.

## 2. Intended boundary

- Email and lead follow-up **only** with people the company already has a relationship with. No cold outreach.
- The company connects its tools, confirms facts, confirms missions and approves every outbound email. Fleqi brings the infrastructure; the company installs nothing.
- The MVP is **Ask mode only**: one Execute mission, one play, one diagnostic, labelled sample data, and sends confined to verified test inboxes. It also shows the approval email and the settings screen.
- Numbers must be traceable to saved queries; claims in messages must map to confirmed facts. Sample-derived numbers are labelled Simulated wherever they are shown or exported.
- No real non-test send, spend, data deletion or publication follows from this intent alone. Such actions require the human authorisation in AGENTS.md ES-01.

## 3. Intended capability shape

Twelve functional modules in six phases; six specialised agents with fixed jobs and scoped tools; platform code holds credentials and enforces approval, policy, sending and measurement. Lead tiers are A–D; administration includes exactly eight shared memory stores with one writer each.

This is a statement of intended shape, not a claim that the product, a customer, a registered entrant or a measured uplift exists.

## 4. What this file is not

- Not the architecture: invariants, interfaces, store schemas and gateway contracts live in `docs/03-architecture/Architecture.md` and are not restated here.
- Not the competition scope: beats, MUST/SHOULD gates and submission artefacts live in `docs/01-competition/scope.md`.
- Not a delivery plan or ledger: `docs/04-delivery/implementation-plan.md` and `docs/04-delivery/TODO.md` own phases, exits and evidence.
- Not a claim of working behaviour, customers, revenue, eligibility or an award.

## 5. Confirmation still required

Until the entrant confirms, this remains PROVISIONAL-IDEA. Open items, in the order recorded in scope.md: the authoritative Fleqi IDEA and approval of this provisional intent; entry provenance and team; exact competition dates and portal specifications; evidence of demand, pricing and uplift; security review of messaging/data obligations; finalist venue constraints. Each unresolved item stays UNKNOWN until evidenced.
