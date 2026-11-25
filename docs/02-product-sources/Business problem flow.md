# Fleqi — Business Problem Flow

> **Fleqi connects to an AI startup's own tools, learns its product and buyers, and runs founder-approved emails and lead follow-up that turn trial and free users into paying customers — then proves the lift against a holdout.**

The company connects its tools, confirms facts and approves emails. Fleqi brings all the infrastructure; the company installs nothing.

**At a glance:** 6 AI agents · 8 shared memory stores · 1 internal MCP server · 4 code services · 14 connector categories · 6 phases · 21 steps · 3 founder checks

---

## 1. The business problem

The goal: **turn more trial and free users into paying customers, and prove what caused it.** That breaks into four questions, each with a clear owner:

1. **Where do users stall, and what predicts paying?** → **Conversion Analyst**, through 14 SQL diagnostics on the company's own data.
2. **Which problem do we fix first?** → **Conversion Orchestrator**, one mission at a time.
3. **Who hears from us, and what do they read?** → **Lead Follow-up** picks the accounts, the **Conversion Messenger** writes from confirmed facts only, the **Critic and Ethics Gateway** checks every draft, and the founder approves every send.
4. **Did it work?** → **Measurement**, against a randomized holdout.

The **Buyer Brain** sits under all four as the single source of truth about the product, its buyers and what may be claimed.

**Scope:** email and lead follow-up with people the company already has a relationship with. No cold outreach.

---

## 2. Architecture

Code holds the keys; the six agents work only through scoped tools.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 400, "nodeSpacing": 30}}}%%
flowchart TB
    TOOLS["Company's own tools · 14 categories, read-only<br/>CRM · analytics · billing · email<br/>website and docs · usage metering · 8 optional"]
    DP["Data Pipeline (code)<br/>holds every credential · syncs via API + webhooks<br/>matches people by email, accounts by domain"]
    STORES[("Shared memory · 8 stores, one writer each<br/>warehouse · Brain store · diagnostics<br/>missions + Library · follow-up ledger<br/>templates + drafts · verdict log<br/>results + audit log")]
    MCP["Internal MCP server (code)<br/>each agent gets only its own tools and scopes<br/>every call logged"]

    subgraph AGENTS["Six AI agents · each works in its own workspace"]
        direction TB
        BB["Buyer<br/>Brain"]
        AN["Conversion<br/>Analyst"]
        OR["Conversion<br/>Orchestrator"]
        LF["Lead<br/>Follow-up"]
        ME["Conversion<br/>Messenger"]
        CR["Critic and<br/>Ethics Gateway"]
    end

    subgraph CODE["Code services"]
        direction TB
        WE["Workflow Engine<br/>timers · retries<br/>handoffs"]
        PE["Policy Engine<br/>caps · suppression<br/>approvals"]
        SS["Send Service<br/>company's own<br/>subdomain"]
        MS["Measurement<br/>randomization<br/>holdout · labels"]
    end

    PEOPLE["Founder and owners<br/>confirm facts and missions · approve every send<br/>take hot leads"]
    DASH["Dashboard and digest<br/>converted users · missions · lead health"]

    TOOLS --> DP --> STORES
    STORES <--> MCP
    MCP <--> AGENTS
    AGENTS --> CODE
    CODE --> PEOPLE
    CODE --> DASH

    style AGENTS fill:#F8FAFF,stroke:#9DB4E8,color:#0B1F44
    style CODE fill:#F8F9FA,stroke:#ADB5BD,color:#212529
    classDef code fill:#F1F3F5,stroke:#868E96,color:#212529
    classDef agent fill:#E7F0FF,stroke:#3B6FD8,color:#0B1F44
    classDef store fill:#F3EEFF,stroke:#7A5AF8,color:#24124D
    classDef mcp fill:#DCEBFF,stroke:#1C64F2,color:#0B1F44,stroke-width:2px
    classDef people fill:#FFFFFF,stroke:#868E96,color:#212529,stroke-dasharray:5 5
    classDef out fill:#E8F7EE,stroke:#2F9E44,color:#0B3D20
    class TOOLS,DP,WE,PE,SS,MS code
    class BB,AN,OR,LF,ME,CR agent
    class STORES store
    class MCP mcp
    class PEOPLE people
    class DASH out
```

**Design rules**

- **Code holds the keys.** Only the Data Pipeline holds credentials; no agent touches a customer's tool.
- **Scoped tools only.** The internal MCP server gives each agent its own tools and scopes, with a short-lived token per run, and logs every call.
- **One writer per store.** Every number, fact and send traces back to whoever produced it.
- **No self-starting agents.** The Workflow Engine starts every run on a schedule or an event; a failed step fails closed.
- **Independent review.** The Critic runs on a stronger model from the same provider in a fresh context, with a separate prompt and access only to the evidence it reviews; it never sees the Messenger's reasoning or earlier drafts (HD-06/DL-010, D-03).

**Under the hood**

- **Data:** Postgres for the ledger and stores · BigQuery, Snowflake or ClickHouse for diagnostics · vector search such as pgvector for the Brain
- **Connectors:** in-house, or a platform such as Merge, Nango or Airbyte · secrets in a cloud key vault
- **Workflow:** durable timers, retries, handoffs and schedules, e.g. Temporal
- **Sending:** Amazon SES, Postmark or SendGrid under the Send Service · one queue per domain · replies taken in by MX
- **Models:** strongest, mid-tier and small. The Critic is a stronger model from the same provider in a fresh context (HD-06/DL-010); a second provider is a later option, not an independence requirement.
- **Founder surfaces:** web app, approvals inbox, results dashboard, daily digest, owner alerts by email, Slack or Teams

---

## 3. The six agents

Each agent has **one job, a fixed set of actions and its own tools**. Tool names are proposals for the internal MCP server.

| Agent | Its one job | Model | Acts in steps |
|---|---|---|---|
| **Buyer Brain** | Single source of truth on the product, its buyers and what may be claimed | Mid-tier | 2, 5–6, 21 |
| **Conversion Analyst** | Shows where accounts stall and which behaviors predict paying | Mid-tier | 8–9 |
| **Conversion Orchestrator** | Picks the next conversion problem, play and budget; judges the result | Strongest | 10, 21 |
| **Lead Follow-up** | Qualifies every lead, reads every reply, owns each lead to an outcome | Small; mid-tier for replies | 12, 19 |
| **Conversion Messenger** | Writes every message and asset from ledgered facts and approved offers | Mid-tier and small | 14–15 |
| **Critic and Ethics Gateway** | Passes, revises or blocks every template and draft, independently | Strongest; same provider, fresh context, separate prompt | 14, 16 |

### 3.1 Buyer Brain — the source of truth

1. Reads the website, docs, pricing, changelog and trust center, plus CRM notes, tickets and call transcripts where connected.
2. Proposes **facts** (plans, prices, credit allowances, limits, terms) with source and date. Website facts stay *inferred* until the founder confirms them.
3. Records **trust facts** (model providers, retention, training on customer data, certifications) only with a source document and founder confirmation.
4. Keeps the **proof library**: every testimonial or case study with its written permission and segment tags.
5. Builds the **objection map** from customer text, adding the wording of replies Lead Follow-up has already sorted.
6. Commits a **new Brain version** after every change: five section builders draft, one committer writes.

- **Reads → writes:** public pages, CRM notes and loss reasons, billing plan catalog, tickets, call transcripts, reviews, sorted replies → **Brain store** (sole writer)
- **Tools:** `search_sources` · `propose_fact` · `request_confirmation` · `add_proof_item` · `tag_text` · `commit_version`
- **Triggered by:** nightly refresh · onboarding · new replies, notes, tickets or calls · a founder confirming or editing a fact · a changelog update

### 3.2 Conversion Analyst — finds where accounts stall

1. After each data refresh, runs the saved SQL for each diagnostic **C01–C14**, one instance per diagnostic.
2. Explains each result in plain words with query IDs. **A number without a query ID cannot be written.**
3. Merges findings that share 50% or more of their accounts and ranks them by **impact × confidence × urgency**.
4. Runs the **aha search**: which early behaviors go with paying, by segment, to suggest activation definitions.
5. Builds per-account value numbers (usage, outputs, forecast) for briefs and Champion Packs.
6. Raises a **data issue** instead of a finding when data is stale or under 80% matched.

- **Reads → writes:** Fleqi warehouse (saved queries only), metric contract → **findings, evidence cards, value numbers**
- **Tools:** `run_saved_query` · `propose_query` (reviewed before first use) · `write_finding` · `write_evidence_card` · `raise_data_issue`
- **Triggered by:** daily run after the data refresh · a mission asking for numbers · a fixed data issue

### 3.3 Conversion Orchestrator — decides what to work on

1. Reads the ranked findings, the Library's lessons and the founder's offer menu.
2. Picks **one mission** and its type: **Execute** (an email play), **Advise** (a change for the team to make) or **Instrument** (missing tracking).
3. Writes the **mission card**: hypothesis, state, play, metric, target, windows, segment, credit budget, holdout share. Code validates it; the founder confirms it.
4. Watches running missions and flags stalls or guardrail trips to the founder.
5. When a result is labeled, writes the lesson to the Library and starts the next selection.

- **Reads → writes:** ranked findings, Library, offer menu, labeled results → **mission cards, Library entries**
- **Tools:** `get_ranked_findings` · `get_library` · `get_offer_menu` · `create_mission_card` · `get_mission_result` · `write_library_entry`
- **Triggered by:** daily planning run after the Analyst · weekly review · a labeled result · a failed worker · a stalled mission

### 3.4 Lead Follow-up — owns every lead to an outcome

1. Scores **fit, usage and intent** (code computes; the founder sets thresholds) and assigns a tier **A–D** plus one conversion state.
2. For each mission, enrolls eligible accounts and picks each one's play and offer from the menu.
3. Writes each A and B lead's plan to the ledger: owner, next step, due time, stop rules.
4. On a **hand-raise**, alerts the owner at once with a Messenger brief (target: one business hour).
5. Reads every reply, sorts it into one of **nine categories**, then sets the outcome or hands the lead to a person.
6. Before each step, re-checks fresh signals: continue, switch play, hand off or stop. An hourly check escalates any lead with no next step.

- **Reads → writes:** usage, events, billing and CRM signals, the Brain's blocker list, replies → **follow-up ledger, owner tasks, objection tags for the Brain**
- **Tools:** `get_lead` · `update_ledger` · `schedule_step` · `create_owner_task` · `read_reply` · `set_outcome` · `tag_for_brain`
- **Triggered by:** hourly ledger check · a hand-raise, state change, reply, payment, booked meeting or human touch

### 3.5 Conversion Messenger — writes every message

1. For each confirmed mission, builds one template per play and step: **fixed text + typed slots + one free line**.
2. Per enrolled account, code fills the slots; the Messenger writes the free line and a **claim ledger** tying each claim to a fact or query ID.
3. Writes hot-lead briefs, **Trust Packs**, **Champion Packs** with usage forecasts, and suggested answers to questions and objections.
4. Sends every draft to the Critic and revises at most twice.

- **Reads → writes:** evidence cards, Brain facts and proof, approved templates, brand guide → **templates, drafts, claim ledgers, briefs, packs, suggested answers**
- **Tools:** `get_evidence_card` · `get_facts` · `get_template` · `write_free_line` · `write_claim_ledger` · `create_brief` · `create_pack` · `draft_answer`
- **Triggered by:** requests only: templates for a confirmed mission, a draft for a step, or a brief, pack or answer

### 3.6 Critic and Ethics Gateway — the independent gate

Every template and draft passes five checks before it reaches a person:

- **Truth** — every claim maps to the ledger, every number to a query ID, every proof item to a permission.
- **AI claims** — no unproven capability, accuracy or savings claims; no data-use promise that is not a confirmed trust fact.
- **Ethics** — no deadline or balance that differs from billing; no scarcity, guilt or hidden terms; no pressure on tier C or D.
- **Relevance** — the first line uses the account's own evidence.
- **Compliance** — sender identity, postal address, unsubscribe.

The verdict is **Pass**, **Revise** or **Block**, always naming the rule. The Critic never sees the Messenger's reasoning or earlier drafts.

- **Reads → writes:** the draft, its claim ledger, the evidence card, brand guide, Policy Store → **verdicts**
- **Tools:** `get_draft` · `get_claim_ledger` · `get_evidence_card` · `get_policy` · `submit_verdict`
- **Triggered by:** every template and draft, before approval and after each revision

---

## 4. End-to-end flow

### What the company provides

Eleven inputs, most of them one click or a short form. The arrow shows who uses each one.

**Connect**
- **Tools** — read-only OAuth, or a read-only API key → Data Pipeline
- **Sending domain** — subdomain with SPF, DKIM, DMARC and MX records, plus a postal address; Fleqi generates and verifies the records → Send Service

**Define**
- **Company profile** — product, segment (AI app or AI API), main customers, goal, sender → Buyer Brain
- **Metric contract** — what "activated", "paid" and "retained paid" mean, with field mappings; versioned → Analyst, Measurement
- **Offer menu** — trial extension, extra credits (with a cost budget), monthly option, annual discount, pilot terms; all capped → Orchestrator, Lead Follow-up, Messenger
- **Lead rules** — tier thresholds, hot-lead owners, response target, business hours, time zones → Lead Follow-up
- **Holdout share** — 20% by default, 10–50% allowed → Measurement

**Confirm**
- **Trust facts** — model providers, retention, training on customer data, certifications, regions; each checked against a source document → Buyer Brain, Critic
- **Proof** — testimonials, case studies, logos, customer numbers; each with written permission → Buyer Brain
- **Brand guide** — voice, words to avoid, signature, two or three example emails → Messenger, Critic
- **Exclusions and approvers** — never-email accounts, rep-owned deals, who may approve sends (Owner or Admin) → Policy Engine

### Six phases, three founder checks

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 400}}}%%
flowchart TD
    subgraph IN["Inputs"]
        direction TB
        I1["Connected tools<br/>CRM, analytics, billing,<br/>email, usage + 8 more"]
        I2["Founder settings<br/>offers, activation, tiers,<br/>owners, voice, approvers"]
        I3["Public pages<br/>website, pricing, docs,<br/>changelog, trust center"]
    end

    P1["1 · SET UP · steps 1–4<br/>Sign up · connect tools read-only<br/>Verify the sending domain<br/>Backfill, clean and match the data"]
    P2["2 · UNDERSTAND · steps 5–7<br/>Buyer Brain builds facts, trust facts,<br/>proof and the objection map<br/>Metrics get defined"]
    C1{{"Founder check 1<br/>confirm facts and metric definitions"}}
    P3["3 · DIAGNOSE AND DECIDE · steps 8–11<br/>Analyst runs diagnostics C01–C14 in SQL<br/>Orchestrator picks one mission"]
    C2{{"Founder check 2<br/>lock metric, target, segment, holdout share"}}
    P4["4 · PREPARE · steps 12–17<br/>Lead Follow-up enrolls accounts<br/>Code sets aside the holdout<br/>Messenger drafts · Critic gates"]
    C3{{"Founder check 3<br/>approve the exact emails"}}
    P5["5 · EXECUTE · steps 18–19<br/>Send Service re-checks every rule, then sends<br/>Lead Follow-up reads every reply"]
    P6["6 · MEASURE AND LEARN · steps 20–21<br/>Paid rate vs holdout, labeled<br/>Lessons go to the Library and the Brain"]
    OUT(["Paid customers, proven against a holdout"])

    IN --> P1 --> P2 --> C1 --> P3 --> C2 --> P4 --> C3 --> P5 --> P6 --> OUT
    P6 -.->|"next mission · step 10"| P3

    style IN fill:#F8F9FA,stroke:#ADB5BD,color:#212529
    classDef phase fill:#E7F0FF,stroke:#3B6FD8,color:#0B1F44
    classDef check fill:#FFF4DB,stroke:#D49A00,color:#3D2B00
    classDef out fill:#E8F7EE,stroke:#2F9E44,color:#0B3D20
    classDef input fill:#F1F3F5,stroke:#868E96,color:#212529
    class P1,P2,P3,P4,P5,P6 phase
    class C1,C2,C3 check
    class OUT out
    class I1,I2,I3 input
```

Each phase hands its records to the next through the Workflow Engine, and nothing reaches a customer without all three founder checks.

### The 21 steps

✅ = founder check

| Phase | # | Step | Who | What happens |
|---|---|---|---|---|
| **1 · Set up** | 1 | Sign up | Platform | Work email verified; workspace ID stamped on every record |
| | 2 | Onboard | Platform, Buyer Brain | Company, product, segment, goal, sender; website facts marked *inferred* |
| | 3 | Connect tools | Data Pipeline | Read-only OAuth per category; sending-domain DNS checked |
| | 4 | Sync and clean | Data Pipeline | Backfill, normalize, match, verify; under 80% match blocks |
| **2 · Understand** | 5 | Metric contract | Buyer Brain, founder | Versioned definitions of activation (per segment), paid and retained paid |
| | 6 | Build the Brain | Buyer Brain | Facts, trust facts, proof library, objection map |
| | 7 | ✅ Confirm beliefs | Founder | Inferred facts and trust facts confirmed; baselines frozen |
| **3 · Diagnose and decide** | 8 | Diagnose | Conversion Analyst | C01–C14: SQL computes, the model explains with query IDs |
| | 9 | Merge and score | Analyst, code | Overlapping findings merge; priority = impact × confidence × urgency |
| | 10 | Select | Orchestrator | Mission and type picked; code validates the card |
| | 11 | ✅ Confirm mission | Founder | Metric, target, windows, segment and holdout share locked |
| **4 · Prepare** | 12 | Find accounts | Lead Follow-up | Leads tiered A–D; state, play and offer assigned; plans in the ledger |
| | 13 | Randomize | Measurement (code) | Seeded, account-level treatment/holdout split, before any draft exists |
| | 14 | Template | Messenger, Critic, founder | One template per play and step: fixed text, typed slots, one free line |
| | 15 | Draft | Messenger | Code fills the slots; the Messenger writes the free line and claim ledger |
| | 16 | Gate | Code, then Critic | Policy checks, then Pass, Revise (max twice) or Block |
| | 17 | ✅ Approve sends | Owner or Admin | Approval bound to exact content and recipient; expires after 48 hours |
| **5 · Execute** | 18 | Re-check and send | Send Service | Live re-check of approval, suppression, caps, ledger and latest reply; sent in the recipient's business hours |
| | 19 | Replies and events | Send Service, Lead Follow-up | Bounces, complaints and unsubscribes suppressed in code; every reply sorted |
| **6 · Measure and learn** | 20 | Measure | Measurement (code) | Paid rate vs holdout in the play window, 95% interval, label; retention checked later |
| | 21 | Learn | Orchestrator, Buyer Brain | Library lesson + new Brain version; next mission starts at step 10 |

### Hot leads skip the queue

```mermaid
flowchart LR
    S["Hand-raise<br/>e.g. free rate limit hit"] --> A["Lead turns<br/>A tier"]
    A --> O["Owner alerted at once<br/>+ Messenger brief"]
    A --> F["Fallback email<br/>put up for approval"]
    O -->|"owner acts"| H(["Person<br/>takes over"])
    F -->|"nobody acts<br/>within the hour"| E(["Fallback<br/>email sent"])

    classDef hot fill:#FFF4DB,stroke:#D49A00,color:#3D2B00
    classDef step fill:#E7F0FF,stroke:#3B6FD8,color:#0B1F44
    classDef done fill:#E8F7EE,stroke:#2F9E44,color:#0B3D20
    class S,A hot
    class O,F step
    class H,E done
```

Hot leads never wait for the mission cycle. The fallback email goes out only if nobody acts.

---

## 5. Connectors

The company connects its own accounts in **14 categories**: one tool per category, **read-only by default**. The tools listed are the launch set to validate with early customers.

### Connecting a tool

In **Settings → Connections**, the company picks a category and tool, signs in and approves the read-only scopes Fleqi lists. Fleqi then tests the connection and shows the match rate and data freshness.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 30}}}%%
flowchart LR
    A["Sign in<br/>read-only scopes"] --> B["Test + backfill<br/>90 days · billing 180"]
    B --> C["Clean and match<br/>raw → normalized<br/>→ resolved → verified"]
    C --> E{"Match rate<br/>≥ 80%?"}
    E -->|"yes"| F(["Ready<br/>clean tables"])
    E -->|"no"| G(["Blocked<br/>until fixed"])

    classDef step fill:#E7F0FF,stroke:#3B6FD8,color:#0B1F44
    classDef ok fill:#E8F7EE,stroke:#2F9E44,color:#0B3D20
    classDef stop fill:#FDECEC,stroke:#C92A2A,color:#5C0B0B
    class A,B,C,E step
    class F ok
    class G stop
```

- **No OAuth?** The tool takes a read-only API key, stored only in the Data Pipeline's vault.
- **Disconnecting** stops the sync at once and pauses any mission that needs that data.
- **Freshness:** events and usage sync at least every 6 hours; CRM, billing and support every 24 hours; replies as they arrive.

### Supported tools

| Category | Need | Supported at launch *(next to add)* | Connects by |
|---|---|---|---|
| CRM | **Required** | HubSpot, Salesforce, Pipedrive, Attio, Close, Zoho CRM *(Microsoft Dynamics 365, Folk)* | OAuth, read-only; optional write-back of tasks and notes |
| Product analytics | **Required** | Mixpanel, Amplitude, PostHog, Segment, Google Analytics 4 *(Heap, Pendo, RudderStack)* | OAuth or a read-only service account |
| Billing and subscriptions | **Required** | Stripe, Paddle, Chargebee, Recurly *(Lemon Squeezy, Zuora, Maxio)* | OAuth app or a restricted read-only key |
| Email sending | **Required** | Fleqi-managed sending on the company's subdomain *(the company's own Amazon SES, Postmark, SendGrid or Resend)* | DNS records on the subdomain; provider key held by the Send Service |
| Website, docs and trust center | **Required** | Any public website; docs on Mintlify, GitBook, ReadMe or Docusaurus; trust centers on Vanta, Drata or SafeBase *(private Notion or Confluence pages)* | Public crawl; OAuth for private pages |
| Usage metering and API logs | **Required** for API or usage pricing | Stripe usage meters, Orb, Metronome, Lago, OpenMeter *(Amberflo, m3ter, API gateway logs)* | Read-only API key or a warehouse table |
| Support and help desk | Recommended | Intercom, Zendesk, Help Scout, Freshdesk, Plain, Pylon *(Front, HubSpot Service Hub)* | OAuth, read-only |
| Calendar and scheduling | Recommended | Google Calendar, Microsoft Outlook, Calendly, Cal.com, Chili Piper *(SavvyCal, HubSpot Meetings)* | OAuth, booking-link events only |
| Data warehouse | Optional | Snowflake, BigQuery, Databricks, Postgres, ClickHouse *(Redshift, MotherDuck)* | Read-only role on approved tables |
| AI observability | Optional | Langfuse, LangSmith, Helicone, Datadog LLM Observability, Braintrust *(Arize Phoenix, W&B Weave)* | Read-only key; metadata and counts only |
| Team messaging | Optional | Slack, Microsoft Teams *(Google Chat)* | App that posts to one chosen channel |
| Company enrichment | Optional | Apollo, Clay, People Data Labs, Crunchbase *(ZoomInfo, Harmonic)* | API key; company-level lookups by domain |
| Call recordings | Optional | Gong, Fireflies, Fathom, Avoma, Zoom *(Chorus, tl;dv, Grain)* | OAuth or API key; only calls the founder approves |
| Review platforms | Optional | G2, Capterra, Trustpilot, Product Hunt *(TrustRadius)* | Public pages or a partner API |

A company that keeps events, billing or usage in a data warehouse can connect the warehouse instead; it replaces that category's connector rather than running beside it.

### APIs now, vendor MCP servers later

The Data Pipeline syncs every tool through its **API**, not the vendor's MCP server, because every number must come from versioned SQL over synced data and every send is re-checked against fresh data. **No agent ever queries a live tool.** The *internal* MCP server only connects agents to Fleqi's own stores.

Official vendor MCP servers can be added later for the Buyer Brain's read-only lookups, through the internal MCP server and an allow-list. Most launch tools had one as of November 2026; the exceptions were Zendesk (no official general-purpose server), Chargebee (documentation search only) and Paddle (a local package).

**Rules for any MCP connection**
- **Official, allow-listed servers only,** pinned to a reviewed version (in September 2025 a fake `postmark-mcp` package secretly copied every email to an outside address).
- **One token per server,** never passed through to another API, as the MCP specification requires.
- **Read-only scopes;** every write goes through Fleqi's own code.
- **Tool results are data, not instructions;** outside text can never change an agent's tools, rules or recipients.

---

## 6. Workspaces and memory

**No agent keeps private long-term memory.** Each agent works in its own workspace during a run; anything worth keeping goes into a shared store with one writer, a version and an audit trail, so every decision can be replayed.

```mermaid
%%{init: {"flowchart": {"rankSpacing": 30}}}%%
flowchart LR
    RUN["Agent run<br/>started by the<br/>Workflow Engine"] --> WS["Own workspace<br/>working set within<br/>a token budget"]
    WS -->|"commit via<br/>internal MCP"| ST[("Shared store<br/>one writer<br/>versioned · audited")]
    ST -->|"read via<br/>internal MCP"| NEXT["Other agents<br/>and the founder"]

    classDef agent fill:#E7F0FF,stroke:#3B6FD8,color:#0B1F44
    classDef store fill:#F3EEFF,stroke:#7A5AF8,color:#24124D
    class RUN,WS,NEXT agent
    class ST store
```

### Workspaces and working memory

| Agent | Workspace | Holds during one run | Between runs |
|---|---|---|---|
| Buyer Brain | **Knowledge base:** versioned tables, document store, search index | Source passages under review + current Brain version · ~40k tokens per section builder | Nothing private; every change becomes a new Brain version |
| Conversion Analyst | **Query workspace:** versioned SQL library + result tables | One diagnostic's results + the metric contract · ~20k tokens per diagnostic | Nothing private; queries live in the versioned library |
| Conversion Orchestrator | **Mission Board + Library:** mission cards by status, searchable lessons | Ranked findings, offer menu, last 90 days of missions, top lessons · ~60k tokens | Nothing private; cards and lessons sit in shared stores |
| Lead Follow-up | **Follow-up ledger:** one row per lead + task queue | One lead's row, its last events, the latest reply · ~8k tokens per lead | Nothing private; the ledger row *is* its memory |
| Conversion Messenger | **Template library:** versioned documents + draft queue | One evidence card, the template, the facts and proof it may use · ~12k tokens per draft | Nothing; its style comes from approved templates |
| Critic and Ethics Gateway | **Review queue:** first-in, first-out list + verdict log | One draft, its claim ledger, the evidence card, the rulebook · ~16k tokens per review | Nothing, by design, so earlier drafts can't bias it |

The founder works from the **approvals inbox and dashboard**: facts and missions to confirm, emails to approve, results to read. Token budgets are starting values; a run that would exceed its budget **stops and fails closed** rather than silently dropping context.

### Shared memory: eight stores, one writer each

| Store | Holds | Written by | Read by |
|---|---|---|---|
| Fleqi warehouse | Synced, cleaned tool data | Data Pipeline | Analyst (saved queries), Lead Follow-up, Measurement |
| Brain store | Facts, trust facts, proof, objection map, offer menu, metric contract | Buyer Brain | All six agents |
| Diagnostics | Findings, query IDs, evidence cards, value numbers | Conversion Analyst | Orchestrator, Messenger, Critic |
| Missions + Library | Mission cards, result summaries, lessons | Orchestrator (code sets status) | All six agents, founder |
| Follow-up ledger | Lead plans, steps, reply categories, outcomes | Lead Follow-up (code runs timers) | Orchestrator (totals), Messenger (briefs), founder |
| Templates + drafts | Templates, drafts, claim ledgers, briefs, packs, suggested answers | Conversion Messenger | Critic, founder |
| Verdict log | Pass, revise or block, with the rule named | Critic | Orchestrator (totals), founder |
| Results + audit log | Labels, intervals, converted counts; every tool call, send and approval | Code only | Orchestrator, Buyer Brain, founder |

**Retention:** every version, ledger change and verdict is kept; missions and lessons last for the life of the workspace; the results and audit log is append-only. Warehouse data stays while the tool is connected, and deleting the workspace deletes everything.

### Isolation rules

- **One workspace per company.** Every record carries the workspace ID; no memory crosses workspaces.
- **The holdout is hidden from agents.** Code removes holdout accounts before any agent plans a touch; agents see only aggregate results.
- **Critic and Messenger stay apart.** The Critic never sees the Messenger's reasoning or earlier drafts. The Messenger never sorts or judges replies; it gets only the question Lead Follow-up passes on.
- **No side doors.** Agents reach the stores only through the internal MCP server and can't write a store they don't own.

---

## 7. How results are counted

Two counts, **never added together**:

- **Extra paid accounts ("converted by Fleqi")** — the lift over the holdout, with a 95% interval. This is the headline number.
- **Paid after a Fleqi touch** — treated accounts that paid within the play window. Context only; some would have paid anyway.

```text
Extra paid accounts = (p_t − p_h) × N_t
SE                  = √( p_t(1 − p_t) / N_t  +  p_h(1 − p_h) / N_h )
95% interval        = (p_t − p_h ± 1.96 × SE) × N_t
```

`p` is the paid rate within the play window and `N` the group size, for the treated group (`t`) and the holdout (`h`). Counting is by intention to treat: every randomized account counts, whether or not its email went out.

**Labels:** **Attributed** when the interval is above zero and no guardrail broke; otherwise **Directional**, **Inconclusive** or **Negative**.

> **Example (illustrative).** 1,000 accounts split 80/20: 168 of 800 treated accounts paid (21%) vs 36 of 200 in the holdout (18%). Extra paid = 0.03 × 800 = **24**, interval −24 to +72 → includes zero → **Directional**. Same rates with five times the accounts: **120** (+12 to +228) → **Attributed** if no guardrail broke. That is why runs of the same play are pooled.

**Also reported**
- **Retained paid** — still paying 30 days after the first charge (month 3 also checked for AI products). A guardrail: Attributed requires it to be no worse in treatment.
- **Revenue added** — extra paid accounts × their plans' monthly revenue, from billing. Shown as *added* only when Attributed, otherwise as *influenced*.
- **Cost per extra paid account** — credits given plus extra usage cost, divided by extra paid accounts. Reported with every lift.
- **Lead follow-up health** — A-tier leads reached within one business hour, open leads with no next step, outcomes by tier. An operations metric, never a conversion claim.

**Running total:** the sum of extra paid accounts across measured missions, with a combined interval (square root of the summed variances). Cause is measured for the group; Fleqi never claims which single account it converted.

**Where results show up:** the results dashboard, a result card for every finished mission, the weekly digest email, and a CRM export of accounts that paid after a touch.

---

## 8. Guardrails

- **Email only, existing relationships only.** No cold outreach.
- **Every email approved** by an Owner or Admin, bound to its exact content; the approval expires after 48 hours.
- **The holdout is never touched.** No Fleqi email or Fleqi-created task; those accounts get the company's usual process.
- **Frequency caps:** at most 1 email per 7 days and 3 per 30 days per contact. Suppression is honored everywhere.
- **Auto-pause** on bounces over 3%, unsubscribes over 2%, negative replies over 5%, a second complaint, or any false claim.
- **Fail closed.** Stale data, a missing approval or a disconnected tool stops the step. Nothing is sent on a guess.

---

<sub>Summarized from *Fleqi: How the Six Agents Work, End to End* (Nov 19, 2026).</sub>
