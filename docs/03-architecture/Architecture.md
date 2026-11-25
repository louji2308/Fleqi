# Fleqi Architecture

The single authoritative description of how Fleqi is built: components and boundaries, data ownership, runtime behaviour, contracts, deployment, security, failure handling and the growth path.

## Contents

- [0. Document control](#0-document-control)
- [1. Architecture on one page](#1-architecture-on-one-page)
- [2. Drivers, constraints and non-goals](#2-drivers-constraints-and-non-goals)
- [3. Context and trust boundaries](#3-context-and-trust-boundaries)
- [4. Logical architecture and code structure](#4-logical-architecture-and-code-structure)
- [5. Physical architecture and deployment](#5-physical-architecture-and-deployment)
- [6. Agent runtime and Tool Gateway](#6-agent-runtime-and-tool-gateway)
- [7. Workflow engine and scheduling](#7-workflow-engine-and-scheduling)
- [8. Data architecture](#8-data-architecture)
- [9. State machines and invariants](#9-state-machines-and-invariants)
- [10. Approval, send and reply path](#10-approval-send-and-reply-path)
- [11. Measurement architecture](#11-measurement-architecture)
- [12. Ingestion and connectors](#12-ingestion-and-connectors)
- [13. External interfaces and access control](#13-external-interfaces-and-access-control)
- [14. Security architecture](#14-security-architecture)
- [15. Reliability, observability and operations](#15-reliability-observability-and-operations)
- [16. Scaling, cost and evolution](#16-scaling-cost-and-evolution)
- [17. Mapping tables](#17-mapping-tables)
- [Appendix A. Conflict and ambiguity register](#appendix-a-conflict-and-ambiguity-register)
- [Appendix B. Open Decisions](#appendix-b-open-decisions)
- [Appendix C. Decision log](#appendix-c-decision-log)
- [Appendix D. Naming registry](#appendix-d-naming-registry)
- [Appendix E. Traceability matrix](#appendix-e-traceability-matrix)
- [Appendix F. Glossary](#appendix-f-glossary)

## 0. Document control

This section decides the status, sources, conventions and sign-off of this file.
Depends on: nothing.

| Item | Value |
|---|---|
| Status | PROPOSED |
| Version | 0.9 (first complete draft) |
| Date | 25 November 2026 |
| Owner | CTO |

Sources consumed (short names are used in every tag).

| Tag | File | Version or date | Owns |
|---|---|---|---|
| BPF | Business problem flow.md | summarised 19 Nov 2026 | What Fleqi is, agent jobs, design rules, guardrail numbers |
| OF | ORCHESTRATOR_FLOW.md | undated; decisions tagged DECIDED, FIXED, CONFIRM, APPROVE | Behaviour, S1 to S21, plans, approvals, failure responses |
| TT | Tools_and_Technologies.md | v1.1, 20 Nov 2026, PROPOSED | Technology, standards, SLIs, cost, triggers, build order |
| RM | Fleqi_Product_Roadmap.docx | undated | Modules, MVP scope, phase order |
| PV | Fleqi-Product-Visualization.docx | final, 20 Nov 2026 | What the UI needs; founders' open decisions (PV §19) |
| MOD | modules-Fleqi.docx (retired) | undated | Historical module capabilities; MOD 01–12 now resolve in Fleqi_Product_Roadmap.docx §3 (DL-074) |

Conventions.

- Normative words follow RFC 2119 (MUST, MUST NOT, SHOULD, MAY); nothing else states a rule. Source tags look like [OF §4 S18] or [MOD 06]. A value without a tag is marked **Derived** (it follows from tagged facts, which are named) or **Proposed** (a Class 2 name or value this file introduces). Every name in Appendix D is Proposed.
- Times are UTC unless a sentence says local; a change to a frozen item (§16.6) needs an ADR in `docs/adr/` [TT §3]. IDs: CMP components, WF workflows, SM state machines, INV invariants, FM failure modes, TH threats, AD decisions, OD open decisions, CF conflicts. Each is defined once and never renumbered.
- "Internal MCP server" in BPF and OF and "Tool Gateway" in TT are the same component. This file calls it the **Tool Gateway** (CMP-02).

Who signs which part of this file.

| Who | Approves | Sections |
|---|---|---|
| CTO | The architecture | All |
| Founder | Every Open Decision | Appendix B |
| Counsel | Data handling, security and privacy controls | §3, §8, §14 |

## 1. Architecture on one page

This section decides what the parts are, how they fit, and which mechanism keeps each rule true.

Depends on: CMP-01 to CMP-13, INV-01 to INV-34.

**Summary.** Fleqi is a TypeScript monorepo shipped as five deployables on ECS Fargate ARM in one AWS region [TT §2, §14]. RDS PostgreSQL 17 is the system of record, and diagnostics read Parquet on S3 through DuckDB [TT §2]. Six code components hold every key, timer and side effect; six AI agents act only through the Tool Gateway [TT §1, §7]. The Workflow Engine starts every run, with Temporal Cloud for long waits, Graphile Worker for cheap jobs and the ledger as scheduler [TT §6]. An email passes the Policy Engine, the Critic, an approval, a live re-check and the auto-pause watch; no prompt is ever the only guard [OF §6] (AD-06).

```mermaid
flowchart LR
    F["Founder, Owner, Admin"]:::people -->|"HTTPS: intent only"| WEB["web: static SPA"]:::code
    WEB -->|"typed REST and SSE"| API["api: Hono REST, SSE, auth"]:::code
    API -->|"SQL under RLS"| PG[("RDS PostgreSQL 17: 8 stores, platform tables")]:::store
    WRK["worker: workflows, agent runs via Tool Gateway, Data Pipeline, Measurement"]:::code -->|"SQL under agent and code roles"| PG
    WRK -->|"workflow tasks: IDs only"| TMP["Temporal Cloud"]:::code
    WRK -->|"model calls by alias"| LLM["Claude Platform on AWS, Bedrock embeddings"]:::code
    WRK -->|"API sync"| TOOLS["Company tools, read-only"]:::code
    WRK -->|"Parquet read and write"| S3[("S3: Parquet zones, MIME, audit archive")]:::store
    CRW["crawler: on demand"]:::code -->|"crawl via allow-list"| SQD["Squid egress proxy"]:::code
    SND["sender: Send Service"]:::code -->|"re-checked send"| SES["Amazon SES"]:::code
    SES -->|"events and inbound mail"| Q["SQS and SNS"]:::code
    Q -->|"consume"| SND
    SND -->|"lease, record"| PG
    classDef code fill:#F1F3F5,stroke:#868E96,color:#212529
    classDef store fill:#F3EEFF,stroke:#7A5AF8,color:#24124D
    classDef people fill:#FFFFFF,stroke:#868E96,color:#212529,stroke-dasharray:5 5
```

How to read: boxes are deployables or managed services; arrows carry the labelled data; agents live inside `worker` and reach Postgres only through the Tool Gateway.

Every rule in OF §1, TT §1 and BPF §8 maps to its enforcing mechanism and the invariant that proves it.

| Rule | Source | Enforcing mechanism | Proven by |
|---|---|---|---|
| A person approves every email (exact email, or template on Autopilot) | OF §1 r1; BPF §8 | `approval` row with hash bound to MIME, recipients, offer terms; Autopilot eligibility computed by Policy Engine; send re-check | INV-06, INV-24 |
| Existing relationships only; no cold outreach | OF §1 r2; BPF §8 | Relationship rule in S12 eligibility on the canonical model; no contact import path outside connectors | INV-09 (eligibility), OD-17 |
| The holdout is untouched and invisible to agents | OF §1 r3; TT §1 r3; BPF §8 | Holdout-filtered views for agent and human roles; re-check `holdout = false`; WriteBackGateway refusal; owner-task trigger | INV-03, INV-04, INV-05 |
| Code starts every run; agents never call agents | OF §1 r4; TT §1 r5 | Only Workflow Engine mints run tokens; Gateway rejects calls without one; no tool targets an agent | INV-13 |
| Everything is traceable; one writer per field; numbers have query IDs | OF §1 r5; TT §1 r2, r6 | One writer role per table; `NOT NULL` FKs to `query_run` and `fact_version`; append-only audit with hash chain | INV-10, INV-11, INV-12, INV-26 |
| Connectors are read-only; only code holds credentials | OF §1 r6; TT §1 r1, D-01 | KMS encryption context per custodian; agents have no KMS or network path to tools; WriteBackGateway only writer | INV-14, INV-32 |
| Fail closed | OF §1 r7; TT §1 r7; BPF §8 | Non-retryable error classes; freshness gate per evidence source in the send transaction; budget gate before each model call | INV-16, INV-17, INV-27 |
| Caps and suppression | OF §1 r8; BPF §8 | Advisory lock per contact plus cap query in the send transaction; suppression check on every plan | INV-08, INV-09 |
| Independent Critic | OF §1 r9; TT §1 r4 | Registry refuses a `critic*` alias that resolves to the writer or a weaker model; Critic views exclude reasoning and earlier drafts | INV-15 |
| Autonomy is protected | OF §1 r10 | Step-up policy on `raise_autonomy`; Owner-only grant; notice to every approver; lowering has no guard | INV-24 |
| Approval expires after 48 hours | BPF §8; TT §9 | `approval.expires_at` checked in the send transaction; Temporal timeout branch | INV-18 |
| Auto-pause on thresholds | BPF §8; TT §9 | Policy Engine counters on SES events and reply categories; pause read by the send re-check | INV-31 |

Count lock. A different count anywhere in this file is a defect.

| Thing | Count | Source |
|---|---|---|
| AI agents | 6 | BPF §3 |
| Shared stores | 8 | BPF §6; OF §3 |
| Code components | 6: Data Pipeline, Tool Gateway, Workflow Engine, Policy Engine, Send Service, Measurement | BPF §2; OF §3 |
| Deployables | 5: `web`, `api`, `worker`, `sender`, `crawler` (crawler only when needed) | TT §3, §14 |
| Connector categories | 14 | BPF §5 |
| Steps; founder checks | 21 (S1 to S21); 3 | BPF §4; OF §4 |
| Diagnostics | 14 (C01 to C14) | TT §4 |
| Reply categories | 9 | OF §7 |
| Tool names; grants | 44; 46 | OF §3 |
| Product modules | 12 | RM §3; MOD |

Each reader's starting point and next stop.

| Reader | Start with | Then |
|---|---|---|
| Engineer adding code | §4.6 placement guide | §9.3 invariants, §15.1 failure modes |
| AI coding agent | §4.2 and §4.3 contract cards; §4.5 package rules | §6 for agent code, §10 for send code, Appendix D for names |
| On-call engineer | §15 | §10, §14 |
| Founder | Appendix B | §2, §1 |
| Counsel | §3.4 data classification | §8.11, §14 |

## 2. Drivers, constraints and non-goals

This section decides which quality wins when two collide.
Depends on: AD-01, AD-05, AD-09, OD-01.

Quality attributes, highest rank first. When two collide, the higher one wins.

| Rank | Attribute | Target | Source |
|---|---|---|---|
| 1 | Fail-closed correctness | Zero sends without matching approval; zero cap breaches; zero duplicate deliveries under fault injection | TT §12, §20 |
| 2 | Tenant and holdout isolation | Zero cross-tenant or cross-agent leaks in fuzz tests; holdout-touch attempts always zero | TT §12, §20 |
| 3 | Reproducibility | Any diagnostic replays to an identical `query_id` and numbers; a Brain version replays byte for byte | TT §20 |
| 4 | Unit economics | Scenario A about $646 a month; COGS 16.2% at A, 17.1% at B | TT §16 |
| 5 | Operability by three engineers | One process type per concern; no dedicated SRE; three on-call users on the free tier | TT §12, §16 |
| 6 | Time to MVP | One Execute mission, one play, one diagnostic, Ask mode only | OF §7; RM §6 |

Constraints no design choice may break.

| Constraint | Source |
|---|---|
| AWS, one region, pilot-light second region; no second cloud | TT §2, §12, §17 |
| One model provider (Anthropic) pending D-03 sign-off; embeddings on Bedrock | TT §1, §2 |
| No technology outside TT; replacing a tool needs an ADR | TT header |
| Scenario A budget: about $324 a month fixed, plus about $28 of LLM per medium customer | TT §16 |
| No NAT Gateway; egress through public subnets, tight security groups, Squid for crawl and MCP | TT §12, §11 |
| Temporal payloads carry IDs only | TT §6 |

Non-goals.

- Cold outreach, multi-channel sending, and any channel other than email [BPF §1; RM §7].
- Changing a customer's billing; offers are applied by the company [OF §6].
- Vendor MCP servers at launch [TT §7].
- Active multi-region, sharding, event sourcing, CQRS, self-managed container orchestration or a service mesh [Derived: TT §2, §17].
- An experimentation vendor or a managed warehouse at launch [TT §10, §17].
- A mobile app, the Agents timeline, monthly PDF and "Request a check" at launch [PV §18].

What the design gives up, what it keeps in exchange, and when to look again.

| We give up | To keep | Revisit when |
|---|---|---|
| Sending during an Anthropic outage for unapproved drafts | Fail-closed review | Never; approved sends continue [TT §5.3] |
| Zero-downtime database at Scenario A | $57 a month saved; RPO 5 min still holds | TT §18 Multi-AZ trigger |
| A second model family for the Critic | One provider, one key, fewer subprocessors | OD-01; TT §18 Critic trigger |
| Real-time hot-lead handling on Pro | Agents run only in-session on Pro | Never; Premium feature [OF §2] |
| Open and click tracking | Deliverability and honest measurement | Never [TT §17] |
| Autopilot at launch | Independent review without a second family | OD-01 settled |

## 3. Context and trust boundaries

This section decides who and what touches Fleqi, across which boundary, and carrying which data.
Depends on: CMP-01, CMP-05, CMP-13, TH-01 to TH-18.

### 3.1 Context

```mermaid
flowchart TB
    FO["Founder, Owner, Admin, Member"]:::people -->|"approvals, settings, confirmations"| CF["Cloudflare: DNS, WAF, static SPA"]:::code
    CF -->|"HTTPS"| FL["Fleqi"]:::code
    FL -->|"read-only API calls; write-back only if enabled"| CT["Company tools: 14 categories"]:::code
    CT -->|"webhooks"| FL
    FL -->|"prompts with minimised data"| AN["Anthropic via Claude Platform on AWS"]:::code
    FL -->|"text chunks"| BR["Bedrock embeddings"]:::code
    FL -->|"workflow IDs only"| TC["Temporal Cloud"]:::code
    FL -->|"approved MIME"| SES["Amazon SES and mailbox providers"]:::code
    SES -->|"mail"| RC["Company's users: email recipients"]:::people
    RC -->|"replies, unsubscribes"| SES
    SES -->|"events, inbound MIME"| FL
    FO -->|"adds SPF, DKIM, DMARC, MX"| DNS["Company DNS: sending subdomain"]:::code
    PD["Paddle: Fleqi billing"]:::code -->|"plan webhooks"| FL
    FL -->|"scrubbed errors, LLM traces, metrics"| OBS["Sentry, Langfuse, Grafana Cloud"]:::code
    OP["Fleqi operator: break-glass only"]:::people -->|"audited break-glass"| FL
    classDef code fill:#F1F3F5,stroke:#868E96,color:#212529
    classDef people fill:#FFFFFF,stroke:#868E96,color:#212529,stroke-dasharray:5 5
```

How to read: Fleqi is one box; dashed nodes are people; each arrow names the data that crosses.

### 3.2 External systems

Each external system with its direction, authentication, data and impact if it is down.

| System | Direction | Protocol | Authentication | Data carried | Impact if down | Source |
|---|---|---|---|---|---|---|
| Company tools (HubSpot, Stripe, PostHog, Mixpanel at launch) | In (pull, webhook); out only via WriteBackGateway | HTTPS REST, webhooks | OAuth via Arctic, or read-only API key | Contacts, accounts, events, billing, usage | Sync stops; freshness gates block sends (FM-02) | TT §8 |
| Public website and docs | In | HTTPS crawl via Squid | None | Public pages | Brain refresh skipped; existing version stands | TT §8 |
| Anthropic (Claude Platform on AWS) | Out | HTTPS | IAM, no long-lived key | Prompts, structured outputs | Drafting and review wait; no new approvals (FM-12) | TT §2, §5.3 |
| Bedrock (Titan V2) | Out | HTTPS | IAM | Text chunks | Search falls back to full-text (FM-14) | TT §5.3 |
| Temporal Cloud | Out | gRPC over TLS | Namespace credential (§5.7) | Workflow and activity IDs only | Workers stop; no sends (FM-16) | TT §5.3, §6 |
| Amazon SES | Out and in | SES v2 API; SMTP inbound; SNS | IAM | MIME, events, inbound MIME | Sends wait with TTL (FM-15) | TT §9 |
| Cloudflare | In | HTTPS | WAF rules | SPA assets, API traffic | App unreachable; workers and safety code keep running | TT §14 |
| Paddle | In | HTTPS webhook | Webhook signature | Plan, invoice status | Plan state stale (FM-34) | TT §13 |
| Sentry, Langfuse, Grafana Cloud | Out | HTTPS, OpenTelemetry | Project keys (SOPS) | Scrubbed errors, LLM traces, metrics | Blind spot only; no product impact | TT §12 |

### 3.3 Trust zones

Each zone and the rule for crossing into it.

| Zone | Contains | Crossing rule |
|---|---|---|
| Z0 Public internet | Browsers, recipients, mailbox providers, vendor webhooks | Enters only through Cloudflare and the load balancer to `api`, or through SES. Every request is authenticated, signed or rate limited (§13.2). |
| Z1 Application | `api`, `sender` | Holds no customer credential. Writes only intent, approvals, settings and send records. |
| Z2 Pipeline custody | Data Pipeline code in `worker` | Only zone that can decrypt `purpose:connector`. Reaches company tools directly over HTTPS. |
| Z3 Agent runs | Agent runs in `worker` | No network path except the model route. Database access only as `agent_<name>` through the Tool Gateway. All tool text is untrusted data. |
| Z4 Crawl | `crawler` | Egress only through Squid; never reaches private ranges or metadata addresses (§12.7). |
| Z5 Data plane | RDS, S3, SQS, KMS | Reached only from task roles in the VPC; S3 through the gateway endpoint. |
| Z6 Operator | Break-glass roles | Time-boxed, second-person approved, audited (§14.6). |

### 3.4 Data classification

Each class of data with its home, protection, readers, retention and recipients outside Fleqi.

| Class | Examples | Home | Encryption | Readers | Retention | Leaves Fleqi to |
|---|---|---|---|---|---|---|
| D1 Secret | OAuth tokens, API keys, run-token signing key | `wh.credential`, SOPS files | KMS envelope, one DEK per workspace, context `{workspace_id, purpose}` | Data Pipeline (`purpose:connector`), Send Service (`purpose:send`) | Until disconnect; shredded on delete | Nobody |
| D2 Customer personal data | Contact names, emails, replies, transcripts | Postgres `wh`, `ledger`; S3 Parquet and MIME | RDS and S3 encryption at rest with the CMK | Data Pipeline, scoped agent views, Owner and Admin | Life of connection; EU profile: MIME 90 days, transcripts 180 days, traces 30 days | Anthropic (prompts), SES (mail) |
| D3 Customer business data | Usage, billing, findings, facts | Postgres, S3 Parquet | At rest with the CMK | Scoped by role | Life of workspace | Anthropic (minimised prompts) |
| D4 Holdout membership | `results.assignment` | Postgres | At rest | Measurement, send re-check, Owner lookup (logged) | Life of workspace | Nobody |
| D5 Audit evidence | `results.audit_event`, Merkle roots | Postgres; S3 Object Lock | At rest; hash chain | Founder (UI), code | Append-only; Merkle roots never deleted | Nobody |
| D6 Operational telemetry | Errors, spans, metrics | Sentry, Langfuse, Grafana Cloud | Vendor at rest | Fleqi engineers | Vendor plan limits; EU traces 30 days | Sentry, Langfuse, Grafana Labs |

Sources: TT §11 (keys, retention, subprocessors, minimisation), TT §4 (audit), BPF §6 (retention). Emails are hashed in traces; pino and Sentry `beforeSend` redact D1 and D2 [TT §11].

## 4. Logical architecture and code structure

This section decides the components, what each owns, who may call whom, and where code lives.
Depends on: CMP-01 to CMP-13, AD-02, AD-06, AD-27, INV-12, INV-13.

### 4.1 Layers

```mermaid
flowchart TB
    UI["Interface: web SPA, api routes, public endpoints"]:::code -->|"intent, signals"| WE["CMP-03 Workflow Engine"]:::code
    UI -->|"approvals, step-up"| PE["CMP-04 Policy Engine"]:::code
    WE -->|"start run, token"| AG["CMP-07 to CMP-12: six agent runs"]:::agent
    AG -->|"tool calls only"| TG["CMP-02 Tool Gateway: 44 tools"]:::mcp
    TG -->|"validate"| PE
    WE -->|"activities"| MS["CMP-06 Measurement"]:::code
    WE -->|"jobs"| DP["CMP-01 Data Pipeline"]:::code
    SS["CMP-05 Send Service"]:::code -->|"re-check"| PE
    TG -->|"SET LOCAL ROLE agent_name"| DB[("packages/db: roles, RLS, views")]:::store
    PE & MS & DP & SS -->|"code roles"| DB
    DB -->|"grants and RLS"| ST[("8 stores and platform tables")]:::store
    classDef code fill:#F1F3F5,stroke:#868E96,color:#212529
    classDef agent fill:#E7F0FF,stroke:#3B6FD8,color:#0B1F44
    classDef mcp fill:#DCEBFF,stroke:#1C64F2,color:#0B1F44,stroke-width:2px
    classDef store fill:#F3EEFF,stroke:#7A5AF8,color:#24124D
```

How to read: arrows point from caller to callee; every path to the stores passes through `packages/db`, which sets the role and workspace.

### 4.2 Contract cards: code components and the web app

Each row is the contract for one component; "Never" items are enforced by the mechanisms in §9.3.

| ID and name | Responsibility | Writes | Reads | Exposes | Depends on | Runs as | Triggered by | Fails by | Never |
|---|---|---|---|---|---|---|---|---|---|
| CMP-01 Data Pipeline | Hold connector credentials; sync, clean, match, verify; freshness and match gates; WriteBackGateway [OF §3; TT §8] | S3 zones; `wh.*` incl. `credential`, `connection`, `consent`, `source_freshness`, `manifest` | Company tools; `ingest` queue; connection settings | `Connector` interface; jobs `sync.*`, `pipeline.*`; WriteBackGateway (off by default) | KMS `purpose:connector`, Arctic, S3, Postgres | `worker`, DB role `code_pipeline` | WF-01 schedule, webhooks, Pro app open, connect, disconnect | Raises a data issue and marks the source stale (FM-02) | Releases a credential outside its process; writes to a tool outside WriteBackGateway; domain-matches free-mail |
| CMP-02 Tool Gateway | Give each agent only its tools; verify the run token on every call; set workspace and role; log every call [OF §3; TT §7] | `results.tool_call`, `diag.query_run`; each tool's target under the agent role | Run token, grant registry, agent views | 44 tools; in-process transport; MCP Streamable HTTP transport (off at launch) | `packages/db`, `packages/policy`, DuckDB | Library in `worker`; MCP transport hosted by `api` when enabled | A tool call inside a run | Typed error; the run fails closed | Passes a token through; accepts a recipient, send time or tool name as input; returns a holdout row |
| CMP-03 Workflow Engine | Start every run; timers, retries, handoffs; mint run tokens; ledger as scheduler; plan and budget gates [OF §3; TT §6] | `mission.state`, `mission.pin`, `mission.dependency`, `ledger.lead_timer`, `msg.draft`, `msg.draft_render`, `results.agent_run`, `results.run_step`, `results.llm_call` | Due rows, entitlements, AI budget | WF-01 to WF-16; Graphile jobs; signals (§13.6) | Temporal Cloud, Graphile Worker, LLMPort | `worker`, `code_workflow` | Temporal Schedules, signals, events | Non-retryable class stops the step; founder flagged (FM-04) | Puts personal data in Temporal payloads; runs an agent on Pro outside a session; lets a model set timing |
| CMP-04 Policy Engine | Caps, suppression, exclusions, approvals, Autopilot rules, auto-pause, S12 eligibility and scoring, step-up policy [OF §3; OF §4 S12] | `results.approval`, `results.review_event`, `results.suppression`, `results.policy_check_result`, `results.pause_event`, `results.offer_grant`, `msg.template_mode`, `ledger.lead_score` | Settings, consent, cap history, verdicts, assignment flag | Pure functions in `packages/policy` | `packages/db` | Library in `api`, `worker`, `sender`; `code_policy` | Callers | Returns `PolicyBlock` (non-retryable) | Loosens an auto-pause limit; approves on GET; calls a model |
| CMP-05 Send Service | Live re-check, then send; take in replies and SES events; send Fleqi notification email [OF §3; TT §9] | `results.send_intent`, `results.ses_event`, `results.inbound_message`; MIME to S3 | Re-check inputs [TT §9]; `results.approval`; `platform.notification_intent` | SQS consumers; outbox drain | SES, SQS FIFO, Policy Engine | `sender`, `code_send` | Approved send due; SQS message | Does not send; logs the failed check [OF §6] | Takes recipients, tools or timing from model output; retries blindly; sends Fleqi mail from a customer domain |
| CMP-06 Measurement | Measurability and power, finding rank, split, labels, forecast scoring [OF §3; TT §10] | `results.assignment`, `results.measurability`, `results.finding_rank`, `results.result`, `results.forecast_outcome` | Outcomes (DuckDB, `wh.billing_state`), card, assignment | `packages/measure`; activities in WF-04, WF-06, WF-10 | DuckDB, Postgres | `worker`, `code_measure` | S9, S13, window end, retention timers | No label, or Inconclusive, when an integrity check fails | Shows an arm to an agent; compares before window close; adds the two counts |
| CMP-13 Web app | SPA and product API; auth; settings, confirmations, approvals; read models; SSE [PV §4; TT §3] | `platform.*`, `platform.confirmation`, `ledger.takeover`; workflow signals | `rm.*`, human holdout-filtered views | REST (§13.1), SSE (§13.5), public endpoints (§13.2) | better-auth, Hono, Policy Engine | `web` static on Cloudflare; `api`, `app_api` | Users, webhooks | Error with what failed, what was protected, a reference ID [PV §11] | Business logic in the browser; calls a model; decrypts a connector credential; changes state on GET |

### 4.3 Contract cards: agents as runtime roles

An agent is not a process. It is a run started by the Workflow Engine with the tuple in §6.1.

| ID and agent | Job [BPF §3] | Writes (tools) | Reads (tools) | DB role | Model alias | Triggered by [OF §4] | Fails by | Never |
|---|---|---|---|---|---|---|---|---|
| CMP-07 Buyer Brain | Source of truth on product, buyers, claims | `propose_fact`, `request_confirmation`, `add_proof_item`, `tag_text`, `commit_version` | `search_sources` | `agent_brain` | `mid`, `embed` | Nightly; onboarding; new notes, tickets, calls, replies; fact edited | No commit; earlier version stands (INV-21, SM-10) | Confirms its own fact; marks an inferred fact confirmed |
| CMP-08 Conversion Analyst | Where accounts stall; what predicts paying | `propose_query`, `write_finding`, `write_evidence_card`, `write_value_numbers`, `raise_data_issue` | `run_saved_query` | `agent_analyst` | `mid` | Daily after refresh; mission needs numbers | Raises a data issue instead of a finding | Writes a number without a `query_id`; runs unsaved SQL |
| CMP-09 Conversion Orchestrator | Picks mission, writes forecast, judges result | `create_mission_card`, `write_library_entry`, `flag_mission` | `get_ranked_findings`, `get_measurability`, `get_library`, `get_offer_menu`, `get_mission_result`, `get_mission_status`, `get_ledger_totals`, `get_verdict_totals` | `agent_orchestrator` | `strong` | Daily after Analyst; weekly; result labelled; failed or stalled run | No mission; founder flagged | Confirms a card; sees raw untrusted text; opens a second Execute mission |
| CMP-10 Lead Follow-up | Plans treated accounts, reads replies, owns each lead to an outcome | `update_ledger`, `schedule_step`, `create_owner_task`, `set_outcome`, `tag_for_brain` | `get_lead`, `read_reply`, `get_offer_menu`, `get_blockers` | `agent_followup` | `small`; `mid` fallback (CF-10) | Hourly ledger check; hand-raise; reply; payment; booked meeting | Lead handed to its owner (SM-07) | Sees a holdout account; sets a recipient or time; picks a play or offer outside the confirmed card (CF-29); sends |
| CMP-11 Conversion Messenger | Templates, free lines, claim ledgers, briefs, packs, answers | `write_template`, `write_free_line`, `write_claim_ledger`, `create_brief`, `create_pack`, `draft_answer` | `get_evidence_card`, `get_facts`, `get_template` | `agent_messenger` | `mid` or `small` by the rule in §6.7 | Draft step due; brief or answer requested | No draft; the account skips the step | Writes a numeral; sends; sorts replies; reads earlier revisions |
| CMP-12 Critic and Ethics Gateway | Pass, Revise or Block every template and draft | `submit_verdict` | `get_draft`, `get_claim_ledger`, `get_evidence_card`, `get_policy` | `agent_critic` | `critic` or `critic-strong` (§6.7) | Every template, draft, revision | No verdict; draft goes to a person, never Pass [OF §3] | Sees writer reasoning or earlier drafts; reviews a draft its own model wrote |

Grant total: 6 + 6 + 11 + 9 + 9 + 5 = 46 grants over 44 tool names; `get_offer_menu` and `get_evidence_card` are shared [OF §3].

### 4.4 Call-and-access matrix

Each cell states what the row component may do to the column component; anything not listed is forbidden.

| Caller | CMP-01 | CMP-02 | CMP-03 | CMP-04 | CMP-05 | CMP-06 | Agent runs | Company tools | Anthropic | SES |
|---|---|---|---|---|---|---|---|---|---|---|
| CMP-01 Data Pipeline | | none | signal via job | none | none | none | none | call (read; write only via WriteBackGateway) | none | none |
| CMP-02 Tool Gateway | none | | none | call | none | read view | answers calls | none | none | none |
| CMP-03 Workflow Engine | enqueue jobs | mint token, open run | | call | none | call | start | none | call via LLMPort | none |
| CMP-04 Policy Engine | none | none | signal via job | | none | none | none | none | none | none |
| CMP-05 Send Service | none | none | signal via job | call | | none | none | none | none | call |
| CMP-06 Measurement | read warehouse | none | none | none | none | | none | none | none | none |
| Agent runs | none | call (only path) | none | none | none | none | never | none | none (the run's model call is made by CMP-03) | none |
| CMP-13 Web app | enqueue connect job | hosts MCP transport when enabled | signal | call | none | read via `rm.*` | none | OAuth redirect only | none | none |

### 4.5 Monorepo packages and dependency rules

The layout is fixed by TT §3; the rules below are Proposed and enforced in CI.

| Path | Holds | May depend on | MUST NOT depend on |
|---|---|---|---|
| `packages/domain` | Branded IDs, Zod schemas, enums (states, reply categories, conversion states), business-hours function, settings registry | Zod, Luxon | Any internal package |
| `packages/db` | Drizzle schema, migrations, RLS policies, views, roles, `withRole(role, ws, fn)` | `domain` | Any app |
| `packages/policy` | CMP-04 | `domain`, `db` | `llm`, `prompts`, `tool-gateway`, `connectors-*` |
| `packages/measure` | CMP-06 statistics and integrity checks | `domain`, `db` | `llm`, `prompts`, `tool-gateway` |
| `packages/llm` | LLMPort, alias registry, budget counter, `llm_calls` logging | `domain`, `db` | `tool-gateway`, `connectors-*` |
| `packages/prompts` | Prompt templates, output schemas, agent definitions (§6.1) | `domain` | `db`, `llm` |
| `packages/tool-gateway` | CMP-02 handlers, run-token verify, transports | `domain`, `db`, `policy` | `llm`, `connectors-*`, AWS KMS and SES clients |
| `packages/connectors-*` | One `Connector` per tool [TT §8] | `domain` | `db`, `llm`, `tool-gateway` |
| `packages/ui` | Design tokens, components, React Email components | `domain` | `db`, `llm` |
| `apps/worker` | CMP-01 pipeline, CMP-03 workflows and jobs, agent runs, CMP-06 activities, renderers | All packages except `ui` app code | `apps/*` |
| `apps/sender` | CMP-05 | `domain`, `db`, `policy` | `llm`, `prompts`, `tool-gateway`, `connectors-*` |
| `apps/api` | CMP-13 routes, better-auth, SSE, MCP transport host | `domain`, `db`, `policy`, `measure`, `tool-gateway` | `llm`, `connectors-*` (except the KMS-encrypt-only intake, §12.2) |
| `apps/web` | SPA | `ui`, `domain`, type-only import of the `api` app type for `hc` | Runtime import of any server package |
| `apps/crawler` | Crawl to S3 raw zone | `domain` | `db`, `llm` |
| `diagnostics/C01..C14` | Saved SQL per dialect plus `manifest.json` | none | none |

Each CI check, the TT §12 tool that runs it, and when it fails the build.

| Check | Tool | Fails when |
|---|---|---|
| Import boundaries | Biome `noRestrictedImports` per package | A row above is violated |
| Package graph | Vitest architecture test over every `package.json` | A cycle, or an app imported by a package |
| Forbidden calls | Semgrep OSS rules | `SET LOCAL ROLE` outside `packages/db`; `Date.now`, `Math.random` or I/O in `apps/worker/src/workflows`; SES client outside `apps/sender`; KMS `Decrypt` outside the custody module |
| Secrets | gitleaks | Any secret in a commit |
| Invariants | Vitest + Testcontainers invariant suite (§9.3) | Any invariant test fails |

### 4.6 Placement guide

If you add the thing in the first column, it goes where the second column says, and the third column names the test that must exist.

| You add | It goes in | With test |
|---|---|---|
| A connector for tool X | `packages/connectors-x` implementing `Connector`; registered under one of the 14 categories | Contract test on recorded fixtures; kill-mid-sync resume test with no duplicates [TT §20 P1] |
| A change to a diagnostic | `diagnostics/Cnn/*.sql` and `manifest.json` via PR review | Replay gives identical `query_id` and numbers [TT §20 P3] |
| A safety rule or check | `packages/policy` plus a re-check entry in §10.3 if it gates sending | fast-check property test; invariant suite |
| An API endpoint | `apps/api/src/routes`, Zod schema, entry in the role-action matrix §13.7 | Vitest route test for role, step-up and GET safety |
| A long wait or timer | Temporal workflow in `apps/worker/src/workflows`, IDs-only payload | Temporal time-skipping test |
| A cheap, high-volume job | Graphile task in `apps/worker/src/jobs` with an idempotency key | Testcontainers test that runs it twice |
| A table | `packages/db/schema`, expand-and-contract migration, RLS policy, one writer grant | "One writer per store" and cross-tenant fuzz tests |
| A prompt change | `packages/prompts` with a new version | Promptfoo smoke set in the PR; eval gates §6.12 |
| A read model | `rm` schema in `packages/db` plus a refresh job | Speed budget check (§13.10) |
| A setting | Settings registry in `packages/domain`: key, type, default, who may change, tighten-only flag | Role-action matrix test |
| A tool or grant | Not without an ADR: the 44 names and 46 grants are frozen (§16.6) | Grant-matrix snapshot test |

## 5. Physical architecture and deployment

This section decides what runs where, and how a change reaches production.
Depends on: AD-01, AD-18, OD-24, OD-25, CMP-01 to CMP-13.

### 5.1 Logical to physical

Each component maps to one deployable and the AWS or SaaS resources it uses.

| Component | Deployable | Resources | Source |
|---|---|---|---|
| CMP-01 Data Pipeline | `worker` | ECS Fargate ARM task; KMS; S3 lake bucket; SQS `ingest` | TT §2, §8 |
| CMP-02 Tool Gateway | `worker` (in-process); `api` (MCP transport, off at launch) | Same tasks | TT §7 |
| CMP-03 Workflow Engine | `worker` | Temporal Cloud namespace; Graphile Worker on RDS | TT §6 |
| CMP-04 Policy Engine | Library in `api`, `worker`, `sender` | RDS | OF §3 |
| CMP-05 Send Service | `sender` | SES v2, one SES Tenant per workspace; SQS FIFO `send`; SNS and SQS for events; S3 MIME bucket | TT §9 |
| CMP-06 Measurement | `worker` | DuckDB in process; RDS | TT §10 |
| CMP-07 to CMP-12 agents | Runs inside `worker` | Claude Platform on AWS; Bedrock | TT §2 |
| CMP-13 Web app | `web` on Cloudflare static hosting; `api` on Fargate behind the load balancer | Cloudflare DNS and WAF | TT §14, §22 |
| Crawl | `crawler` (on demand) | Fargate run-task; Squid | TT §8, §14 |

### 5.2 Deployment view

```mermaid
flowchart TB
    CFL["Cloudflare: DNS, WAF, static SPA"]:::code -->|"HTTPS"| LB["Load balancer"]:::code
    LB -->|"HTTPS, port 443 only"| API["api task: Hono, PgBouncer sidecar"]:::code
    API & WRK & SND -->|"SQL 5432"| RDS[("RDS PostgreSQL 17, private subnets")]:::store
    WRK["worker task: Temporal and Graphile workers, DuckDB, PgBouncer"]:::code -->|"Parquet, httpfs"| S3[("S3 via gateway endpoint")]:::store
    SND["sender task"]:::code -->|"MIME archive"| S3
    WRK -->|"gRPC over TLS"| TMP["Temporal Cloud"]:::code
    WRK -->|"model and embedding calls"| AIR["Claude Platform on AWS, Bedrock"]:::code
    WRK -->|"Decrypt purpose:connector"| KMS["KMS: one CMK"]:::code
    SND -->|"SendEmail"| SES["SES"]:::code
    SES -->|"events, inbound notices"| MSG["SQS and SNS"]:::code
    MSG -->|"poll"| SND
    CRW["crawler task, on demand"]:::code -->|"HTTP via proxy only"| SQD["Squid task"]:::code
    classDef code fill:#F1F3F5,stroke:#868E96,color:#212529
    classDef store fill:#F3EEFF,stroke:#7A5AF8,color:#24124D
```

How to read: one AWS account and VPC; tasks sit in public subnets with tight security groups and no NAT Gateway; RDS sits in private subnets with no route out [TT §12].

Network and security groups (Proposed names, sources as tagged).

| Security group | Inbound | Outbound | Source |
|---|---|---|---|
| `sg-lb` | 443 from Cloudflare ranges only | `sg-api` 8080 | TT §14 |
| `sg-api` | 8080 from `sg-lb` | `sg-rds` 5432; 443 to internet (AWS APIs, Temporal for signals) | Derived |
| `sg-worker` | none | `sg-rds` 5432; 443 to internet | Derived |
| `sg-sender` | none | `sg-rds` 5432; 443 to internet (SES, SQS) | Derived |
| `sg-squid` | 3128 from `sg-crawler`, `sg-worker` | 80 and 443 to internet; private ranges denied in Squid ACLs | TT §11 |
| `sg-crawler` | none | `sg-squid` 3128 only | Derived |
| `sg-rds` | 5432 from `sg-api`, `sg-worker`, `sg-sender` | none | Derived |

### 5.3 Egress classes

No NAT Gateway exists [TT §12]; each outbound call belongs to one class.

| Class | Calls | Path | Control |
|---|---|---|---|
| E1 AWS APIs | KMS, SQS, SNS, SES, Bedrock, Claude Platform on AWS, STS | Direct HTTPS; S3 through the gateway endpoint | IAM task role per deployable (§14.3) |
| E2 Named SaaS | Temporal Cloud, Sentry, Langfuse, Grafana Cloud, Paddle API | Direct HTTPS | Host allow-list in the shared HTTP client; anything else throws |
| E3 Company tool APIs | HubSpot, Stripe, PostHog, Mixpanel at launch | Direct HTTPS from `worker` only | Host list in each connector manifest; HTTP client refuses other hosts; Data Pipeline only |
| E4 Untrusted web | Crawl, document fetch, outbound-link checks, vendor MCP (later) | Squid only | Domain allow-list; deny RFC 1918, 127.0.0.0/8, 169.254.0.0/16 (covers 169.254.169.254 and 169.254.170.2), IPv6 private and link-local; checked after DNS resolution [TT §11] |

`sender` never calls E3 or E4. Agent runs make no network call except the model route, which CMP-03 issues on their behalf (Derived: TT §7).

### 5.4 Storage, queue and topic layout

Names are Proposed; full list in Appendix D.

| Resource | Layout | Writer | Notes |
|---|---|---|---|
| S3 `fleqi-<env>-lake` | `zone=<raw\|normalised\|resolved\|verified>/ws=<id>/source=<category>/dt=<date>/part-<n>.parquet` | CMP-01 | `ws=<id>/dt=<date>/` per TT §4; crawler writes `zone=raw/.../source=website` |
| S3 `fleqi-<env>-lake` | `manifest/ws=<id>/dt=<date>/manifest.json` (ETags, row counts, hashes) | CMP-01 | Immutable once written [TT §4] |
| S3 `fleqi-<env>-mime` | `ws=<id>/out/<message_id>.eml`; `ws=<id>/in/<ses_receipt_id>.eml` | CMP-05 | EU profile: 90 days [TT §11] |
| S3 `fleqi-<env>-docs` | `ws=<id>/upload/<document_id>` | CMP-13 (upload), CMP-01 (parse with `unpdf`) | Founder uploads [TT §8] |
| S3 `fleqi-<env>-audit` | `merkle/dt=<date>/root.json` | CMP-03 nightly job | Object Lock compliance mode; hashes only [TT §4] |
| S3 `fleqi-<env>-backup` | `pg/dt=<date>/dump` | Backup job | Nightly logical dump [TT §4] |
| SQS standard `ingest` | Event ingest and webhooks | CMP-13 | DLQ `ingest-dlq` |
| SQS FIFO `send.fifo` | `MessageGroupId = sending_domain`; dedup ID = `send_intent_id` | CMP-05 | DLQ `send-dlq.fifo` [TT §6] |
| SNS `ses-events` to SQS `ses-events` | SES configuration-set events | SES | DLQ `ses-events-dlq` [TT §9] |
| SQS standard `inbound-mail` | S3 object-created notices from the receipt rule | SES and S3 | DLQ `inbound-mail-dlq` [TT §9] |

### 5.5 Environments and promotion
Each environment with its database, compute and data.

| Environment | Database | Compute | Data | Source |
|---|---|---|---|---|
| local | docker-compose Postgres | Local processes; Temporal test environment | Fixtures | TT §12 |
| preview (per PR) | Neon branch | Static web preview | Anonymised fixtures | TT §12 |
| staging | Shared RDS | Fargate Spot, scaled to zero outside working hours | Anonymised fixtures; SES sandbox | TT §12 |
| production | RDS Single-AZ, Multi-AZ at TT §18 trigger | Fargate ARM, one task each at Scenario A | Real | TT §4, §16 |

Promotion is by immutable image digest: the digest that passed staging is the one deployed to production (Proposed). The MVP runs in staging mode: sample data, SES sandbox and test inboxes, Ask mode only [OF §7].

### 5.6 IaC, CI/CD and the migration gate

- OpenTofu with an S3 backend and native locking lives in `infra/` [TT §12]. One module per deployable plus `network`, `data`, `messaging`, `security` (Proposed).
- GitHub Actions assumes short-lived AWS roles through OIDC; no long-lived keys exist in CI [TT §11]. Images are built on GitHub arm64 runners with the buildx cache [TT §12].
- Pipeline order (Proposed): Biome, Vitest, Testcontainers invariant suite, Promptfoo smoke (only when prompts, policy or `packages/llm` changed [TT §12]), Semgrep, gitleaks, Trivy, Syft SBOM, image build, staging deploy, Playwright, manual approval, migration job, production deploy.
- Migrations run as a separate job behind a manual approval [TT §12]. They MUST be expand-and-contract: expand ships first, code that uses it next, contract only after no running workflow uses the old shape (§7.8).
- The container image registry is not named by any source (OD-25).

### 5.7 Configuration, secrets and keys
Where each kind of configuration and secret lives, who reads it, and how it rotates.

| Item | Lives in | Read by | Rotation (§14.2) |
|---|---|---|---|
| Customer connector credentials | `wh.credential`, KMS envelope, DEK per workspace, context `{workspace_id, purpose:connector}` | CMP-01 | On provider refresh; DEK re-wrap on demand |
| Sending-provider keys (only for a company's own provider, later) | Same, context `purpose:send` | CMP-05 [TT D-01] | On provider rotation |
| RDS credentials | Secrets Manager | All tasks | Secrets Manager rotation [TT §11] |
| Deploy secrets (Temporal namespace credential, Sentry, Langfuse, Grafana, Paddle, better-auth secret) | SOPS files in git; CI decrypts through KMS context `purpose:deploy`; developers through age [TT §11] | Baked encrypted into the image; decrypted at task start by the task role | On each rotation runbook RB-12 |
| Run-token signing key (EdDSA) | Encrypted under the CMK with context `purpose:run-token`; `kid` per key | CMP-03 signs; CMP-02 verifies | Monthly, overlap of one maximum run timeout (Proposed) |
| Non-secret configuration | Environment per deployable; alias registry in `packages/llm` config | All | By deploy |
| Workspace settings | `platform.settings_version` | All by role | Versioned on change [OF §2] |

### 5.8 Task sizing
Task counts and sizes per scenario.

| Scenario | `api` | `worker` | `sender` | Squid | Database | Source |
|---|---|---|---|---|---|---|
| A: 10 design partners | 1 task, 0.5 vCPU, 1 GB | 1 task, 1 vCPU, 4 GB | 1 task, 0.25 vCPU | 1 task, 0.25 vCPU | `db.t4g.medium` Single-AZ | TT §16 |
| B: 50 customers | 2 tasks | 2 tasks | 1 task | 1 task | Multi-AZ plus read replica | TT §16, §18 |
| C: 250 customers | Scaled per TT §16 compute line | Plus Fargate Spot | 1 task | 1 task | Larger instance; hot tenants per §16.2 | TT §16 |

Every unit of work is durable, so a restarted task loses nothing and sends nothing twice [TT §16]. Budgets per scenario are in TT §16 and are not repeated here.

## 6. Agent runtime and Tool Gateway

This section decides what an agent is at runtime and what it can touch.
Depends on: CMP-02, CMP-03, CMP-07 to CMP-12, INV-02, INV-04, INV-10, INV-11, INV-13, INV-15, INV-23, INV-27, AD-07 to AD-10, AD-25.

### 6.1 Agent definition tuple

An agent is a versioned definition in `packages/prompts`; a run binds it to a workspace, a trigger and a run token.

| Agent | Prompt IDs | Alias | Effort | Grants [OF §3] | DB role | Budget per run [TT §5.1 r1] | Trigger [OF §4] | Batch or real time [TT §5.1 r4] |
|---|---|---|---|---|---|---|---|---|
| Buyer Brain | `brain.section_builder`; committer is code | `mid`; `embed` | medium | 6 | `agent_brain` | 40k per section builder | Nightly; onboarding; new sources; fact edited | Batch nightly; real time during onboarding |
| Conversion Analyst | `analyst.explain`, `analyst.merge` | `mid` | medium | 6 | `agent_analyst` | 20k per diagnostic | Daily after refresh; mission needs numbers | Batch daily; real time for the first diagnosis |
| Conversion Orchestrator | `orchestrator.shortlist`, `orchestrator.decide`, `orchestrator.lesson` | `strong` | high | 11 | `agent_orchestrator` | 60k | Daily; weekly; labelled result; failed run | Batch daily and weekly; real time for the first mission |
| Lead Follow-up | `followup.plan`, `followup.recheck`, `followup.reply` | `small` (CF-10) | low | 9 | `agent_followup` | 8k per lead | Hourly tick; reply; hand-raise | Batch for planning; real time for replies and hand-raises |
| Conversion Messenger | `messenger.template`, `messenger.free_line`, `messenger.brief`, `messenger.pack`, `messenger.answer` | `mid` or `small` (§6.7) | low for free line; medium otherwise | 9 | `agent_messenger` | 12k per draft | Draft step due; brief or answer requested | Batch for templates and scheduled drafts; real time for briefs and answers |
| Critic and Ethics Gateway | `critic.review` | `critic` or `critic-strong` | medium | 5 | `agent_critic` | 16k per review | Every template, draft, revision | Batch for first review on the scheduled path; real time for rounds two and three |

Effort is pinned per alias and never changed per request [TT §5.1 r9]. Budgets are per model and counted with `count_tokens` against the resolved model ID [TT §5.1 r1].

### 6.2 Run lifecycle

```mermaid
sequenceDiagram
    participant WE as Workflow Engine
    participant PE as Policy Engine
    participant TG as Tool Gateway
    participant DB as Postgres
    participant LP as LLMPort
    participant AN as Anthropic
    WE->>PE: entitlement, AI budget, Critic availability
    WE->>DB: insert agent_run, mint run token
    WE->>TG: read tools under token
    TG->>DB: SET LOCAL workspace and role, read views
    WE->>LP: assemble, count_tokens, budget ladder
    LP->>AN: call with alias, effort, cache order
    AN-->>LP: content, stop_reason, usage
    LP->>DB: insert llm_call
    WE->>TG: write tools with validated output
    TG->>DB: write under agent role, FK checks
    WE->>DB: close agent_run, run_steps
```

How to read: every arrow is an activity inside one Temporal workflow (WF-16); a failure at any arrow ends the run closed with a run step that names the stop.

### 6.3 Run token

The Workflow Engine mints one EdDSA JWT per run [TT §7]. The private key never leaves CMP-03; CMP-02 holds only public keys.

```ts
interface RunTokenClaims {
  iss: "fleqi-workflow-engine";
  sub: RunId;               // run_id
  aud: "tool-gateway";
  workspace_id: WorkspaceId;
  agent: AgentName;          // one of six
  tool_allowlist: ToolName[];// from the grant matrix, never from input
  write_scopes: StoreName[]; // the agent's own store only
  mission_id?: MissionId;
  exp: number;               // <= run start + run timeout
  jti: string;               // unique per run
  kid: string;               // signing key ID
}
```

Each check on the token, where it runs, and the error it raises.

| Check | Where | Rejects with |
|---|---|---|
| Signature, `kid`, `iss`, `aud`, `exp` | CMP-02 entry, on every call including in-process | `TokenInvalid` |
| `agent_run` row exists, open, same `jti` | CMP-02 entry | `RunClosed` |
| Tool in `tool_allowlist` and in the static grant matrix | CMP-02 dispatch | `ToolNotGranted` |
| Write target in `write_scopes` | CMP-02 dispatch | `ScopeDenied` |
| `SET LOCAL app.workspace_id` = claim; `SET LOCAL ROLE agent_<name>` | `packages/db` in the call transaction [TT §7] | Postgres permission error |

### 6.4 Tool contract standard

- Every one of the 44 tools follows this contract (Proposed). Input and output are Zod schemas in `packages/domain`; outputs are paged with `total` and `next_cursor`, never full dumps [OF §3]. Inputs MUST NOT contain a recipient address, a send time, a tool name or a role; IDs are branded and checked against the workspace.
- Write tools are idempotent on `(run_id, tool, input_hash)` (Proposed); a retried call returns the first result. Every call writes `results.tool_call` with `run_id`, `tool`, `input_hash`, `row_count`, `outcome`, `latency_ms`. Text returned from customer data is wrapped in a tagged envelope `<untrusted source="..." id="...">` [TT §7].
- The 46 grants in §4.3 are a constant in `packages/tool-gateway`; a snapshot test fails on any change.

### 6.5 Context assembly and the budget ladder

Code assembles context from Gateway reads in a fixed order: global rulebook, then workspace brand guide and policy, then segment fact pack, then the single item [TT §5.1 r4]. Before each model call, CMP-03 counts tokens and applies the ladder [OF §3, N-10; CF-21]. It prevents floods with paged tool results, trims optional inputs in the order below, and splits work into smaller runs plus one merge run. It summarises long lead threads into a versioned `ledger.thread_summary` that cites what it replaces. Then it stops and hands the work to a person. A failed run is never retried with the same input.

| Agent | Never cut [OF §3] | Cut first | Split by | If still too big |
|---|---|---|---|---|
| Buyer Brain | Section's current version; passage under review | Lowest-ranked passages | Source batches; long pages by heading | Founder told the source is too large |
| Analyst | Metric contract; query ID; result totals | Detail rows beyond top rows | Segment, then a merge run | Data issue, not a finding |
| Orchestrator | Offer menu; shortlisted findings with measurability | Older lessons, then lower-ranked findings | Shortlist round, then decision round | No mission; founder flagged |
| Lead Follow-up | Lead row; latest reply | Older events; older replies | none | Lead handed to its owner |
| Messenger | Template; evidence card; cited facts | Uncited facts and proof | none | No draft; account skips the step |
| Critic | Draft; claim ledger; evidence card; rulebook | Brand-guide example emails | none | No verdict; draft goes to a person |

Haiku requests stay under 100k input tokens including cache reads [TT §5.1 r2]. Every ladder step writes a `run_step` and an audit event. If more than 1 in 20 runs of an agent trims, splits or stops, its budget is reviewed from `llm_calls` [OF §3].

### 6.6 Structured output, citations, claim ledgers and numbers

- Output uses `output_config.format` with a JSON schema, or a `strict: true` tool with `tool_choice: auto`; forced `tool_choice` is never used [TT §5.1 r5]. One repair attempt, then `SchemaViolation` (non-retryable). Buyer Brain fact extraction uses Citations on document blocks; a request never combines Citations with `output_config.format` [TT §5.1 r6].
- The claim ledger is structured output whose `fact_version_id` and `query_id` values are limited to IDs passed in; `msg.claim_ledger_entry` has `NOT NULL` FKs, with a CHECK that exactly one is set [TT §5.1 r6]. Numbers: model-written text MUST NOT contain a digit. A number appears only as a typed slot `{{n:<slot_id>}}` bound to a `query_id` cell or a fact field; code renders it [PV §8; TT §12]. The Critic's code stage rejects any digit outside a slot. This covers free lines, Analyst explanations, briefs, packs and answers. Model reasoning and thinking blocks are never stored for display; agent decisions store the code rule and the agent judgement separately for the "why" lookup [PV §8].

### 6.7 Model registry, routing and Critic independence

Aliases are the only way code names a model [TT §5.1]. The registry maps alias to resolved model ID, effort and route. Model names are configuration; no rule in this file depends on a model name (CF-02).

| Work | Alias | Rule | Source |
|---|---|---|---|
| Orchestrator | `strong` | Always | TT §5.1 |
| Brain builders, Analyst explanations, briefs, packs, answers, templates | `mid` | Always | TT §5.1 |
| Messenger free line and claim ledger | `mid` if the account is tier A or the step carries an offer, price or trust-fact slot; otherwise `small` | One rule (CF-16) | Derived: TT §5.1 |
| Reply classification, tagging | `small`; `mid` if the macro-F1 gate fails | CF-10 | TT §5.1, §12 |
| Critic | `critic-strong` for drafts by `mid`, every template, trust, pricing or credit claims, tier A; `critic` for drafts by `small` | Two-stage: code checks first | TT §5.1 r8, §5.2 |

- Independence (CF-03): the registry MUST refuse to resolve a `critic*` alias to the model that wrote the draft or to a weaker one [TT §5.1]. Every verdict stores `writer_alias`, `writer_model_id`, `reviewer_alias`, `reviewer_model_id`, `independence_level` (`tier` or `family`), written by the Gateway handler from the run context, never by the model.
- `settings: critic.required_independence` is `tier` for Ask mode. `autopilot.required_independence` is `family` until OD-01 is settled. Autopilot eligibility reads it; with one provider, no template can qualify.
- If the required level cannot be resolved, the Critic pauses: drafts wait, nothing is approved or sent [PV §9.8] (FM-21). The Critic's role reads only `msg.v_critic_draft`, which exposes the current draft, its claim ledger, evidence card and rulebook; it has no grant on earlier drafts or any Messenger trace [TT §4].

### 6.8 Batch and real-time routing

Batch serves every call nobody waits on: nightly Brain refresh, diagnostic explanations, template generation, tagging, daily planning and weekly review. It also serves scheduled drafts and their first review, prepared the day before the step is due. Real time is kept for hot leads, reply classification, briefs, answers, review rounds two and three, and onboarding runs [TT §5.1 r4]. A Batch request is one call with no tool loop: code fetches inputs through the agent's Gateway read tools first [TT §5.1 r4]. Real-time runs MAY use a tool loop limited to the run's allowlist with `strict: true` tools, at most 8 tool calls per run (Proposed). Batch prompts use the 1-hour cache. Each batch is deleted at Anthropic once results are stored [TT §5.1 r4]. Every scheduled job hashes its inputs (sources, prompt version, alias) and skips when the hash matches the last success [TT §5.1 r10]. The per-agent routing is the last column of §6.1.

### 6.9 Versions and pins

Every draft, verdict, finding and `llm_call` stores `prompt_id@version`, alias, resolved model ID and effort. At Check 2, CMP-03 writes `mission.pin` with the metric contract version, prompt versions and resolved model IDs; they never change for that mission (INV-33; CF-17, OD-15). A new Claude generation is a registry change run through the eval gates [TT §18].

### 6.10 Refusals, cut-offs, schema violations and rate limits
Each abnormal model result and the fixed behaviour for it.

| Event | Behaviour | Source |
|---|---|---|
| `stop_reason = refusal` | Fail closed; log; alert; the step stops (FM-17) | TT §5.1 r11 |
| Output cut at its limit | Reply discarded, never committed; retried once; then to a person (FM-18) | OF §3 |
| Schema violation | One repair attempt; then `SchemaViolation`, non-retryable (FM-19) | TT §5.1 r5 |
| Provider 429 or overload | Token bucket per provider; same-model retry with backoff; never a model switch (FM-20) | TT §6; OF §6 |

### 6.11 Prompt-injection defences and visibility
Each TT §7 defence and the point that enforces it.

| Defence [TT §7] | Enforcement point |
|---|---|
| Recipients, tools and timing never come from model output | Tool schemas have no such fields; recipients come from `wh.contact` via S12; times from the business-hours function |
| Dual-LLM: the privileged planner never sees raw untrusted text | The Orchestrator's tools return structured findings and totals only; reply text reaches it never |
| External content in tagged envelopes | CMP-02 wraps every customer string |
| Egress allow-list on links sent out | Policy Engine link check against the workspace allow-list; checks run through Squid |
| Critic scope excludes Messenger reasoning and earlier drafts | `msg.v_critic_draft`; no grant on `msg.draft` history |

What each agent may see (Derived from OF §3 readers).

| Agent | Sees untrusted text | Never sees |
|---|---|---|
| Buyer Brain | Public pages, notes, tickets, transcripts, tagged reply wording | Holdout membership; credentials; per-account sends |
| Analyst | Query result rows (enveloped) | Raw replies; holdout membership |
| Orchestrator | None | Raw text of any kind; per-account data |
| Lead Follow-up | The lead's replies | Holdout accounts; other workspaces |
| Messenger | The question Lead Follow-up passes on (enveloped) | Reply threads; earlier revisions; verdict history beyond the current rule |
| Critic | The draft under review | Messenger reasoning; earlier drafts |

### 6.12 Usage logging and the monthly AI budget

- Every call stores `response.usage` (input, output, cache read, cache write, thinking) per workspace, agent and run in `results.llm_call` [TT §5.1 r12]. CMP-03 checks the workspace's month-to-date cost against `plan.ai_budget_monthly` before starting a run and before each model call. At 100%, agent runs pause and the Owner is emailed; safety code continues [OF §2] (INV-27, FM-06). The amount per plan is OD-23.
- Eval gates that block a deploy [TT §12]: Critic seeded corpus at least 98% caught and at most 5% false blocks; claim grounding at least 99.5%; reply classification macro-F1 at least 0.85; injection suite 0 escapes; Analyst explanations 0 numbers outside the result set.

## 7. Workflow engine and scheduling

This section decides what starts every run, in what order, and what survives a crash.
Depends on: CMP-03, AD-03, AD-04, AD-24, CF-24, INV-13, INV-34.

### 7.1 Workflow inventory

Temporal holds the long waits; each workflow ID is its idempotency key (Temporal rejects a duplicate start). All IDs and names are Proposed.

| ID | Name | Trigger | Signals | Timers | Children and activities | Task queue | Workflow ID | Plan gate |
|---|---|---|---|---|---|---|---|---|
| WF-01 | `workspaceTick` | Temporal Schedule, hourly, one per workspace [TT §6] | `appOpened`, `dataRefreshed` | none | `selectDue`; starts WF-03, WF-04, WF-05, WF-15, jobs | `wf-control` | `ws:<id>:tick:<hour>` | Agent children only on Premium or in an active Pro session |
| WF-02 | `onboarding` | Workspace created (S1) | `connected`, `matchReady`, `check1Confirmed` | Reminder 24 h (Proposed) | S2 to S7; WF-03; first WF-04 | `wf-control` | `ws:<id>:onboarding` | Runs on both plans; founder is present |
| WF-03 | `brainRefresh` | Due nightly; onboarding; new notes, tickets, calls, replies; fact edited; changelog; S21 | none | none | 5 builder runs (WF-16), barrier, one committer activity [TT §6] | `wf-control` | `ws:<id>:brain:<input_hash>` | Agent |
| WF-04 | `diagnose` | Daily after refresh; mission needs numbers | none | none | 14 `diag.run` jobs [TT §4]; Analyst runs; merge run; rank and measurability | `wf-control` | `ws:<id>:diagnose:<manifest_hash>` | Agent |
| WF-05 | `missionSelect` | Daily after WF-04; weekly review; result labelled; failed or stalled run | `missionConfirmed`, `missionRejected` | Reminder 24 h (Proposed) | Orchestrator shortlist and decide runs; card validation (§11.1) | `wf-control` | `ws:<id>:select:<date>` | Agent |
| WF-06 | `executeMission` | Check 2 confirmed | `pause`, `resume`, `endEarly`, `factWithdrawn`, `connectionLost` | Play window | S12 to S21; WF-07, WF-08, WF-09, WF-10, WF-15 | `wf-control` | `mission:<id>` | Agent children gated; code steps never gated |
| WF-07 | `templateReview` | WF-06 per play and step | `templateApproved`, `templateChanges`, `templateDeclined` | none | Messenger template run; policy check; Critic run | `wf-control` | `mission:<id>:tpl:<play>:<step>` | Agent |
| WF-08 | `draftAndGate` | Day before a step is due [TT §5.1 r4] | none | Batch poll every 10 min, up to 24 h (Proposed) | `slots.fill`; Messenger runs; policy check; Critic runs; at most two revisions; `render.mime` | `wf-control` | `mission:<id>:draft:<step>:<batch>` | Agent |
| WF-09 | `approvalWait` | Approval batch created | `approved`, `declined`, `sentBack` | Reminder at `approval_reminder_after` (24 h, CF-11); expiry 48 h | Notification email; on expiry re-run S16 [OF §6] | `wf-control` | `approval-batch:<id>` | Code |
| WF-10 | `measure` | WF-06 at window end | `billingSyncedPastClose` | Retention: 30 days after each first charge; month 3 for AI products [BPF §7] | Integrity checks; provisional label; forecast outcome; final label | `wf-control` | `mission:<id>:measure` | Code |
| WF-11 | `hotLead` | Hand-raise | `ownerTookOver`, `fallbackApproved` | 1 business hour [BPF §4] | Holdout check; A tier; owner alert; brief run; fallback render; Critic run | `wf-control` | `lead:<id>:hot:<signal_id>` | Premium only [OF §4] |
| WF-12 | `adviseInstrument` | Check 2 confirmed for Advise or Instrument | `markedDone`, `notDoing`, `eventSeen` | One play window (Advise) | Owner task; before-and-after result | `wf-control` | `mission:<id>:ai` | Agent for the result run |
| WF-13 | `disconnect` | Disconnect or revoked token | none | none | Revoke; cancel syncs; pause dependents via `mission.dependency`; notify [TT §8] | `wf-control` | `connection:<id>:disconnect` | Code |
| WF-14 | `workspaceDelete` | Owner deletes workspace | none | Purge deadline 30 days [TT §11] | Stop work; crypto-shred; purge; certificate | `wf-control` | `ws:<id>:delete` | Code |
| WF-15 | `leadRun` | WF-01 due leads; reply; hand-raise | none | none | Lead Follow-up runs for a batch of leads | `wf-control` | `ws:<id>:leads:<batch_hash>` | Agent |
| WF-16 | `agentRun` | Any parent above | `cancel` | Batch poll | Gates; token; assemble; budget; call; validate; write; close (§6.2) | `act-agent` | `run:<run_id>` | Inherits parent gate |

### 7.2 Graphile job catalog

Graphile Worker runs the many cheap jobs on Postgres [TT §6]. Every job key is its idempotency key.

| Job | Runs in | Job key | Does |
|---|---|---|---|
| `sync.backfill_page`, `sync.incremental_page` | `worker` | `conn:<id>:<cursor>` | One page from a connector; checkpoint cursor |
| `sync.webhook_record` | `worker` | `<provider>:<event_id>` | Verify signature; store raw record |
| `pipeline.normalise`, `pipeline.resolve`, `pipeline.verify`, `pipeline.manifest` | `worker` | `ws:<id>:<zone>:<dt>` | Zone promotion; match and freshness reports |
| `connector.exchange_code`, `connector.refresh_token`, `connector.verify_scopes` | `worker` | `conn:<id>:<kind>:<n>` | Credential custody (§12.2); scope proof daily |
| `crawl.dispatch`, `doc.parse`, `embed.chunk` | `worker` | `ws:<id>:<source_hash>` | Start a crawler task; parse uploads; embed |
| `diag.run` | `worker` | `query_id` | DuckDB over a manifest; insert `query_run` |
| `slots.fill`, `render.mime` | `worker` | `draft:<id>` | Code fills slots; renders text and minimal HTML |
| `reply.route`, `wf.signal`, `wf.start` | `worker` | `<source>:<id>` | Turn DB events into Temporal starts and signals |
| `rm.refresh` | `worker` | `ws:<id>:<model>:<version>` | Rebuild a read model (§13.10) |
| `offer.reconcile` | `worker` | `grant:<id>` | Confirm an offer grant from billing sync |
| `notify.digest` | `worker` | `ws:<id>:<kind>:<date>` | Daily actions digest with 5 random Autopilot sends [OF §2]; weekly results [OF C-16] |
| `send.schedule` | `sender` | `approval:<id>` | Approval to `send_intent` with code-computed `due_at` |
| `send.domain_setup`, `send.domain_check` | `sender` | `domain:<id>` | SES Tenant, identity, Easy DKIM, MAIL FROM, DNS checks |
| `send.reconcile` | `sender` | `send_intent:<id>` | Reconcile an expired lease by Message-ID (§10.4) |
| Crontab: `audit.merkle_root` nightly, `retention.purge` nightly, `connector.verify_scopes` daily, `rm.refresh` every 5 min fallback | `worker` | `<task>:<date>` | Global schedules [TT §2] |

### 7.3 Ledger as scheduler

The Postgres ledger is the scheduler; polling per lead is not allowed [TT §6].

1. WF-01 fires hourly per workspace from one Temporal Schedule. Activity `selectDue` runs `SELECT ... FROM ledger.lead_timer, wf.run_schedule WHERE due_at <= now() FOR UPDATE SKIP LOCKED LIMIT n` and marks rows `claimed` with the tick ID.
2. If no row is due, the tick ends after one cheap action. Due rows fan out as child workflows grouped by kind (WF-15 batches, WF-03, WF-04, WF-05).
3. A child that completes writes the next `due_at`. A failed child leaves its row `claimed`; the next tick reclaims rows claimed more than 2 h ago (Proposed).
4. The same tick finds leads with no next step and escalates them to the owner [OF §6] (FM-11).

### 7.4 Plan entitlements and the Pro catch-up
Each plan rule and the mechanism that enforces it.

| Rule | Mechanism | Source |
|---|---|---|
| Only agent runs depend on the plan | WF-16 checks `platform.workspace_plan` and presence before minting a token; code activities never check the plan | OF §2 |
| Premium runs agents 24/7 | Gate always open | OF §2 |
| Pro runs agents only while the app is open; a run started in a session finishes | Gate open if `platform.presence.last_seen_at` is within 5 min (Proposed); the SPA refreshes presence every 60 s while visible (Proposed); the gate is checked only at run start | OF §2, N-01 |
| Catch-up on open | `api` writes presence and signals `appOpened`; WF-01 runs sync first, then missed agent steps in S-order: Brain, Analyst, Orchestrator, Lead Follow-up, Messenger, Critic | OF §2 |
| Safety code on every plan | Unsubscribe, bounce, complaint, auto-pause, reply intake and sending approved emails run in `sender` and `api` with no plan check; the browser only writes intent [TT §6] | OF §2 |

### 7.5 Steps S1 to S21 mapped to workflows
Each step with its workflow, work, actor and stop condition.

| Step | Workflow | Activities and jobs | Actor | Stops if [OF §4] |
|---|---|---|---|---|
| S1 Sign up | none (api) then starts WF-02 | better-auth; create workspace, DEK, Owner | CMP-13 | Email not verified |
| S2 Onboard | WF-02 | Profile settings; `crawl.dispatch`; Brain run marks site facts inferred | CMP-13, CMP-07 | none |
| S3 Connect | WF-02 | OAuth or key intake; `send.domain_setup` | CMP-01, CMP-05 | Connection test fails; unverified domain blocks sending only |
| S4 Sync and match | WF-02 | `sync.*`, `pipeline.*`; consent import | CMP-01 | Match rate under 80% |
| S5 Metric contract | WF-02 | Brain run drafts `brain.metric_contract_version` | CMP-07 | none |
| S6 Build the Brain | WF-03 | 5 builders, one committer [TT §6] | CMP-07 | none |
| S7 Check 1 | WF-02 | Wait for `check1Confirmed`; baselines frozen; trust-fact placement is OD-11 | Founder | Nothing confirmed |
| S8 Diagnose | WF-04 | `diag.run` x14; Analyst runs | CMP-08 | Stale or under 80% matched; number without `query_id` |
| S9 Rank and measure | WF-04 | Merge at 50% overlap [BPF §3.2]; priority; measurability | CMP-08, CMP-06 | none |
| S10 Select | WF-05 | Orchestrator runs; card validation | CMP-09, CMP-04 | Invalid card returns with failed rule |
| S11 Check 2 | WF-05 | Wait for confirmation; write `mission.pin` | Founder, CMP-03 | Rejected: reason saved; reselect |
| S12 Find accounts | WF-06 | Eligibility, scoring, tier, state, one contact per account | CMP-04 | none |
| S13 Split, then plan | WF-06 | Measurement split; then WF-15 plans treated accounts only | CMP-06, CMP-10 | none |
| S14 Template | WF-07 | Messenger, Critic, person; mode Ask | CMP-11, CMP-12 | Critic blocks |
| S15 Draft | WF-08 | `slots.fill`; free line and claim ledger | CMP-03, CMP-11 | none |
| S16 Gate | WF-08 | Policy checks; Critic; max two revisions | CMP-04, CMP-12 | Policy fails; Block |
| S17 Approve | WF-09 | Approval email; review page; or Autopilot eligibility | Owner or Admin; CMP-04 | No approval |
| S18 Send | none (sender) | `send.schedule`; live re-check; send | CMP-05 | Any check fails |
| S19 Replies and events | none (sender), WF-15 | Suppress; hold; classify; outcome or handoff | CMP-05, CMP-04, CMP-10 | Auto-pause limit reached |
| S20 Measure | WF-10 | Provisional, then final label | CMP-06 | none |
| S21 Learn | WF-06, WF-03 | Lesson and calibration; new Brain version | CMP-09, CMP-07 | none |

### 7.6 OF §4 trigger table mapped to workflows
Each OF §4 trigger and what it starts; agent runs start only from Temporal workflows, and the Graphile crontab starts code jobs only (CF-24).

| Trigger [OF §4] | Starts |
|---|---|
| Data refresh schedule; webhooks | `sync.*` jobs via WF-01 due rows; `sync.webhook_record` |
| Unsubscribe, bounce, complaint, inbound reply, approved send due | Safety code in `sender` and `api`; no workflow needed |
| Nightly; new notes, tickets, calls or replies; a fact edited | WF-03 |
| Daily after the refresh; a mission needs numbers | WF-04 |
| Daily after the Analyst; weekly review; a result labelled; a failed or stalled run | WF-05 |
| Hourly ledger check; hand-raise; reply; payment; booked meeting | WF-01 to WF-15; WF-11 for hand-raises |
| Draft step due; brief or answer requested | WF-08; WF-16 real time for briefs and answers |
| Every template, draft and revision | Critic run inside WF-07 or WF-08 |

### 7.7 Retries and error classes

Each error class and whether it retries. Activity policy: `startToClose` 5 min, heartbeat every 15 s with a 45 s timeout, at most 3 retries, backoff 2 s to 30 s [TT §6]. A non-retryable failure fails the step closed, writes a run step and flags the founder through `flag_mission` [OF §6].

| Class | Retry | Examples | Source |
|---|---|---|---|
| Transient | Yes, per policy | Network error, 5xx, 429 after backoff, lock timeout | TT §6 |
| `SchemaViolation` | No (after one repair) | Model output fails schema | TT §6 |
| `PolicyBlock` | No | Cap, suppression, exclusion, holdout | TT §6 |
| `BudgetExceeded` | No | Run or monthly AI budget | TT §6 |
| `ApprovalExpired` | No | Past 48 h | TT §6 |
| `StaleData` | No | Evidence over its freshness limit | TT §6 |
| `Refusal`, `TokenInvalid`, `CriticUnavailable`, `HoldoutProtected` | No | §6.10, §6.3, §6.7 | Proposed |

### 7.8 Determinism, deployment versioning and versions in flight

- Workflow code MUST NOT call `Date.now`, `Math.random` or do I/O; SQL and LLM calls live in activities [TT §6]. Semgrep enforces this (§4.5). Deploys use Temporal Worker Deployment Versioning with Build IDs and the patching API [TT §6]. A running mission keeps its build until it completes or a patch is proven in a time-skipping replay test. Running workflows, missions, templates, Brain versions and the metric contract keep the versions they started with. Migrations are expand-and-contract and never break an in-flight workflow [TT §4].

### 7.9 Fairness and concurrency

- Deficit round-robin across workspaces for agent runs; a concurrency cap per workspace of 4 agent runs (Proposed); a token bucket per provider [TT §6]. One Execute mission per workspace (INV-28) bounds draft volume; SQS FIFO groups per sending domain keep one domain from starving another [TT §6].

### 7.10 Payloads carry IDs only

Workflow and activity inputs and outputs MUST carry branded IDs, enums and hashes only, never personal data [TT §6]. A TypeScript type `IdsOnly<T>` on every workflow signature rejects string fields that are not branded IDs at compile time (Proposed). Temporal Cloud therefore holds no customer data. Closed histories are kept at most 90 days; Temporal is not the audit archive [TT §6].

## 8. Data architecture

This section decides where each fact lives, who writes it, and how it is protected, versioned, reproduced and deleted.
Depends on: AD-05, AD-06, AD-14, AD-15, AD-16, AD-23, AD-27, INV-01 to INV-05, INV-10 to INV-12, INV-19 to INV-22, INV-26, INV-29.

### 8.1 Data zones

```mermaid
flowchart LR
    T["Company tools, webhooks, event ingest, sample data"]:::code -->|"Connector.backfill, incremental, webhook"| RAW[("raw: Parquet")]:::store
    RAW -->|"normalize"| NOR[("normalised: canonical records")]:::store
    NOR -->|"identity resolution"| RES[("resolved: union-find IDs")]:::store
    RES -->|"match and freshness gates"| VER[("verified")]:::store
    VER -->|"daily snapshot"| MAN[("manifest: ETags, counts, hashes")]:::store
    MAN -->|"read by hash"| DUCK["DuckDB in worker, saved SQL only"]:::code
    DUCK -->|"numbers with query_id"| QR[("diag.query_run")]:::store
    VER -->|"upsert current state"| WH[("Postgres wh: current state for sends")]:::store
    classDef code fill:#F1F3F5,stroke:#868E96,color:#212529
    classDef store fill:#F3EEFF,stroke:#7A5AF8,color:#24124D
```

How to read: data moves left to right; only the verified zone feeds manifests and Postgres; DuckDB reads only through a manifest [OF S4; TT §4].

### 8.2 Stores and their physical homes

Each store with its physical home and per-table writer role. Every table has exactly one writer role (AD-27). Where OF lets code write part of an agent's store, that part is a separate table (CF-19).

| Store [OF §3] | Physical home | Tables and writer role | Readers |
|---|---|---|---|
| Fleqi warehouse | S3 lake zones; Postgres `wh` | All: `code_pipeline` (`account`, `contact`, `account_member`, `account_lineage`, `identity_link`, `billing_state`, `consent`, `connection`, `credential`, `sync_cursor`, `webhook_receipt`, `source_freshness`, `manifest`) | Analyst via saved SQL; Lead Follow-up via agent views; Measurement |
| Brain store | Postgres `brain` | `agent_brain`: `source_document`, `chunk`, `fact`, `fact_version`, `proof_item`, `objection`, `metric_contract_version`, `brain_version` | All agents through views |
| Diagnostics | Postgres `diag` | `agent_analyst`: `query_proposal`, `finding`, `evidence_card`, `value_number`, `data_issue`; `code_gateway`: `query_run`; deploy job: `query` | Orchestrator, Messenger, Critic |
| Missions + Library | Postgres `mission` | `agent_orchestrator`: `card`, `library_entry`, `flag`; `code_workflow`: `state`, `pin`, `dependency` | All agents, founder |
| Follow-up ledger | Postgres `ledger` | `agent_followup`: `lead`, `lead_step`, `reply_classification`, `outcome`, `owner_task`, `objection_tag`, `thread_summary`; `code_workflow`: `lead_timer`; `code_policy`: `lead_score`; `app_api`: `takeover` | Orchestrator totals, Messenger briefs, Brain tags, founder |
| Templates + drafts | Postgres `msg` | `agent_messenger`: `template_version`, `draft_free_line`, `claim_ledger_entry`, `brief`, `pack`, `suggested_answer`; `code_workflow`: `draft`, `draft_render`; `code_policy`: `template_mode` | Critic (current draft only), founder |
| Verdict log | Postgres `verdict` | `agent_critic`: `verdict` (append-only) | Orchestrator totals, founder |
| Results + audit log | Postgres `results`; S3 audit and MIME buckets | `code_measure`: `assignment`, `measurability`, `finding_rank`, `result`, `forecast_outcome`; `code_policy`: `approval`, `review_event`, `suppression`, `policy_check_result`, `pause_event`, `offer_grant`, `holdout_lookup`; `code_send`: `send_intent`, `ses_event`, `inbound_message`; `code_gateway`: `tool_call`; `code_workflow`: `agent_run`, `run_step`, `llm_call`; `code_audit` via `audit_append()`: `audit_event` | Agents totals only; founder everything |

Not agent memory: `platform` (settings, members, roles, plans, presence, confirmations, notification intents, actor name map; writer `app_api`, except `notification_intent` via `notify_enqueue()` owned by `code_notify`), `wf.run_schedule` (`code_workflow`), `rm` read models (`code_readmodel`). Founder-authored inputs (offer menu, caps, lead rules, brand guide, exclusions, approvers) live in `platform.settings_version`; the Brain store references them by version (CF-20). Confirmations of facts, the metric contract, missions and templates are `platform.confirmation` rows written only by `app_api`.

### 8.3 Core entities

```mermaid
erDiagram
    WORKSPACE ||--o{ ACCOUNT : "owns"
    ACCOUNT ||--o{ CONTACT : "has"
    WORKSPACE ||--o{ MISSION : "runs"
    MISSION ||--o{ ASSIGNMENT : "splits"
    ACCOUNT ||--o{ ASSIGNMENT : "assigned once per mission"
    MISSION ||--o{ LEAD : "enrols treated"
    LEAD ||--o{ DRAFT : "per step"
    TEMPLATE_VERSION ||--o{ DRAFT : "renders"
    DRAFT ||--o{ CLAIM_LEDGER_ENTRY : "cites"
    CLAIM_LEDGER_ENTRY }o--|| FACT_VERSION : "or"
    CLAIM_LEDGER_ENTRY }o--|| QUERY_RUN : "or"
    DRAFT ||--o{ VERDICT : "reviewed by"
    DRAFT ||--o| APPROVAL : "bound by hash"
    APPROVAL ||--o| SEND_INTENT : "at most one"
```

How to read: every entity carries `workspace_id` (tenant key). Versioned: `fact_version`, `template_version`, `brain_version`. Append-only: `verdict`, `send_intent` transitions, `assignment`, `audit_event`.

### 8.4 Grant matrix

W writes own tables; R reads granted views; V reads holdout-filtered views; T reads totals views only; blank means no grant. Enforced by Postgres grants [TT §4].

| Role | Warehouse | Brain | Diagnostics | Missions + Library | Ledger | Templates + drafts | Verdict | Results + audit | Platform settings |
|---|---|---|---|---|---|---|---|---|---|
| `agent_brain` | | W | | R | R (tags) | | | T | R |
| `agent_analyst` | saved SQL via DuckDB | R | W | R | | | | T | R |
| `agent_orchestrator` | | R | R | W | T | | T | T | R |
| `agent_followup` | V | R | | R | W (V) | | | T | R |
| `agent_messenger` | | R | R | R | R (briefs, V) | W | | T | R |
| `agent_critic` | | R | R | R | | R (current draft) | W | T | R |
| `code_pipeline` | W | | | | | | | | R |
| `code_gateway` | | | W (`query_run`) | | | | | W (`tool_call`) | |
| `code_workflow` | R | R | R | W (state) | W (timers) | W (draft, render) | R | W (runs) | R |
| `code_policy` | R | R | | R | W (`lead_score`) | W (mode) | R | W (approvals, suppression) | R |
| `code_send` | R | | | R | R | R (render) | | W (sends) | R |
| `code_measure` | R | | R | R | R | | | W (measurement) | R |
| `code_readmodel` | V | R | R | R | V | R | R | R | R |
| `app_api` | V | R | R | R | V | R | R | R (no assignment) | W |

### 8.5 Holdout-filtered views

Agent roles and every human-facing read go through views that remove accounts held out by any mission not yet `final` (CF-23). A view runs with its owner's privileges, so callers need no grant on `results.assignment`; FORCE RLS still applies to the owner [TT §4]. Human twins `wh.v_account_human`, `ledger.v_lead_human` and `msg.v_export_human` use the same predicate; the Owner lookup (§11.2) is the only human path that reads an arm.

```sql
CREATE VIEW ledger.v_lead_agent AS
SELECT l.* FROM ledger.lead l
WHERE NOT EXISTS (
  SELECT 1 FROM results.assignment s
  JOIN mission.state m ON m.mission_id = s.mission_id
  WHERE s.arm = 'holdout' AND m.status NOT IN ('final','closed','rejected','invalid')
    AND s.account_id IN (SELECT l.account_id UNION
        SELECT ancestor_id FROM wh.account_lineage WHERE account_id = l.account_id));
GRANT SELECT ON ledger.v_lead_agent TO agent_followup, agent_messenger;
```

### 8.6 Constraint specs for the approval and send tables

```sql
CREATE TABLE results.approval (
  approval_id uuid PRIMARY KEY, workspace_id uuid NOT NULL, draft_id uuid,
  kind text NOT NULL CHECK (kind IN ('exact','standing','autopilot')),
  binding_hash bytea NOT NULL,   -- sha256(canonical_mime || recipients || offer_terms)
  approver_pid uuid, auth_assurance text CHECK (auth_assurance IN ('aal1','aal2')),
  state text NOT NULL CHECK (state IN ('pending','approved','revoked','expired','consumed')),
  approved_at timestamptz, expires_at timestamptz,
  CHECK (kind <> 'exact' OR state = 'pending' OR (approver_pid IS NOT NULL
         AND expires_at <= approved_at + interval '48 hours')),
  CHECK (kind <> 'autopilot' OR approver_pid IS NULL),
  CONSTRAINT standing_disabled CHECK (kind <> 'standing'));  -- dropped only if D-02 signed (OD-04)
CREATE UNIQUE INDEX approval_one_live ON results.approval (draft_id) WHERE state IN ('pending','approved');
```

```sql
CREATE TABLE results.send_intent (
  send_intent_id uuid PRIMARY KEY, workspace_id uuid NOT NULL, mission_id uuid NOT NULL,
  lead_id uuid NOT NULL, step int NOT NULL, contact_id uuid NOT NULL,
  approval_id uuid NOT NULL REFERENCES results.approval, draft_render_id uuid NOT NULL,
  message_id text NOT NULL UNIQUE,  -- hmac(...)@sub.domain, deterministic [TT §9]
  state text NOT NULL CHECK (state IN
    ('scheduled','queued','leased','sent','uncertain','blocked','cancelled')),
  due_at timestamptz NOT NULL, lease_expires_at timestamptz, ses_message_id text,
  UNIQUE (workspace_id, lead_id, mission_id, step),   -- one send per step, ever [TT §9]
  CHECK (state <> 'sent' OR ses_message_id IS NOT NULL),
  CHECK (state <> 'leased' OR lease_expires_at IS NOT NULL));  -- trigger send_intent_guard: SM-06 only
```

### 8.7 Other invariant-bearing constraints
Each remaining constraint and the invariant it proves.

| Table | Constraint | Proves |
|---|---|---|
| `results.assignment` | PK `(mission_id, account_id)`; no UPDATE or DELETE grant; trigger rejects both | INV-19 |
| `msg.draft` | Insert trigger requires a completed split for the mission (`mission.state.split_done_at IS NOT NULL`) | INV-19 |
| `results.suppression` | PK `(workspace_id, scope, address_hash)`, scope in `workspace`, `domain`, `platform`; no DELETE grant | INV-09 |
| `msg.claim_ledger_entry` | `CHECK (num_nonnulls(fact_version_id, query_id) = 1)`; FKs; trigger requires a confirming `platform.confirmation` for the fact version | INV-10, INV-22 |
| `diag.query_run`; `diag.finding`, `value_number`, `evidence_card` | PK `query_id`; `NOT NULL manifest_hash, metric_contract_version, query_version`; insert only for an `active` query; findings, values and cards carry `query_id NOT NULL REFERENCES diag.query_run` | INV-11, INV-20 |
| `brain.fact_version` | `CHECK (kind <> 'trust' OR source_document_id IS NOT NULL)` [TT §20 P2] | INV-22 |
| `results.audit_event` | Monthly partitions; `prev_hash`, `hash`; insert only through `audit_append()`; no UPDATE or DELETE grant [TT §4] | INV-26 |
| `results.llm_call` | `NOT NULL run_id, alias, model_id, prompt_version, effort`; usage columns non-negative | INV-27 |
| `msg.template_version`; `msg.template_mode` | Versions immutable with `content_hash NOT NULL`; trigger: `autopilot` requires Premium and `autopilot.required_independence` satisfied | INV-06, INV-24 |
| `mission.card` | `CHECK (holdout_share BETWEEN 0.10 AND 0.50)` [OF §5] | INV-19 |
| `mission.state` | Unique partial index on `workspace_id` where `type = 'execute'` and status in `confirmed` to `measuring` | INV-28 |
| `wh.connection` | Unique partial index: one active source per `(workspace_id, category)` [TT §8] | §12.1 |
| `ledger.owner_task` | Trigger rejects an account held out (same predicate as §8.5) | INV-03 |
| `results.offer_grant` | Trigger rejects amounts above the offer cap and mission credit budget | INV-32 |
| All tenant tables | `workspace_id NOT NULL`; RLS policy `workspace_id = current_setting('app.workspace_id')::uuid`; FORCE RLS | INV-01 |

### 8.8 query_id and manifests

- `query_id = sha256(sql || params || manifest_hash || metric_contract_version)` [TT §4]. Only `active` queries create one; lifecycle is SM-11.
- A manifest lists object ETags, row counts and hashes of the verified zone for one workspace and date. Manifests and the objects they name are immutable (Proposed: S3 versioning on the lake bucket; objects are never overwritten). Reconnecting a tool, re-running identity resolution or a late backfill writes new objects and a new manifest; the `query_id` changes and old numbers stay replayable (concern 20).
- `query_run` stores the result rows and a result hash. A receipt resolves any number to `query_id`, run time, data age and value [PV §8]. The simulated flag travels with data: `wh.connection.is_simulated` marks every record, the manifest has `simulated = true`, and `query_run`, `finding`, `result` copy it. The running total excludes simulated results by CHECK; the UI tags them "Simulated" (INV-29).

### 8.9 Identity resolution

- Deterministic union-find with provenance in `wh.identity_link` (rule, source, time) [TT §8]. People match by email, accounts by domain [BPF §2]. `tldts` gives the public suffix; no plus-stripping on B2B domains; free-mail domains never match by domain and become one-person accounts [TT §8; OF U-02]. Resolved IDs are stable: a merge keeps both IDs and writes `wh.account_lineage`; a split mints a new ID with lineage. Measurement and holdout views follow lineage (§11.6).
- Match rate is computed per source and overall; the weakest source is reported [PV §7]. Under 80% blocks S8 onward (INV-17).

### 8.10 Search

Brain search is pgvector HNSW on `halfvec(1024)` plus `tsvector`, merged with RRF [TT §4] (CF-12). When Bedrock is unavailable, search uses full-text only [TT §5.3]. The app's search box uses full-text over human holdout-filtered views [PV §8].

### 8.11 Retention, minimisation and deletion
Each retention rule; the tenant lifecycle is SM-09.

| Item | Rule | Source |
|---|---|---|
| Versions, ledger changes, verdicts | Kept for the life of the workspace | BPF §6; TT §11 |
| Audit log | Append-only; Merkle roots in S3 Object Lock (compliance mode) hold hashes only | TT §4 |
| Personal names in audit | Entries hold pseudonymous actor and contact IDs; `platform.actor_name` maps them and is erasable | PV §9.9 |
| Warehouse data | Kept while the tool is connected; on disconnect removed unless A-3 is approved (OD-03) | BPF §6; OF A-3 |
| EU minimisation profile | `privacy.retention_profile = eu_min`: raw MIME 90 days, transcripts 180 days, traces 30 days; read by `retention.purge` | TT §11 |
| US-only inference | `privacy.inference_geo = us` read by LLMPort on every call; 1.1x price | TT §5.1 r7 |
| Temporal histories | IDs only; closed histories at most 90 days | TT §6 |
| Batch data at Anthropic | Deleted once results are stored | TT §5.1 r4 |
| Workspace deletion | WF-14: crypto-shred the DEK by retiring its KMS grant and deleting the wrapped key; purge S3 prefixes, vectors, Parquet, MIME and traces within 30 days; delete the SES Tenant and identity; issue a deletion certificate | TT §11 |
| Backups | PITR 35 days and cross-region copies outlive the 30-day purge (CF-22, OD-20) | TT §4 |
| Contact erasure (DSAR) | Delete the contact's rows and MIME; keep only the suppression address hash so the person is never emailed again | TT §11; Derived |

### 8.12 Migrations

drizzle-kit generates reviewed SQL; migrations are expand-and-contract and wait behind a manual approval job [TT §4, §12]. A contract step ships only after every workflow started on the old shape has closed (§7.8). Tests run on Testcontainers with real RLS [TT §12].

## 9. State machines and invariants

This section decides which states each object can hold, who may move it, and which rules can never be broken. Each diagram shows one object; labels name the trigger and the actor (code, agent or person); guards and side effects are in §9.2.
Depends on: §8.6, §8.7, CMP-03 to CMP-06, CMP-13, AD-06, AD-27.

### 9.1 State machines

SM-01 Mission, Execute [OF §5]. How to read: left to right is the normal life; `paused` returns to `running` only by a person.
```mermaid
stateDiagram-v2
    proposed --> invalid: card validation fails (code)
    proposed --> rejected: Check 2 declined (person)
    proposed --> confirmed: Check 2 confirmed (person)
    confirmed --> preparing: S12 starts (code)
    preparing --> awaiting_approval: drafts gated (code)
    awaiting_approval --> running: first approval (person) or Autopilot (code)
    running --> paused: auto-pause (code) or pause (person)
    paused --> running: resume after review (person)
    running --> measuring: play window ends (code)
    measuring --> provisional: provisional label (code)
    provisional --> final: retention check (code)
```
SM-02 Mission, Advise and Instrument [OF §4]. How to read: no emails; rejection works as in SM-01; `closed` follows a done mark, a play window or an event arriving.
```mermaid
stateDiagram-v2
    proposed --> confirmed: Check 2 confirmed (person)
    confirmed --> in_progress: owner task created (code)
    in_progress --> closed: window ends or event seen (code), not doing (person)
```
SM-03 Draft and verdict [OF §4 S15, S16]. How to read: `revise` loops at most twice; a third Revise counts as Block [OF U-05].
```mermaid
stateDiagram-v2
    created --> in_review: free line written, policy passed (code, agent)
    created --> blocked: policy check fails (code)
    in_review --> passed: Pass (agent)
    in_review --> revise: Revise (agent)
    revise --> in_review: revision written (agent)
    in_review --> blocked: Block or third Revise (agent, code)
```
SM-04 Approval [TT §9; OF §2]. How to read: only `approved` can be consumed by a send.
```mermaid
stateDiagram-v2
    pending --> approved: approve on review page (person) or Autopilot rule (code)
    pending --> revoked: decline or send back (person)
    pending --> expired: 48 h pass (code)
    approved --> revoked: undo before pickup (person)
    approved --> consumed: sender lease (code)
    approved --> expired: 48 h pass (code)
```
SM-05 Template and mode [OF §2]. How to read: every template starts in Ask; drop-back to Ask is immediate.
```mermaid
stateDiagram-v2
    proposed --> ask: template approved (person)
    proposed --> declined: template declined (person)
    ask --> autopilot: Owner switches on (person)
    autopilot --> ask: flag, pause, template or fact change (code), or by hand (person)
```
SM-06 send_intent [TT §9]. How to read: no path leads from `uncertain` or `blocked` back to `queued`.
```mermaid
stateDiagram-v2
    scheduled --> queued: due, enqueued (code)
    scheduled --> cancelled: undo, newer reply, takeover (person, code)
    queued --> leased: live re-check passes (code)
    queued --> blocked: live re-check fails (code)
    leased --> sent: SES accepted, recorded (code)
    leased --> uncertain: crash or timeout, not reconciled (code)
    uncertain --> sent: reconciled by Message-ID (code)
    uncertain --> cancelled: operator confirms not sent (person)
```
SM-07 Lead [BPF §3.4; OF §4 S19]. How to read: every lead ends in an outcome or with a person.
```mermaid
stateDiagram-v2
    planned --> active: first step due (code)
    active --> waiting: step sent (code)
    waiting --> active: reply sorted or next step due (agent, code)
    active --> handed_off: hand-raise, question, takeover, budget stop (agent, person, code)
    active --> closed: outcome set (agent)
```
SM-08 Connection [TT §8]. How to read: a failed test stays in `testing` with an error; freshness is a per-source gate (§12.4), not a state.
```mermaid
stateDiagram-v2
    requested --> testing: credential stored (code)
    testing --> backfilling: test passes (code)
    backfilling --> ready: match rate at least 80% (code)
    backfilling --> blocked: match rate under 80% (code)
    blocked --> ready: field mapped, rematch passes (person, code)
    ready --> disconnected: disconnect (person) or token revoked (code)
```
SM-09 Workspace [OF §2; TT §11]. How to read: `paused` stops agents and sending; safety code keeps running.
```mermaid
stateDiagram-v2
    onboarding --> active: Check 1 confirmed (person)
    active --> paused: pause all (person) or AI budget reached (code)
    paused --> active: resume (person) or new month (code)
    active --> deleting: delete confirmed (person)
    deleting --> deleted: purge done, certificate issued (code)
```
SM-10 Brain version and fact [BPF §3.1; TT §6]. How to read: two chains; only confirmed facts are citable.
```mermaid
stateDiagram-v2
    building --> committed: five builders done, one commit (code)
    building --> aborted: any builder fails (code)
    committed --> superseded: next version committed (code)
    inferred --> confirmed: Check 1 or fact review (person)
    confirmed --> retired: retired or source changed (person, code)
```
SM-11 Saved query [TT §4]. How to read: only `active` queries can mint a `query_id`.
```mermaid
stateDiagram-v2
    proposed --> reviewed: approval, EXPLAIN, limits, parameter schema (person)
    reviewed --> active: merged and deployed (code)
    active --> retired: replaced by a new version (code)
```

### 9.2 Guarded transitions
Each guarded transition with its trigger, guard, side effects, writer role and audit event; unguarded transitions only write the state and an audit event.

| SM | Transition | Trigger and actor | Guard | Side effects | Writer | Audit event |
|---|---|---|---|---|---|---|
| SM-01 | proposed to invalid | WF-05 validation, code | Any of the seven rules in §11.1 fails | Failed rule returned to the Orchestrator | `code_workflow` | `mission.invalid` |
| SM-01 | proposed to confirmed | Check 2, Owner or Admin | Card valid; role allowed | `platform.confirmation`; `mission.pin`; start WF-06 | `app_api`, `code_workflow` | `mission.confirmed` |
| SM-01 | preparing to awaiting_approval | WF-06, code | Split done (INV-19); template approved | Approval batch; approval email | `code_workflow` | `mission.awaiting_approval` |
| SM-01 | running to paused; back | Auto-pause or person; resume by Owner or Admin | Threshold crossed (§10.8); resume needs a review record | `pause_event`; templates drop to Ask; re-check blocks at once | `code_policy`, `code_workflow` | `mission.paused`, `mission.resumed` |
| SM-01 | measuring to provisional to final | WF-10, code | Billing synced past close; integrity checks pass (§11.4); retention data present for final | Label; forecast outcome; lesson run; holdout released at final | `code_measure`, `code_workflow` | `result.provisional`, `result.final` |
| SM-03 | in_review to passed, revise or blocked | Critic run, agent | Code checks ran first; required independence available | Verdict with independence fields; revision count | `agent_critic` | `verdict.submitted` |
| SM-04 | pending to approved; approved to revoked | POST on review page, Owner or Admin; Undo | `aal2` session; flagged rows opened; spot checks read; claims approved when the batch exceeds 25 [PV §9.2]; hash equals current render; undo only while the `send_intent` is `scheduled` or `queued` | `send.schedule` job in the same transaction; undo cancels the `send_intent` | `code_policy` | `approval.granted`, `approval.revoked` |
| SM-05 | ask to autopilot | Owner | Premium; 20 drafts approved unchanged; Critic independence at `autopilot.required_independence`; sign-in within 10 min [OF §2] | Notice to every approver | `code_policy` | `template.autopilot_on` |
| SM-06 | queued to leased | Sender, code | Every check in §10.3 passes inside one transaction | Lease 120 s (Proposed); approval to `consumed` | `code_send`, `code_policy` | `send.leased` |
| SM-06 | leased to uncertain | `send.reconcile`, code | Lease expired; no SES record for the Message-ID after 15 min (Proposed) | Contact suppressed for the mission; page on-call | `code_send` | `send.uncertain` |
| SM-07 | active to handed_off | Lead Follow-up, person or code | Category hand-raise or question; takeover; budget stop | Owner task; alert | `agent_followup`, `app_api` | `lead.handed_off` |
| SM-08 | backfilling to blocked; ready to disconnected | Code; person or revoked token | Match under 80% [TT §8]; none | Data issue; WF-13 pauses dependants | `code_pipeline` | `connection.blocked`, `connection.disconnected` |
| SM-09 | active to deleting | Owner | Sign-in within 10 min; workspace name typed [PV §9.9] | WF-14 | `app_api` | `workspace.deleting` |
| SM-10 | building to committed; inferred to confirmed | WF-03 committer, code; Owner or Admin | All five builders succeeded; trust facts need `source_document_id` | New `brain_version`; `platform.confirmation` | `agent_brain`; `app_api` | `brain.committed`, `fact.confirmed` |
| SM-11 | reviewed to active | PR merge and deploy | Human approval, `EXPLAIN`, row and time limits, parameter schema [TT §4] | `diag.query` row | `migrator` | `query.activated` |

### 9.3 Invariant catalog and fitness functions
Each invariant with its source, enforcement, automated check (TT §12 tools only) and the shortest attack with what stops it. Tests run in CI unless the check says nightly.

| ID | Statement | Source | Enforced by | Fitness check | How it could break, and what stops it |
|---|---|---|---|---|---|
| INV-01 | A transaction scoped to one workspace MUST NOT read or write another's rows | TT §4, §12 | `workspace_id NOT NULL`; FORCE RLS; `SET LOCAL app.workspace_id` in `withRole` | Cross-tenant fuzz, Vitest and Testcontainers, 0 leaks [TT §20 P1] | A new table ships without RLS: a migration test fails any tenant table lacking FORCE RLS and a policy |
| INV-02 | An agent role MUST read only its granted views and write only its own tables | OF §3; TT §1 r2 | Grants per `agent_<name>`; token allow-list and scopes | Cross-agent fuzz, 0 leaks; grant snapshot test | A grant added to a role: the snapshot diff fails the build and needs an ADR |
| INV-03 | A holdout account MUST NOT receive a Fleqi email or a Fleqi task | BPF §8; TT §1 r3 | Filtered views; re-check `holdout = false`; owner-task trigger; WriteBackGateway refusal | Invariant test "Holdout never receives a Fleqi email or task"; page on any holdout-touch attempt, count always 0 [TT §12] | A new view reaches an agent unfiltered: grants exist only on filtered views and the invariant test fails |
| INV-04 | Agent roles MUST NOT read holdout membership or holdout accounts | BPF §6; TT §20 P4 | No agent grant on `results.assignment`; views filter with owner privileges | Role test: permission denied on `assignment`; zero holdout rows from every agent view | A totals tool narrows to one account: totals tools return mission-level aggregates only |
| INV-05 | Human list, search, export and task paths MUST NOT show holdout accounts except one logged Owner lookup | PV §4, §9.5 | Human views; `holdout_lookup()` logs and returns one arm | Vitest and Playwright on Leads, search, CSV and CRM export | A new screen reads a base table: `app_api` has no grant on account base tables |
| INV-06 | No mission email sends without a valid approval whose binding hash matches, or an Autopilot approval row | OF §1 r1; TT §9, §12 | `approval_id NOT NULL`; hash recomputed in the send transaction | Invariant test "No send without a matching approval hash"; fast-check on edits after approval | Edit after approval: render changes, hash mismatches, send blocked |
| INV-07 | A `send_intent` MUST cause at most one SES call; an unknown outcome is never retried | TT §9 | Unique step key; lease, send, record; deterministic Message-ID; `uncertain` | Kill `sender` mid-call, 0 duplicate deliveries [TT §12, §20 P5] | Two senders race: `FOR UPDATE` and the state guard let one lease; expiry goes to reconcile |
| INV-08 | A contact MUST NOT get more than 1 mission email in 7 days or 3 in 30 days | BPF §8; TT §9 | Advisory lock per contact and cap query in the send transaction | fast-check over 10k schedules [TT §20 P5] | Two intents for one contact in parallel: the lock serialises the cap check |
| INV-09 | A suppressed or opted-out contact MUST NOT be sent to; unsubscribes apply at once on every plan | OF §1 r8, §2 | Suppression and consent in the send transaction; safety code has no plan gate | Invariant test; Playwright RFC 8058 one-click test | Pro founder offline: suppression runs in `api` and `sender`, not in agents |
| INV-10 | Every claim MUST resolve to a confirmed fact version or a `query_id` | BPF §3.5; TT §12 | Claim-ledger CHECK, FKs, confirmation trigger; Critic code stage | Invariant test "Every claim resolves"; grounding gate at least 99.5% | Model invents a fact ID: FK fails; draft goes to Revise |
| INV-11 | Every number shown or sent MUST be placed by code; model text contains no digit | TT §1 r6; PV §8 | Typed slots; `query_id NOT NULL`; digit check | Invariant test "Every number has a query ID"; faithfulness gate 0 | Model writes a numeral: the digit check blocks before review |
| INV-12 | Each table MUST have one writer role; writes are versioned or append-only | OF §1 r5; TT §1 r2 | Grants; `audit_append()`; immutable version tables | Invariant test "One writer per store" over catalog grants | A migration grants a second writer: the catalog test fails |
| INV-13 | Only CMP-03 starts agent runs; agents never call agents; every Gateway call carries a valid run token | OF §1 r4; TT §1 r5 | Token minted only in CMP-03; verified on every call | Vitest rejects missing, expired, foreign tokens; Semgrep forbids run starts outside workflows | A Graphile job starts a run: Semgrep rule fails the build (CF-24) |
| INV-14 | No agent run can read a credential or call a company tool | TT §1 r1 | No agent grant on `wh.credential`; KMS context limited to custody module; no such tool | Cross-agent fuzz; Semgrep on KMS `Decrypt` | Injected text asks for a tool call: no tool reaches a company tool |
| INV-15 | The reviewer MUST differ from and not be weaker than the writer, see no writer reasoning or earlier drafts, and record its independence | TT §1 r4, D-03; OF §1 r9 | Registry rule; `v_critic_draft`; handler-set verdict fields | Registry tests; seeded corpus at least 98%, one third by Messenger models (nightly) | Alias points at the writer's model: registry refuses at start; Critic pauses (FM-21) |
| INV-16 | A send MUST NOT happen when any evidence source it uses is past its limit | TT §8; OF §1 r7 | Per-source freshness check in the send transaction | Stale data in any category blocks sends [TT §20 P5] | Sync stalls silently: freshness moves only on successful syncs |
| INV-17 | Diagnostics and missions MUST NOT run under 80% match | BPF §5; TT §8 | WF-04 gate on `match_report` per source and overall | Match test [TT §20 P1] | One good source hides a bad one: the weakest source gates |
| INV-18 | An expired approval MUST NOT send | BPF §8; TT §9 | `expires_at` checked with database `now()` in the send transaction | 48 h expiry in time-skipping tests [TT §20 P4] | Sender clock skew: only database time is used |
| INV-19 | Assignment MUST precede any draft, be seeded and stratified, and never change | TT §10; OF S13 | Draft insert trigger; assignment PK, no UPDATE or DELETE | fast-check on balance; trigger test | A Batch draft prepared early: the trigger rejects drafts before the split |
| INV-20 | A `query_id` MUST replay to identical numbers | TT §4 | Content-addressed ID; immutable manifests and objects | Replay test [TT §20 P3]; quarterly game day | An object overwritten: lake objects are never overwritten; ETag mismatch fails the run |
| INV-21 | A Brain version MUST commit once, in one transaction, after all five builders succeed | TT §6 | WF-03 barrier; single transaction | Partial failure gives no commit; byte replay [TT §20 P2] | One builder times out: barrier fails; prior version stands |
| INV-22 | A trust fact MUST have a source document and a confirmation; an unconfirmed fact never appears in an email | BPF §3.1; TT §20 P2 | `fact_version` CHECK; claim-ledger confirmation trigger | Database test | Founder rejects a fact: no confirmation row, claims blocked |
| INV-23 | Recipients, tools and timing MUST NOT come from model output | TT §7 | Tool schemas lack such fields; S12 picks contacts; business-hours function sets times | Injection suite 0 escapes; tool-schema snapshot | A reply asks to email someone else: no tool takes an address |
| INV-24 | Raising autonomy MUST need the Owner, a fresh sign-in and notice to approvers; lowering is instant; always-ask items never auto-send | OF §1 r10, §2 | Step-up policy; `template_mode` trigger; eligibility function | Vitest role and step-up tests; fast-check on always-ask categories | Hijacked Admin: Admin lacks the grant; Owner needs sign-in within 10 min |
| INV-25 | No GET MUST change state; approval needs a signed-in POST with step-up | OF §2; PV §6 | Route rules; CSRF token; review page | Semgrep on GET handlers; Playwright scanner-click test | A mail scanner opens every link: GET renders only |
| INV-26 | The audit log MUST be append-only and hash-chained; only code writes it | TT §4 | `audit_append()`; no UPDATE or DELETE; nightly Merkle root in Object Lock | Nightly chain verification | An operator edits a row: no grant; verification fails against the locked root |
| INV-27 | No model call MAY run past the run budget or the monthly AI budget; safety code continues | OF §2, §3; TT §5.1 r1 | Checks before each call in LLMPort; plan gate | Vitest with synthetic usage | A long tool loop: the check runs before every call |
| INV-28 | At most one Execute mission per workspace from confirmed to provisional | OF §4; OF §5 | Unique partial index on `mission.state` | Testcontainers race test | Two confirmations race: the index rejects one |
| INV-29 | Simulated data MUST NOT be shown or summed as real | RM §6; PV §18 | `is_simulated` propagation; CHECK on totals; UI tag | Vitest on totals; Playwright tag test | Sample and real data mix: one source per category; flag per connection |
| INV-30 | Fleqi notification email MUST NOT use a customer domain or count toward caps or auto-pause | OF §2 | Separate identity and tenant; `send_intent` CHECK allows class `mission` only | Vitest on counters | An approval email enters the mission queue: the CHECK rejects it |
| INV-31 | Auto-pause MUST fire at each threshold; limits only tighten; only Owner or Admin resumes | BPF §8; OF §6 | Policy counters; tighten-only settings | Auto-pause fires at every threshold [TT §20 P5] | An Admin loosens a limit: the settings API rejects it |
| INV-32 | Only the WriteBackGateway MAY write to a company tool; it refuses holdout accounts; Fleqi never changes billing | TT §8; OF §6 | Own OAuth scope and audit stream; holdout check; no billing write | Semgrep on write verbs outside it; daily scope check | A connector adds a write: Semgrep fails the build |
| INV-33 | Mission pins MUST NOT change after Check 2 | PV §9.2; TT §10 | `mission.pin` insert-only; runs resolve via pins | Vitest: changed registry still uses the pin | Registry update mid-mission: pinned IDs win |
| INV-34 | Temporal payloads MUST carry IDs only | TT §6 | `IdsOnly<T>` types | TypeScript compile; Semgrep | An email passed into a workflow: type error |

## 10. Approval, send and reply path

This section decides how an email goes from drafted to sent exactly once, how a reply becomes an outcome, and what stops a wrong send.
Depends on: CMP-04, CMP-05, SM-04, SM-06, INV-03, INV-06 to INV-09, INV-16, INV-18, INV-25, INV-30, INV-31, AD-11 to AD-13.

### 10.1 Approval design

- Binding: `binding_hash = sha256(canonical_mime || recipients || offer_terms)`; canonical MIME excludes the `Date` header. The hash is recomputed from the stored render inside the send transaction [TT §9].
- Kinds (CF-08, CF-09): `exact` is the baseline; `autopilot` is Premium only and unreachable until OD-01; `standing` exists in the schema but a CHECK blocks it until D-02 is signed (OD-04).
- Request: one approval email per batch from Fleqi's identity, hot-lead items at once. It has no approve button; its link opens the review page. Approving by reply, or by opening a link, is impossible [OF §2]. The review page shows each exact email with footer, the Critic verdict, the claim ledger, the models and inputs the Critic saw, and the send window and caps [PV §9.2].
- Step-up (CF-07): approving needs an `aal2` session (default of OD-08). Raising autonomy, changing approvers and changing offers need a sign-in within 10 min [OF §2].
- Review rules live on the server. `results.review_event` records `row_opened`, `spot_check_read` and `claim_approved`. The approve call is refused unless this approver opened every flagged row and both spot-check rows. Above 25 rows (OD-16), every distinct claim needs approval and 10 random rows need reading [PV §9.2]. An edit creates a new render, re-runs the Critic and changes the hash, so the old approval cannot match.
- A batch is offered only when every email in it will send before its 48 h expiry [PV §9.2]. A reminder goes at `approval_reminder_after`, default 24 h (CF-11). An expired draft re-runs S16 before returning [OF §6].
- Undo works until pickup: revoke is allowed while the `send_intent` is `scheduled` or `queued` [PV §9.2]. A removed recipient stays in the treated group for measurement.

### 10.2 Two email classes

Mission email and Fleqi's own email never share an identity, a queue or a counter [OF §2] (INV-30).

| Property | Mission email | Fleqi notification email |
|---|---|---|
| From | Founder's name at the company subdomain [PV §12] | Fleqi's own domain for approval requests, sign-in links, digests and alerts [OF §2] |
| SES identity | One SES Tenant per workspace [TT §9] | Platform tenant `fleqi-platform` (Proposed) |
| Queue | `results.send_intent` then `send.fifo` | `platform.notification_intent`, drained by `sender` |
| Caps, auto-pause | Counted | Never counted |
| Suppression scope | Workspace and domain | Platform |
| Body | Typed template, plain text and minimal HTML, postal address, unsubscribe link, RFC 8058 headers; no open pixel, no link rewriting [TT §3, §5.2] | Plain text; links open Fleqi only [PV §12] |

### 10.3 The send transaction

`sender` takes a `queued` intent from `send.fifo` and runs one Postgres transaction [TT §9]:

1. `SELECT ... FOR UPDATE` the `send_intent`; require state `queued`. Take `pg_advisory_xact_lock` on the contact.
2. Live re-check; every item MUST hold [TT §9; OF §4 S18]: (a) approval `approved` and unexpired by database time, or Autopilot eligibility still true; (b) binding hash matches; (c) contact not suppressed at any scope and consent not opted out; (d) caps of 1 in 7 days and 3 in 30 days hold, counting `leased`, `sent` and `uncertain`; (e) `holdout = false`, lineage-aware; (f) no inbound message from the contact newer than the draft; (g) account not already paid; (h) owner has not taken over; (i) every cited evidence source within its freshness limit; (j) now inside the recipient's business hours; (k) mission `running`, no open `pause_event`, workspace not paused; (l) sending domain verified and its SES Tenant active.
3. Any failure: state `blocked` with the reason; an audit event; nothing sent [OF §6].
4. Success: state `leased` with a 120 s lease (Proposed); approval `consumed`; commit.
5. Outside the transaction: SES `SendEmail` with the stored raw MIME and its deterministic Message-ID, 10 s timeout (Proposed); MIME archived to S3.
6. Record `sent` with the SES message ID. On error or timeout the row stays `leased` for reconcile.

The lease commits before the SES call on purpose: a transaction held across the call would roll back after SES accepted the mail and invite a duplicate. The window between commit and call is bounded by the 10 s timeout. Business hours come from one shared Luxon function using the contact's IANA zone, then the workspace zone; with neither, the send is held [TT §3] (CF-26).

### 10.4 Idempotency and the uncertain path

- The step key `(workspace, lead, mission, step)` is unique, so a step sends at most once, ever. `send.fifo` deduplicates on `send_intent_id`; the consumer re-checks state [TT §9].
- `send.reconcile` handles every lease past expiry. It looks for an SES event carrying the Message-ID. Found: `sent`. Not found after 15 min (Proposed): `uncertain`, the contact is suppressed for the mission, and on-call is paged (RB-01). It never re-sends [TT §9]. An operator who proves the mail was not sent marks the intent `cancelled`; the account skips that step. Queue topology is in §5.4.

### 10.5 SES events, inbound mail and unsubscribe

- Events: SES configuration set to SNS `ses-events` to SQS, consumed by `sender` [TT §9]. The subscription is created by OpenTofu in the same account; the queue policy accepts only that topic ARN and the consumer checks `TopicArn`. Events deduplicate on the SES event ID and are stored by Message-ID even if the `send_intent` is not yet `sent`; suppression applies at once. A hard bounce or complaint suppresses the contact (a complaint also at domain scope) and feeds the counters; a soft bounce only counts (Proposed).
- Inbound: MX on the subdomain, SES receipt rule, S3 `mime`, `inbound-mail` queue, then `mailparser` and `email-reply-parser` in `sender`. Matching uses the plus-addressed HMAC token, then `References` and `In-Reply-To`; duplicates drop by Message-ID [TT §9].
- A new inbound message cancels the contact's `scheduled` intents at once, on every plan [OF §2], and enqueues `reply.route` for sorting (Premium at once; Pro at the next app open).
- Unsubscribe: `List-Unsubscribe` and `List-Unsubscribe-Post` point to `POST /u/{token}`; the token is an HMAC of workspace, contact and message, with no expiry. `GET /u/{token}` only renders a confirm page. The POST suppresses through the Policy Engine in `api`, with no plan or agent dependency [TT §5.2; OF §2].

### 10.6 Auto-pause counters

Each counter, its threshold and its window; the Policy Engine updates counters inside the event transaction and writes `pause_event`, which the send re-check reads at once.

| Counter | Pauses at [BPF §8] | Window and denominator (Proposed) | Fed by |
|---|---|---|---|
| Bounces | over 3% | Mission sends to date | SES hard bounce |
| Unsubscribes | over 2% | Mission sends to date | One-click POST, link, reply category |
| Negative replies | over 5% | Mission sends to date; negative = not interested, says something is wrong, unsubscribe request | Reply classification |
| Complaints | the second complaint | Count per mission | SES complaint |
| False claim | any | Count per mission | Reply "says something is wrong"; a cited fact edited or withdrawn [OF §6] |

No minimum denominator applies, so a small mission can pause early; that is accepted as fail closed. Limits can only be tightened; resume needs an Owner or Admin and drops the mission's templates to Ask [OF §6]. The weekly harm check of PV §19 item 4 is OD-13.

### 10.7 Deliverability controls
Each deliverability control and whether code or a runbook owns it.

| Control | Code or runbook | Source |
|---|---|---|
| One SES Tenant and one subdomain per workspace; Easy DKIM; custom MAIL FROM | Code: `send.domain_setup` | TT §9 |
| DMARC `p=quarantine`, then `reject` after 2 clean weeks; seed tests (GlockApps, own seed inboxes); Postmark DMARC Digests | Runbook RB-15 with a code check of digests | TT §9 |
| Shared IP pools; dedicated IPs only above about 50k emails a month per domain | Configuration | TT §9 |
| Auto Validation and API validation at enrolment | Code at S12 | TT §9 |
| Warm-up rate for new subdomains | OD-19; seam is a re-check item reading `send.domain_daily_limit` | Derived |
| Header and link safety: headers set by code; slot values escaped, CR and LF stripped; links checked against the allow-list | Code: `render.mime` | TT §3, §7 |

### 10.8 Sequences

Normal send. How to read: one approval leads to one lease and one SES call.
```mermaid
sequenceDiagram
    participant P as Owner or Admin
    participant API as api with Policy Engine
    participant DB as Postgres
    participant SND as sender
    participant SES as SES
    P->>API: POST approve with aal2 session and CSRF token
    API->>DB: review rules, hash, approval approved, send.schedule job
    SND->>DB: send_intent scheduled, due_at from business hours
    SND->>DB: due: queued, then lock, live re-check, leased
    SND->>SES: SendEmail with deterministic Message-ID
    SES-->>SND: accepted, SES message ID
    SND->>DB: sent, MIME archived
```
Crash in the middle of a send (FM-07). How to read: the outcome is found by Message-ID or declared uncertain; nothing is resent.
```mermaid
sequenceDiagram
    participant SND as sender
    participant DB as Postgres
    participant SES as SES
    participant REC as send.reconcile
    SND->>DB: leased, lease 120 s
    SND->>SES: SendEmail, task killed before record
    REC->>DB: find expired lease
    REC->>DB: look up SES events by Message-ID
    alt event found
        REC->>DB: sent
    else none after 15 min
        REC->>DB: uncertain, suppress contact for mission, page on-call
    end
```
Reply handling. How to read: code holds sends first; the agent sorts afterwards.
```mermaid
sequenceDiagram
    participant R as Recipient
    participant SES as SES and S3
    participant SND as sender
    participant DB as Postgres
    participant LF as Lead Follow-up run
    R->>SES: reply to plus-address
    SES->>SND: inbound notice via queue
    SND->>DB: inbound_message, cancel scheduled intents for the contact
    SND->>DB: enqueue reply.route
    DB->>LF: WF-15 run: one of 9 categories
    LF->>DB: outcome, handoff, unsubscribe suppression or false-claim pause
```
Hot-lead fallback (WF-11, Premium). How to read: nothing reaches a holdout account; without an approval no fallback sends.
```mermaid
sequenceDiagram
    participant WE as WF-11
    participant PE as Policy Engine
    participant OW as Owner
    participant MS as Messenger and Critic runs
    participant SND as sender
    WE->>PE: holdout check, then tier A
    WE->>OW: alert at once with brief
    WE->>MS: fallback render, Critic review
    WE->>OW: approval request at once (Ask)
    alt owner takes over within 1 business hour
        WE->>SND: cancel fallback
    else no action and fallback approved
        WE->>SND: send.schedule, due now
    end
```

## 11. Measurement architecture

This section decides how treatment and holdout are assigned, protected, analysed and labelled.
Depends on: CMP-06, WF-10, INV-03 to INV-05, INV-19, INV-20, INV-29, AD-21, AD-26.

### 11.1 Card validation and the power gate

Code validates every card at S10 [OF §5]: (1) all fields present; (2) metric in the confirmed metric contract; (3) play exists, offer on the menu, budget within its cap; (4) holdout share 10% to 50%; (5) every fact used is confirmed; (6) forecast midpoint at least the provable lift, or more than one run planned, or marked Directional by design; (7) no other Execute mission running or awaiting its provisional label. Provable lift and runs needed follow OF §5 with 80% power and a 90-day baseline `p0`. TT §10's size-based holdout (30% below 5k accounts, 20% above 10k) is shown at Check 2 as a recommendation; the default stays 20% (CF-04, OD-05).

### 11.2 Assignment and holdout isolation

- Measurement assigns at S13, before any draft exists: arm from a seeded `HMAC(mission_id, account_id)`, clustered by account, stratified by segment and tier [TT §10] (INV-19).
- Agents never see arms or holdout accounts (INV-04). People see counts only; the Owner-only `holdout_lookup(account_id)` function logs each call and the result page prints the count [PV §4, §9.5, §9.6].
- A hand-raise from a holdout account gets nothing from Fleqi; the optional code-only owner alert is OD-02 [OF A-2].
- Zero-touch check: sends, owner tasks, alerts, exports and write-backs that reach a holdout account are counted; any non-zero count voids the label and pages [TT §12; PV §9.6].

### 11.3 Analysis

Two-proportion z-test at a fixed horizon, by intention to treat; CUPED on pre-period usage and paid propensity; confidence sequences for monitoring only; pooling by stratified fixed-effect with the combined interval as the square root of summed variances [TT §10]. Formulas are in BPF §7 and OF §5 and are not repeated. The two counts are never added; revenue is "added" only when Attributed; cost per extra paid account comes from `offer_grant` and metered extra usage [TT §10]. Groups are compared only when the window closes [PV §9.4].

### 11.4 Integrity checks that gate a label
Each check that must pass before a label is shown.

| Check | If it fails | Source |
|---|---|---|
| Split matches the planned share (sample-ratio test, p at least 0.001, Proposed) | No label is shown | PV §9.6 |
| Holdout touched: 0 emails, 0 tasks | No label; page | PV §9.6; TT §12 |
| Holdout lookups during the window | Printed on the result; label stands | PV §9.6 |
| Billing synced past the close | Wait; after 72 h (Proposed) label Inconclusive | PV §9.6; OF §5 |
| Match at least 80%; definitions version equals the pin | Inconclusive | TT §8; PV §9.2 |

### 11.5 Labels and timing

- Execute labels follow OF §5: Attributed, Directional, Negative, Inconclusive. The provisional label comes at window end; the final label after the retention check, which requires treatment no worse on retained paid; month 3 is reported only [OF §5]. The UI shows "Attributed, pending retention" until final [PV §9.6]. The Directional rule is OD-12.
- Advise and Instrument results carry `result_kind = non_causal` with labels Directional, Inconclusive or Negative, and never count as extra paid accounts (CF-18) [OF §4; TT §10].
- A forecast hit is a measured lift inside the forecast range; Confidence = (hits + 1) / (scored missions of that play type + 2) [OF §5]. The running total sums measured Execute missions with a combined interval and excludes simulated results.

### 11.6 Edge cases
Each edge case and the rule that settles it.

| Case | Rule |
|---|---|
| Accounts merged after assignment | Each original account keeps its arm for ITT; outcomes follow lineage; for sending, the merged account counts as holdout if any part is (fail closed) |
| Account split after assignment | New IDs inherit the parent arm through `wh.account_lineage` |
| Contact moves to another account | Arm follows the account at split time; a send is blocked if either account is held out |
| Late events or billing | Later data can change only the final label, with a new `query_id` |
| Removed recipient or unsent email | Stays in treatment (ITT) [BPF §7] |
| Account created after the split | Not in the mission |
| Paid account | Cannot re-enter a free-to-paid mission [OF §4 S21] |
| Simulated data | Labels computed and tagged Simulated; never in the running total |

## 12. Ingestion and connectors

This section decides how company data enters Fleqi, who holds the keys, and which gates it passes.
Depends on: CMP-01, SM-08, INV-14, INV-16, INV-17, INV-32, AD-14, AD-16, AD-17, AD-18, AD-28.

### 12.1 Connector interface and lifecycle

Every connector implements TT §8's interface; the lifecycle is SM-08; one source per category is a unique partial index, and a connected warehouse replaces that category's connector [TT §8].

```ts
interface Connector {                       // TT §8
  authenticate(ctx): Promise<Credential>;
  backfill(ctx, cursor?): AsyncIterable<RawRecord>;   // 90 days; billing 180 days
  incremental(ctx, cursor): AsyncIterable<RawRecord>;
  handleWebhook(ctx, payload): RawRecord[];
  normalize(raw): CanonicalRecord[];
  health(ctx): { freshness, matchRate, rateLimitHeadroom };
}
```

### 12.2 Credential custody

- OAuth uses Arctic with PKCE. The callback lands on `api`, which at once KMS-encrypts the code and verifier under context `purpose:connector-intake` and enqueues `connector.exchange_code`. The `api` role may Encrypt but not Decrypt that context (Proposed).
- The Data Pipeline decrypts, exchanges, and stores tokens envelope-encrypted with the workspace DEK under `{workspace_id, purpose:connector}` [TT §8, §11]. API keys follow the same path. A refresh worker uses jitter and a lock per provider [TT §8].
- Granted scopes are checked at connect time and daily by `connector.verify_scopes`; any write scope outside the WriteBackGateway's own grant blocks the connection (concern 29).

### 12.3 Sync modes, cursors and rate limits

Backfill covers 90 days, billing 180 [TT §8]. Webhooks come first; polling only reconciles; cursors are checkpointed in `wh.sync_cursor` [TT §8]. Token buckets per provider, `Retry-After` honoured, `opossum` circuit breakers and daily quota tracking guard rate limits [TT §8]. Polls run at half each freshness limit on Premium (events and usage every 3 h, CRM, billing and support every 12 h; Proposed, CF-27); on Pro they run at app open plus webhooks [OF §2].

### 12.4 Identity, match and freshness gates

- Identity resolution is §8.9. A match rate under 80%, per source or overall, blocks S8 onward [TT §8] (INV-17).
- Freshness is checked per evidence source inside the send transaction: events and usage at most 6 h; CRM, billing and support at most 24 h; replies in real time [TT §8] (CF-05, OD-06). Limits are settings that only tighten [PV §9.9].
- S4 imports existing opt-outs and consent fields into `wh.consent`; contacts with unknown consent are excluded until the founder sets a rule [PV §7] (OD-17).

### 12.5 Disconnect, reconnect and write-back

- WF-13 revokes the credential, cancels syncs, pauses dependent missions through `mission.dependency` and notifies the founder [TT §8]. Baseline: data is removed and affected missions close Inconclusive [OF A-3]. If OD-03 is approved, the last manifest stays frozen; the seam is the `retention.on_disconnect` setting read by WF-13.
- Reconnecting creates new manifests; old `query_id`s stay replayable from their snapshots (§8.8).
- The WriteBackGateway has its own OAuth scope, audit stream and idempotency keys, refuses holdout accounts, and is off in the MVP; CSV export is the default [TT §8; OF U-13]. A "write opt-outs only" scope is OD-14.

### 12.6 Event ingest API and sample data

`POST /v1/events` takes a per-workspace ingest key, stored hashed, and validates a Zod schema [TT §8]. It enforces a 256 KB body limit (Proposed), a rate limit and idempotency on `event_id`, then enqueues to `ingest`; k6 load-tests it [TT §12]. Sample data enters through the same API and zones on a connection marked `is_simulated = true`, so the MVP uses the production path (CF-13; RM §6).

### 12.7 Crawler and SSRF controls

`crawler` runs on demand with `fetch`, `sitemap.xml`, `/llms.txt`, Readability and turndown; Crawlee or Playwright only for script-heavy sites; Firecrawl only as a paid last resort through an ADR [TT §8]. All its traffic goes through Squid (egress class E4, §5.3): HTTP and HTTPS only, private and metadata ranges denied after DNS resolution, every redirect re-checked, size and time limits. It writes only to the S3 raw zone and has no database grant. Founder uploads are parsed with `unpdf`, with OCR only when needed [TT §8].

### 12.8 Categories and launch implementations

The `Connector` interface covers all 14 categories; launch implementations follow TT §8 (CF-13).

| Category [BPF §5] | Need | Launch implementation | Main readers |
|---|---|---|---|
| CRM | Required | HubSpot | Buyer Brain, Lead Follow-up, S12 |
| Product analytics | Required | PostHog, Mixpanel, event ingest API | Analyst, Lead Follow-up |
| Billing and subscriptions | Required | Stripe | Measurement, send re-check, Analyst |
| Email sending | Required | Fleqi-managed SES on the subdomain | Send Service |
| Website, docs, trust center | Required | Public crawl | Buyer Brain |
| Usage metering | Required for API or usage pricing | Stripe meters; Orb, Metronome, Lago, OpenMeter allowed [TT §8] | Analyst, value numbers |
| Support and help desk | Recommended | Second wave | Buyer Brain |
| Calendar and scheduling | Recommended | Second wave | Lead Follow-up (booked meetings) |
| Data warehouse | Optional | Second wave; replaces category connectors | Data Pipeline |
| AI observability | Optional | Later; metadata and counts only | Analyst [OF U-23] |
| Team messaging | Optional | Slack, second wave; one chosen channel | Alerts (CF-15) |
| Company enrichment | Optional | Later; company level by domain | S12 fit score [OF U-23] |
| Call recordings | Optional | Later; founder-approved calls only | Buyer Brain |
| Review platforms | Optional | Later; public pages | Buyer Brain |

API and usage-pricing workspaces MUST connect a metering source before diagnostics start [TT §8].

Recipe for connector number n: implement `Connector` in `packages/connectors-<tool>`; add its host list to the manifest (egress class E3); list its read-only scopes; register its category; add recorded-fixture contract tests and the kill-mid-sync test; ship behind the one-source-per-category index.

## 13. External interfaces and access control

This section decides what the API exposes, who may call what, and how the UI's needs are met without business logic in the browser.
Depends on: CMP-13, CMP-04, INV-05, INV-24, INV-25, AD-19, AD-20, AD-22.

### 13.1 API resource groups

Zod schemas generate OpenAPI 3.1 and the `hc` client from one source [TT §3]. Roles are in §13.7.

| Group | Paths (Proposed) | Notes |
|---|---|---|
| Auth | `/v1/auth/*` | better-auth; sign-in landing renders a button; passkeys, TOTP |
| Workspace, team, settings | `/v1/workspace`, `/v1/members`, `/v1/settings/{key}` | Versioned; tighten-only keys enforced |
| Connections | `/v1/connections`, `/v1/connections/oauth/callback` | KMS-encrypt-only intake (§12.2) |
| Confirmations, findings, receipts, why | `/v1/confirmations`, `/v1/findings`, `/v1/receipts/{kind}/{id}`, `/v1/why/{decision_id}` | Confirmations cover facts, metric contract, missions, templates; receipts in §13.9 |
| Missions | `/v1/missions`, `/v1/missions/{id}/pause`, `/resume`, `/end-early` | Signals WF-06 |
| Leads | `/v1/leads`, `/v1/leads/{id}/takeover`, `/v1/owner-tasks` | Human holdout-filtered views |
| Approvals | `/v1/approval-batches/{id}`, `/review-events`, `/approve`, `/v1/approvals/{id}/undo` | `aal2`; POST only |
| Results, exports, lookup | `/v1/results`, `/v1/exports/csv`, `/v1/exports/crm`, `/v1/holdout/lookups` | Exports carry `fleqi_attribution = none (context only)` [PV §9.6] |
| Agents, runs, stores, stream | `/v1/agents`, `/v1/runs/{id}`, `/v1/stores`, `/v1/stream` | Read models (§13.10); SSE (§13.5) |

### 13.2 Unauthenticated endpoints

Every endpoint reachable without a user session, with its abuse controls; none changes state on GET. All set a strict CSP with no inline script, `frame-ancestors 'none'` and SameSite cookies, behind Cloudflare WAF rate limits (Proposed).

| Endpoint | Purpose | Controls |
|---|---|---|
| `GET` and `POST /auth/link/{token}` | Sign-in landing | Single-use token, 15 min (Proposed); rate limit per IP and email; GET renders a button, POST signs in |
| `GET /r/{batch_id}` | Review-page link from the approval email | Redirects to sign-in without a session; renders only |
| `GET` and `POST /u/{token}` | Unsubscribe | HMAC token is the credential; RFC 8058 one-click POST needs no CSRF token by design; GET renders a confirm page |
| `POST /v1/events` | Event ingest | Ingest key, schema, size and rate limits (§12.6) |
| `POST /v1/webhooks/{provider}` | Vendor and Paddle webhooks | Size limit; raw payload enqueued; verification in §13.3 |

### 13.3 Inbound webhooks

Each webhook is verified before use, deduplicated in `wh.webhook_receipt` by provider event ID, and accepted only inside a 5-min timestamp window (Proposed). Out-of-order events never overwrite newer state: state objects are re-fetched from the provider API. A message that fails 5 receives goes to its DLQ (Proposed).

| Source | Verified by | With |
|---|---|---|
| HubSpot, Stripe | Data Pipeline in `worker` | Provider signature header and the app or endpoint secret |
| Paddle (Fleqi billing) | `api` | Paddle signature and platform secret from SOPS [TT §13] |
| SES events | `sender` | Queue policy on the topic ARN; `TopicArn` check |

### 13.4 Error model

Every error answers what failed, what was protected and what to do [PV §11]:

```json
{ "error": { "code": "E_STALE_DATA", "what_failed": "Billing data is past its limit", "retryable": false,
  "what_was_protected": "Sends are on hold. Nothing was sent.", "action": "check_connection", "reference_id": "01J..." } }
```

### 13.5 SSE channels

`GET /v1/stream` keeps one connection per tab with topics `runs`, `approvals`, `freshness` and `mission:<id>`. `api` fans out from Postgres `LISTEN/NOTIFY` on a dedicated connection [TT §2, §4]. Events carry IDs and counts only; the client refetches read models. The connection also refreshes Pro presence (§7.4). Status lines such as "Running, step 2 of 3" are built by code from `results.run_step` [PV §9.8, §10].

### 13.6 Internal queue, topic and signal catalog

Queues and topics are in §5.4; their consumers are in §7.2. Temporal signals (all carry IDs only): `appOpened`, `dataRefreshed`, `connected`, `matchReady`, `check1Confirmed`, `missionConfirmed`, `missionRejected`, `pause`, `resume`, `endEarly`, `factWithdrawn`, `connectionLost`, `templateApproved`, `templateChanges`, `templateDeclined`, `approved`, `declined`, `sentBack`, `billingSyncedPastClose`, `ownerTookOver`, `fallbackApproved`, `markedDone`, `notDoing`, `eventSeen`, `cancel`. `api` signals directly; `sender` and Graphile jobs signal through `wf.signal`.

### 13.7 Role-by-action matrix

OF §2 governs Owner and Admin; Member follows PV §4; Viewer exists only if OD-07 approves it (CF-06). Roles are data: one permission set per role in `platform.role_permission`.

| Action | Owner | Admin | Member | Viewer | Step-up |
|---|---|---|---|---|---|
| Approve emails, approve fallback | yes | yes | no | no | `aal2` session |
| Confirm facts, missions, templates | yes | yes | no | no | none |
| Raise autonomy (Ask to Autopilot) | yes | no | no | no | Sign-in within 10 min; every approver notified |
| Lower autonomy; pause all; pause, resume or end a mission | yes | yes | no | no | none |
| Change approvers and roles | yes | no | no | no | Within 10 min; everyone notified |
| Change offer menu and caps | yes | no | no | no | Within 10 min |
| Tighten auto-pause limits; set holdout share default | yes | no | no | no | none |
| Lead rules, exclusions, always-ask list | yes | yes | no | no | none |
| Connect or disconnect tools | yes | no | no | no | none |
| Take assigned hot leads; see leads and replies | yes | yes | yes | totals only | none |
| Look up one account's arm | yes | no | no | no | Logged |
| Delete workspace | yes | no | no | no | Within 10 min; typed name |

### 13.8 Rate limits and frontend rules

Per user, per workspace and per IP limits sit in better-auth and Hono middleware with in-process LRU counters [TT §4, §11]; Cloudflare WAF fronts them. A distributed limiter waits for its TT §18 trigger. The browser only writes intent; every rule, number and state change lives on the server [TT §6]. The SPA uses TanStack Query against read models; there is no SSR [TT §3]. The result-card download is rendered in the browser from data the API returned [PV §9.6].

### 13.9 Receipts and "why"

Any displayed number, claim or fact resolves through `/v1/receipts/{kind}/{id}` to its `query_run`, `fact_version` or `brain_version`, with run time, data age and value [PV §8]. Agent decisions store the code rule and the agent judgement in separate fields; `/v1/why/{decision_id}` returns both with their inputs' receipts, never model reasoning or a confidence percentage [PV §8].

### 13.10 Read models and speed budgets

Read models are Postgres tables in `rm`, written only by `code_readmodel` from holdout-filtered views.

| Read model | Serves | Budget [PV §17] | Refreshed by |
|---|---|---|---|
| `rm.today` | Today | Page under 1 s | `rm.refresh` on run, approval and result notifications; 5-min fallback (Proposed) |
| `rm.results` | Results, result pages | Under 400 ms | WF-10 on each label |
| `rm.approval_queue` | Approvals | Interaction under 100 ms | Policy Engine notifications |
| `rm.lead_list` | Leads | Under 400 ms | WF-15 completions |
| `rm.agent_desk`, `rm.store_registry` | Agents, Memory | Under 400 ms | Run close; store writes |
| `rm.freshness` | Freshness pill, data health | Under 100 ms | `pipeline.verify` |

## 14. Security architecture

This section decides the threats Fleqi defends against, where keys live, and who may reach what.
Depends on: §3.3, §5.3, §5.7, CMP-01, CMP-02, CMP-05, INV-01 to INV-05, INV-14, INV-23, INV-25, AD-17, AD-18.

### 14.1 Threats

Each threat with its control, the test that proves the control, and what risk remains.

| ID | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| TH-01 | Prompt injection in a reply or page reaches an email | Envelopes; dual-LLM; no recipient, tool or timing in outputs; Critic code stage; human approval; link allow-list [TT §7] | Injection suite, 0 escapes [TT §12] | A plausible phrase passes Critic and reviewer; Autopilot stays off (OD-01) |
| TH-02 | Cross-tenant read | FORCE RLS; `SET LOCAL`; DuckDB STS credentials limited to the workspace prefix [TT §4] | Cross-tenant fuzz | A bug in a SECURITY DEFINER function; such functions are few and tested |
| TH-03 | Holdout leak to agents or people | Filtered views; logged Owner lookup; zero-touch check | INV-03 to INV-05 tests | An Owner reveals an arm; logged and printed on the result |
| TH-04 | Credential theft | KMS envelope; purpose contexts; two custodians; encrypt-only intake in `api` [TT §11, D-01] | Semgrep on KMS calls; IAM plan review | A compromised `worker` task can decrypt connector tokens; rotate (RB-12) |
| TH-05 | Approval spoofing and scanner clicks | No approve control in email; POST with CSRF and `aal2`; review events [OF §2] | Playwright scanner test | A phished `aal2` session; approvals expire in 48 h |
| TH-06 | Sender-reputation abuse | Caps; auto-pause; Owner-only autonomy; one SES Tenant per workspace isolates reputation [TT §9] | SES Tenant isolation verified [TT §20 P5] | Damage within caps before a pause |
| TH-07 | Supply chain | Exact pins, lockfile integrity, Socket.dev, Renovate, gitleaks, Trivy, Semgrep OSS, Syft SBOM, Harden-Runner [TT §11]; no vendor MCP at launch; never `npx -y` [TT §7] | CI on every PR | Zero-day in a pinned package; the SBOM speeds response |
| TH-08 | Insider or operator access | No standing access; second-person break-glass; audit; pseudonymous audit names (§14.6) | Quarterly access review | Two colluding engineers (OD-18) |
| TH-09 | SSRF through crawl or link checks | Squid E4; private and metadata ranges denied after DNS resolution; crawler has no database grant [TT §11] | Private-IP and DNS-rebinding tests | Hostile content on an allowed site is still only data |
| TH-10 | Webhook forgery | Signature, timestamp window, dedup; state re-fetched from the provider (§13.3) | Forged-payload tests | A leaked secret until rotated |
| TH-11 | LLM data leakage | Minimised prompts; Batch deleted after use; LLM spans only in Langfuse; emails hashed in traces; pino redaction; Sentry scrubbing [TT §5.1 r4, §11, §12] | Redaction tests | Batch data kept up to 29 days at the provider, disclosed in the DPA |
| TH-12 | Key compromise | One CMK used only through KMS grants; key IDs on run tokens; short token expiry; rotation (§14.2) | Rotation game day | CMK administrator misuse; activity logging is OD-26 |
| TH-13 | Replay of tokens, webhooks, approvals or unsubscribes | Open-run and `jti` check; timestamp windows; approvals single-use; unsubscribe idempotent | Replay tests | A replayed unsubscribe is harmless |
| TH-14 | Backup exposure | RDS and S3 encrypted with the CMK; access only by break-glass | Restore game day | Deleted data persists in backups up to 35 days [TT §4] (OD-20) |
| TH-15 | Denial of service on the send queue | FIFO groups per domain; per-workspace concurrency; DLQ; `sender` isolated and killable [TT §3, §6] | Queue-depth alert; k6 on ingest | One workspace slows only its own domain group |
| TH-16 | Header or MIME injection through slot values | Typed slots; CR and LF stripped; React Email escaping | fast-check on slot values | None known |
| TH-17 | Unsubscribe token forgery | HMAC with a per-workspace key | Vitest | Low |
| TH-18 | Founder account takeover | Passkeys or TOTP for approvals; session rotation; rate limits [TT §11] | Auth tests | Email-only sign-in until OD-08 settles methods |

### 14.2 Key hierarchy, custody and rotation
Each key, its custodian, its KMS context and its rotation.

| Key | Custodian | Context | Rotation (Proposed unless tagged) |
|---|---|---|---|
| One KMS CMK [TT §2] | AWS KMS; roles use it only through KMS grants per workspace | All | Automatic yearly rotation |
| Workspace DEK, wrapped by the CMK | `platform.workspace_key` | `{workspace_id, purpose}` [TT §11] | Re-wrap on demand; crypto-shred by retiring the workspace grant and deleting the wrapped key |
| Connector tokens and keys | Data Pipeline | `purpose:connector` | Provider refresh |
| Company's own sending-provider key (later) | Send Service | `purpose:send` [TT D-01] | Provider rotation |
| OAuth intake ciphertext | `api` encrypts only | `purpose:connector-intake` | Single use |
| Run-token signing key (EdDSA) | Workflow Engine | `purpose:run-token` | Monthly with an overlap of one run timeout |
| Deploy secrets: better-auth, webhook secrets, Temporal namespace credential, observability keys | SOPS; CI through KMS `purpose:deploy`, developers through age [TT §11] | `purpose:deploy` | Runbook RB-12 |
| RDS credentials | Secrets Manager [TT §11] | none | Secrets Manager rotation |
| Direct Anthropic API key | Exists only during FM-13 | none | Deleted after the incident [TT §5.3] |

CI holds no long-lived keys; GitHub OIDC issues short-lived AWS roles [TT §11].

### 14.3 IAM roles per deployable
Each task role with what it may and may not do.

| Role (Proposed) | Allowed | Denied |
|---|---|---|
| `fleqi-api-task` | KMS Encrypt for `purpose:connector-intake`; SQS send to `ingest`; S3 put to `docs`; KMS Decrypt for `purpose:deploy` | Decrypt of connector, send or run-token contexts; SES; Bedrock; Claude Platform on AWS |
| `fleqi-worker-task` | KMS Decrypt for connector, run-token and deploy; S3 lake read and write; per-run STS for DuckDB; Bedrock; Claude Platform on AWS; SQS `ingest` consume; run the crawler task | SES; `purpose:send` |
| `fleqi-sender-task` | SES send and tenant management; SQS `send.fifo`, `ses-events`, `inbound-mail`; S3 `mime`; KMS Decrypt for send and deploy | Bedrock; Claude Platform on AWS; S3 lake; connector context |
| `fleqi-crawler-task` | S3 put to the raw website prefix | Everything else |
| `fleqi-ci-deploy`, `fleqi-ci-migrate` | OIDC from protected branches; deploy services; run the migration task | Data reads |
| `fleqi-breakglass` | Time-boxed read through `ops_readonly` | Writes |

### 14.4 Review and approval pages

Session cookies are HttpOnly, Secure and SameSite=Lax; every POST carries a CSRF token; approve needs `aal2`; pages load no third-party script (Proposed). Email links carry only an opaque batch ID. Sign-in links are single-use and open a page with a button; a fresh sign-in means within 10 min [OF §2]. A replayed approve POST fails because the approval is consumed or the hash differs.

### 14.5 Privacy and compliance controls

Counsel signs the legal text; this table maps each obligation to the mechanism that makes it true [TT §11].

| Obligation | Control |
|---|---|
| GDPR DPA; subprocessors Anthropic, AWS, Paddle, Sentry, Langfuse, Grafana Labs | Egress classes E1 and E2 only; Temporal holds IDs only, so it is not a subprocessor [TT §6] |
| DSAR export and delete | Export from human views; contact erasure (§8.11) |
| CAN-SPAM, ePrivacy "existing relationship", CASL windows | Relationship rule in S12 (OD-17); postal address and unsubscribe in every mission email; RFC 8058 |
| Gmail and Yahoo: unsubscribes honoured within 2 days | Safety code on every plan [OF §2] |
| EU AI Act transparency | Founder is the sender; any disclosure line is fixed template text set by counsel, never a model's choice |
| EU minimisation; US-only inference | `privacy.*` settings read by `retention.purge` and LLMPort (§8.11) |
| Trust claims | Only confirmed trust facts with source documents (INV-22) |

### 14.6 Break-glass and operator access

Default (OD-18): no standing human access to tenant data. An engineer requests `fleqi-breakglass` with a reason, and a second engineer or the CTO approves. Access lasts at most 4 h (Proposed) through `ops_readonly`, on the read replica once it exists. Every step writes an audit event. Until Scenario B, Metabase runs locally on demand with that read-only role [TT §4]. AWS API activity logging is not named by any source (OD-26).

### 14.7 Pentest scope

Mandatory before GA [TT §11]: public endpoints (§13.2); sign-in and step-up; review and approval pages; RLS isolation; Tool Gateway token checks; crawler SSRF; webhook verification; send idempotency; IAM roles; key custody.

## 15. Reliability, observability and operations

This section decides what happens when each part fails, how failure is seen, and how the team recovers.
Depends on: §7.7, §10.4, SM-06, INV-07, INV-16, INV-27, FM-01 to FM-36.

### 15.1 Failure-mode matrix

Covers every row of OF §6 and TT §5.3 plus derived cases; behaviour is always fail closed.

| ID | Component | Failure | Behaviour | Detection | Recovery |
|---|---|---|---|---|---|
| FM-01 | Data Pipeline | Match rate under 80% | Setup and S8 onward blocked [OF §6] | Match SLI | Founder maps a field (RB-05) |
| FM-02 | Data Pipeline | Evidence source past its limit (CF-05) | Data issue; sending steps stop [OF §6] | Freshness SLI pages | Sync recovers; sends resume through the re-check (RB-04) |
| FM-03 | Data Pipeline | Tool disconnected or token revoked | Sync stops; dependent missions pause [OF §6] | Connection state | Reconnect; OD-03 |
| FM-04 | Workflow Engine | A step fails non-retryably | Fails closed; founder flagged [OF §6] | `run_step`; Sentry | Fix input; new run |
| FM-05 | Agent run | Run over its token budget | Trim, split, summarise, else a person [OF §3] | Ladder events; 1-in-20 review | Budget change by PR |
| FM-06 | Workflow Engine | Monthly AI budget reached | Agents pause; safety code continues; Owner emailed [OF §6] | Cost SLI | New month or plan (RB-17) |
| FM-07 | sender | Crash or cut-off during an SES call | Reconcile by Message-ID; else `uncertain`, suppress, page [TT §9] | Page on any uncertain send | At-most-once (RB-01) |
| FM-08 | LLMPort | Model call fails | Same-model retry, then fail closed; the Critic is never replaced [OF §6] | Error rate | Automatic |
| FM-09 | Policy Engine | Approval expires | Draft re-runs S16, then back to the inbox [OF §6] | Queue-age SLI | Person re-approves |
| FM-10 | sender | Live re-check fails | Not sent; logged with reason [OF §6] | Blocked counts | Per reason |
| FM-11 | Workflow Engine | Lead with no next step | Escalated to owner: Premium hourly, Pro at app open [OF §6] | Ledger tick | Owner sets a step |
| FM-12 | Anthropic | Provider unavailable | Drafting and review wait (Batch 24 h); no new approvals; approved sends continue [TT §5.3] | Error rate; batch age | RB-06 |
| FM-13 | Claude Platform on AWS | Route unavailable | Break-glass direct key; registry route switch; audit entry; key deleted after [TT §5.3] | Error rate | RB-07 |
| FM-14 | Bedrock | Embeddings unavailable | No new embeddings; full-text search only [TT §5.3] | Error rate | Backfill embeddings |
| FM-15 | SES | SES unavailable | Messages wait with a TTL; alert; no sends [TT §5.3] | SES errors | RB-08 |
| FM-16 | Temporal Cloud | Temporal unavailable | Workers stop; ledger intact; approved sends continue (CF-30) [TT §5.3] | Worker health | RB-09 |
| FM-17 | Agent run | Refusal | Fail closed; log; alert [TT §5.1 r11] | `run_step` | Review input and prompt |
| FM-18 | Agent run | Output cut off | Discarded; one retry; then a person [OF §3] | `run_step` | Automatic |
| FM-19 | Agent run | Schema violation after one repair | Non-retryable stop [TT §5.1 r5] | `run_step` | Prompt fix |
| FM-20 | LLMPort | Provider rate limit | Token bucket backoff, same model [TT §6] | Rate metric | Automatic |
| FM-21 | Critic | Required independence unavailable | Critic paused; drafts wait; nothing approved or sent [PV §9.8] | Registry check at start | Registry fix; OD-01 |
| FM-22 | RDS | Primary instance fails (Single-AZ) | Everything stops; no lease, no send | Uptime checks | PITR restore, RPO 5 min, RTO 1 h [TT §12] (RB-10) |
| FM-23 | Queues | Poison message | DLQ after 5 receives (Proposed); alert | DLQ depth | RB-11 |
| FM-24 | Webhooks | Bad signature or outside window | Dropped and counted | Rejection rate | Rotate secret if sustained |
| FM-25 | sender | SES event arrives before the send record | Stored by Message-ID; suppression applies; linked later | none needed | Automatic |
| FM-26 | sender | SES timeout on SendEmail | Same path as FM-07 | Uncertain count | RB-01 |
| FM-27 | Data Pipeline | Identity merge spans both arms | Merged account treated as holdout for sending; ITT by lineage (§11.6) | Lineage event | Automatic |
| FM-28 | LLMPort | Batch unfinished at 24 h [TT §5.1 r4] | Resubmit once in real time if the step is still due; else skip the step | Batch age | Automatic |
| FM-29 | Squid | Proxy down | Crawl and link checks stop; drafts with unchecked links wait | Health check | Restart task |
| FM-30 | KMS | Unavailable | No decrypt: syncs stop; freshness gates then block sends | Error rate | Automatic on recovery |
| FM-31 | Policy Engine | Contact time zone unknown | Workspace zone; if none, the send is held | Blocked reason | Founder sets a zone |
| FM-32 | Buyer Brain | Confirmed fact edited or withdrawn | Mission paused; unsent drafts citing it voided [OF §6] | Fact change event | Founder review |
| FM-33 | Lead Follow-up | Reply says something is wrong | Mission paused for review [OF §6] | Category counter | Founder review |
| FM-34 | api | Paddle webhook lost | Plan state stale; nightly reconcile with Paddle (Proposed) | Reconcile diff | Automatic |
| FM-35 | Workflow Engine | Migration breaks an in-flight workflow | Prevented by expand-and-contract and Build IDs; if seen, roll back the contract step | Replay test | RB-18 |
| FM-36 | Any | Holdout-touch attempt | Blocked by the guard; page [TT §12] | Holdout-touch SLI | RB-02 |

### 15.2 SLIs, SLOs and paging
Each TT §12 paging SLI with its target and page condition.

| SLI [TT §12] | SLO | Pages when |
|---|---|---|
| Uncertain sends | 0 | Any |
| Holdout-touch attempts | 0 | Any |
| A-tier response vs 1 business hour (Premium) [BPF §4] | 90% within target (Proposed) | A lead passes its target |
| Approval queue age | No item past 36 h without its reminder (Proposed) | Breach |
| Connector freshness | Within limits (§12.4) | A source passes its limit |
| Match rate | At least 80% | Below |
| Critic block-rate drift | Within half of its 30-day mean either way (Proposed) | Breach |
| Cost per workspace vs budget | At most 100% | 80% warns, 100% pages (Proposed) |
| `api` availability | 99.5% a month (Proposed) | 5 min down |

### 15.3 Degradation modes
What keeps working and what stops when each dependency is down.

| Down | Still works | Stops |
|---|---|---|
| Anthropic | Approved sends, unsubscribes, reply intake, measurement, the UI | Drafting, review, new approvals |
| Temporal Cloud | `sender`, `api`, approvals and their scheduling | Agent runs, timers, mission progress |
| SES | Everything but sending | Sends wait with a TTL |
| `worker` | `api` reads, `sender`, unsubscribes | Syncs and agents; sends stop when evidence turns stale |
| `sender` | `api`, `worker` | Sends; SES events and inbound mail wait in SQS |
| RDS | Nothing | Everything, closed |
| Cloudflare | Workers, `sender`, safety code | UI; webhooks wait for provider retries |

### 15.4 Recovery, dead letters, telemetry and releases

- Disaster recovery: one region plus a pilot-light second region with cross-region snapshots, S3 CRR and an OpenTofu re-apply; RPO 5 min, RTO 1 h; PITR 35 days; nightly logical dump; monthly restore game day; quarterly game day that replays a mission and checks identical query IDs [TT §4, §12].
- Dead letters: every queue has a DLQ; depth above 0 alerts; re-drive always passes the live re-check again; Graphile jobs fail after 3 attempts (Proposed) and appear on the Agents page (RB-11).
- Telemetry: errors and release health go to Sentry with `beforeSend` scrubbing, and LLM spans and datasets to Langfuse. Metrics, logs, traces, alerts, on-call and uptime go to Grafana Cloud through OpenTelemetry, with pino redaction. Product evidence goes to `results.audit_event`, cost to `results.llm_call`, and one Sentry uptime monitor is the second check [TT §12]. LLM payloads never go to both Langfuse and Grafana.
- Correlation: one UUIDv7 `reference_id` per request travels as the OpenTelemetry trace ID through signal, job, workflow, activity, `run_id`, `tool_call`, `llm_call` and `send_intent`, and appears in every error [PV §11].
- Releases: deploy by image digest; roll back to the previous digest; Build IDs keep old workers for open workflows; contract migrations are never rolled back automatically; `sender` can be stopped alone [TT §3, §6].

### 15.5 Runbook index
Runbook titles and owners; contents live with the runbooks.

| Runbook | Owner |
|---|---|
| RB-01 Uncertain send; RB-02 Holdout-touch attempt | On-call engineer; CTO |
| RB-03 Auto-pause review; RB-04 Stale connector; RB-05 Match rate under 80% | On-call engineer with the founder |
| RB-06 Anthropic outage; RB-07 Claude Platform route break-glass | On-call engineer; CTO |
| RB-08 SES outage; RB-09 Temporal outage; RB-11 Dead-letter triage | On-call engineer |
| RB-10 Restore and mission replay; RB-18 Migration rollback | CTO |
| RB-12 Key and secret rotation; RB-13 Break-glass access; RB-14 Workspace deletion and certificate | CTO |
| RB-15 DMARC to reject and seed tests; RB-16 Critic gate under 98%; RB-17 AI budget exhausted | On-call engineer; CTO; founder |

### 15.6 Five bad days
Five failures traced through the design; the numbers are illustrative.

| Day | What happens | What the design does |
|---|---|---|
| Anthropic is down on a send day | Tomorrow's Batch drafts stall | Approved sends for today go out; nothing new is approved; desks show "Waiting"; Batch resumes within 24 h (FM-12) |
| `sender` is killed during an 18-email batch | 17 SES calls completed, one unknown | Reconcile finds 17 by Message-ID; one becomes `uncertain`, suppressed and paged; 0 duplicates (FM-07) |
| Stripe revokes the token mid-mission | Billing stops syncing | WF-13 pauses the mission; billing passes 24 h and every send blocks; without A-3 the mission closes Inconclusive (FM-03) |
| The founder edits the Pro price while 400 drafts wait | Drafts cite a withdrawn fact | Mission pauses; unsent drafts citing it are voided; templates drop to Ask; 0 emails carry the old price (FM-32) |
| The RDS instance fails at Scenario A | Database gone | Every lease and send stops; PITR restore within 1 h; workflows resume; leases go through reconcile (FM-22) |

## 16. Scaling, cost and evolution

This section decides how cost is held, what breaks first as Fleqi grows, and how each sanctioned change stays small.
Depends on: §5.8, §6.7, §6.12, §7.3, AD-01, AD-03, AD-09, AD-10.

### 16.1 Cost levers and where they live
Each TT §16 cost lever and the place that implements it.

| Lever, biggest first [TT §16] | Implemented in |
|---|---|
| 1. Ledger as scheduler | WF-01 `selectDue` (§7.3) |
| 2. Batch API on the scheduled draft-and-review path | WF-08; §6.8 |
| 3. Critic one tier above the writer | Alias registry (§6.7) |
| 4. Skip unchanged work by input hash | WF-16 input hash (§6.8) |
| 5. Prompt caching, most shared first | Context assembly (§6.5) |
| 6. Effort pinned per alias | Alias registry (§6.1) |
| 7. Stage-sized infrastructure | Task sizing (§5.8) |
| 8. One tool per job in observability and CI | Telemetry map (§15.4) |
| 9. No NAT Gateway | Egress classes (§5.3) |
| 10. DuckDB instead of a managed warehouse | Data zones (§8.1) |
| 11. Static SPA | CMP-13 on Cloudflare |
| 12. One KMS CMK | Key hierarchy (§14.2) |

Per-workspace enforcement: the monthly AI budget (§6.12, OD-23); per-mission credit budgets through the `offer_grant` trigger [TT §13]; the cost-per-workspace SLI (§15.2). LLM cost follows sends [TT §15], so a choice that adds model calls per send raises cost per customer and needs a note in its PR.

### 16.2 Scaling units and first bottlenecks
What each scenario runs, what breaks first, and the trigger that responds. ClickHouse for hot tenants at Scenario C is a TT §16 and §18 item.

| Scenario | Units [TT §16] | First bottleneck (Derived) | Trigger [TT §18] |
|---|---|---|---|
| A: 10 design partners | One task each; `db.t4g.medium` Single-AZ | `worker` CPU when nightly DuckDB diagnostics and Batch assembly coincide on 1 vCPU | Add a `worker` task; a customer past 60 s p95 moves to ClickHouse Cloud |
| B: 50 customers | Two `api` and two `worker` tasks; Multi-AZ plus read replica; Metabase on the replica | Postgres connections and writes from ticks and Graphile; PgBouncer transaction mode absorbs them [TT §4] | Multi-AZ at the SLA, 25-customer or $10k MRR trigger; Temporal Business at $20k MRR |
| C: 250 customers | Compute per TT §16 plus Fargate Spot; ClickHouse for hot tenants | LLM spend, about 60% of it the Critic [TT §15], then Temporal actions | DBOS if Temporal passes $400 a month before $20k MRR; cheaper Critic screen |

### 16.3 TT §18 triggers and their seams

Each trigger names the seam that keeps the change to configuration or one module.

| Trigger [TT §18] | Action | Seam |
|---|---|---|
| Temporal over $400 a month before $20k MRR | DBOS Transact on Postgres | Workflows call only activities; ledger is the scheduler; IDs-only payloads |
| MRR at least $20k | Temporal Business | Configuration |
| Critic under 98% on the seeded corpus | Raise effort, then all reviews to `critic-strong`, then withdraw D-03 and add a second family by ADR | Alias registry; `independence_level`; `autopilot.required_independence` |
| First SLA customer, 25 customers or $10k MRR | RDS Multi-AZ; two `api` and `worker` tasks | One setting; stateless tasks |
| More than 3 people on call | Grafana IRM or Better Stack | Alert rules live in Grafana |
| CI image builds over 10 min median | Depot | Build step only |
| Bedrock embeddings fail the retrieval eval | Self-host `voyage-4-nano` in `worker` | `embed` alias; `halfvec(1024)` unchanged |
| Diagnostic p95 over 60 s, or over 200M rows per 90 days for one customer | That customer to ClickHouse Cloud | Dialect files in `diagnostics/Cnn/`; manifests |
| Vector search p95 over 150 ms | VectorChord | One search function in `packages/db` |
| More than 50M vectors | Evaluate turbopuffer or LanceDB | Same search function |
| Connector 10 and over 0.5 engineer-days a week on OAuth | Nango self-hosted, auth only | `Connector.authenticate` |
| Distributed rate limiting, or over 1k SSE fan-out a second | Upstash Redis | Limiter and fan-out interfaces in `api` |
| Over 2 TB or over 3 replicas | Aurora | Postgres wire compatibility; Drizzle |
| Langfuse over $200 a month | Plan self-hosting | OpenTelemetry export |
| Telemetry over 50 GB a month | SigNoz self-hosted | OpenTelemetry export |
| First SAML or SCIM deal | WorkOS | better-auth organisation model |
| About $150k to $200k MRR | Re-check Paddle against Stripe Billing and Tax, Creem, Stripe Managed Payments | One plan webhook handler |
| Domain-verification drop-off over 20% | Entri | `send.domain_setup` |
| A new Claude generation | Re-run §15 of TT through the eval gates | Alias registry; mission pins |
| A cheaper Critic is wanted | Haiku 5.5 first-pass screen, kept only if the corpus stays at 98% | Two-stage Critic |

### 16.4 Extension recipes

- Connector: §12.8. Diagnostic: the catalog is fixed at 14 [TT §4]; SQL changes go through SM-11; a fifteenth needs an ADR.
- Tool or grant: ADR, then the grant constant, token allow-list, agent views and snapshot test together.
- Play: data, not code: a template set with typed slots reviewed through WF-07; a new slot type needs a code change in `packages/domain` (Proposed).
- Reply category: the nine are fixed [OF §7]; a change needs an ADR, an enum migration and the macro-F1 gate re-run.

### 16.5 Versioning policy

Versioned and pinned: prompts (`id@version`), templates, Brain versions, metric contract, settings, saved queries, the alias registry and the API (`/v1`). Running work keeps the versions it started with (§7.8).

### 16.6 Frozen items

Changing any of these needs an ADR: the count lock (§1); the 44 tools and 46 grants; one writer per table; the send-transaction checks (§10.3); the holdout predicate (§8.5); the five deployables; any TT technology [TT header]; the TT §17 deny list.

## 17. Mapping tables

This section decides how modules, the MVP and phase exit tests map onto this architecture.
Depends on: CMP-01 to CMP-13, WF-01 to WF-16, INV-01 to INV-34.

### 17.1 Modules to components
Each of the 12 modules and the components, workflows and tables that build it.

| Module [RM §3; MOD] | Components | Main workflows and tables |
|---|---|---|
| 01 User Registration and Onboarding | CMP-13, CMP-07 | WF-02; `platform.*` |
| 02 Business Data Integration | CMP-01 | `sync.*`, `pipeline.*`; `wh.*` |
| 03 Buyer Brain | CMP-07 | WF-03; `brain.*` |
| 04 Conversion Analytics | CMP-08, CMP-06 | WF-04; `diag.*` |
| 05 Conversion Orchestrator | CMP-09, CMP-03 | WF-05; `mission.*` |
| 06 Lead Management and Follow-up | CMP-10, CMP-04 | WF-15, WF-11; `ledger.*` |
| 07 AI Conversion Messenger | CMP-11 | WF-07, WF-08; `msg.*` |
| 08 Critic and Ethics Gateway | CMP-12, CMP-04 | `verdict.*` |
| 09 Campaign Approval and Execution | CMP-04, CMP-05, CMP-13 | WF-09; `results.approval`, `results.send_intent` |
| 10 Experimentation and Measurement | CMP-06 | WF-10; `results.assignment`, `results.result` |
| 11 Business Intelligence Dashboard (basic in the MVP, CF-14) | CMP-13 | `rm.*` |
| 12 Administration, Security and Memory (foundation, CF-28) | CMP-02, CMP-03, `packages/db` | Roles, settings, audit |

### 17.2 MVP to full build

The MVP stubs inputs, never interfaces [OF §7; RM §6].

| Area | MVP | Interface that stays identical |
|---|---|---|
| Data | Sample data, `is_simulated = true` | Event ingest API, zones, manifests |
| Sending | SES sandbox, test inboxes | `send_intent`, re-check, SES Tenant |
| Approval | Ask only (N-09) | `approval.kind`, `template_mode` |
| Diagnostics | One: activation drop-off | SM-11, `query_id` |
| Missions | One Execute mission, one play (activation nudge, no offer) | Card schema, WF-06 |
| Priority | Impact only [OF §4 S9]; confidence and urgency fixed at 1 (Derived) | `finding_rank` function |
| Replies and results | Simulated, labelled | Inbound pipeline, Measurement functions, labels |
| Hot leads | Later | WF-11 behind the Premium gate |
| Dashboard | Basic | `rm.*` read models |

### 17.3 TT §20 exit tests mapped to architecture
Each exit test and the element that proves it.

| Phase | Exit test [TT §20] | Proven by |
|---|---|---|
| 1 | Cross-tenant and cross-agent fuzz: 0 leaks | INV-01, INV-02 |
| 1 | Match rate computed; under 80% blocks Phase 3 | INV-17 |
| 1 | Metering enforced for the API segment | WF-02 gate (§12.8) |
| 1 | One source per category | `wh.connection` index (§8.7) |
| 1 | Disconnect pauses dependent missions | WF-13 |
| 1 | Kill a worker mid-sync: resume, no duplicates | Sync cursors and job keys (§7.2) |
| 2 | Every trust fact has a source document and a confirmation | INV-22 |
| 2 | A Brain version replays byte for byte; partial builder failure gives no commit | INV-21 |
| 3 | Any diagnostic replays to an identical `query_id` and numbers | INV-20 |
| 3 | The power validator rejects underpowered missions with the right N | §11.1 |
| 4 | Holdout unreadable at the database role level | INV-04 |
| 4 | Critic catches at least 98%; injection suite 0 escapes | INV-15; TH-01 |
| 4 | 48 h expiry proven in time-skipping tests | INV-18 |
| 4 | A standing approval is consented, scoped and revocable | `approval.kind = standing`, tested with the CHECK dropped in a test database (OD-04) |
| 5 | Fault injection mid-SES call: 0 duplicates and `uncertain` shown | INV-07 |
| 5 | Caps property test over 10k schedules | INV-08 |
| 5 | Stale data in any category blocks sends | INV-16 |
| 5 | Auto-pause fires at every threshold | INV-31 |
| 5 | SES Tenant isolation verified | TH-06 |
| 6 | Simulated data reproduces the reference example (N = 1,000 Directional; 5x Attributed) | §11.3, INV-29 |
| 6 | Retention timers fire; a lesson writes a new Brain version | WF-10; WF-03 |
| GA | Pentest closed | §14.7 |
| GA | Restore and replay reproduce query IDs | §15.4, INV-20 |
| GA | SLOs met; runbooks ready | §15.2, §15.5 |
| GA | DPA and subprocessor list published | §14.5 |

## Appendix A. Conflict and ambiguity register

Every conflict or ambiguity between or inside the sources, the rule applied, and the Open Decision it raises.

| ID | Conflict or ambiguity | Sources | Resolution applied | OD |
|---|---|---|---|---|
| CF-01 | Runtime platform: Cloudflare Workers stack against AWS Fargate, Temporal Cloud, RDS, static SPA | OF §3; TT §2, §14; BPF §2 (examples) | TT governs technology; OF's "Runs on" column and "Rest of the stack" dropped; Cloudflare only for DNS, WAF and static hosting | none |
| CF-02 | Model per agent: "strongest" or Sonnet 5.5 against Opus 5.5 for the Orchestrator; Critic routing | BPF §3; OF §3; TT §5.1 | TT alias registry governs; no rule depends on a model name | none |
| CF-03 | Critic independence: different family against same provider, stronger model | BPF §2, §3; OF §1 r9, A-1; PV §9.2, §9.8; TT D-03 | Independence recorded on every verdict; Ask runs on tiering; Autopilot reads the required level; Critic pauses when unavailable (§6.7) | OD-01 |
| CF-04 | Holdout default: 20% against 30% below 5k and 20% above 10k accounts | BPF §4; OF §2; PV §7; TT §10 | 20%; TT's figure is the Check 2 recommendation | OD-05 |
| CF-05 | Stale limits: 6 h and 24 h against 12 h and 48 h | BPF §5; TT §8; PV §8, §11; OF §6 | 6 h and 24 h; tighten-only settings | OD-06 |
| CF-06 | Roles: Owner and Admin; plus Member; plus Viewer | OF §2; TT §11; PV §4 | Roles are data; OF per-setting rules are the baseline | OD-07 |
| CF-07 | Sign-in and step-up methods | OF §2; TT §11; PV §6 | Step-up is a policy on actions from `auth_assurance` and `last_authenticated_at`; no GET changes state | OD-08 |
| CF-08 | Hot-lead fallback approval | OF §4, C-04; PV §9.2; TT D-02 | `approval.kind` exact, standing, autopilot; standing blocked by a CHECK | OD-04 |
| CF-09 | "Every email approved" against Autopilot on Premium | BPF §8; RM §9; OF §2, N-02 | OF governs; BPF and RM describe Ask; MVP is Ask only | none |
| CF-10 | Reply-sorting model: mid against small | BPF §3; OF C-07; TT §5.1, §15 | `small`; move to `mid` if the macro-F1 gate fails | OD-09 |
| CF-11 | Approval reminder: 24 h against once, 12 h before expiry | OF §2; PV §12 | One setting `approval_reminder_after`, default 24 h | none |
| CF-12 | Brain search: full-text against pgvector plus full-text | OF C-18; TT §4 | TT governs; full-text is the fallback | none |
| CF-13 | Launch connectors | BPF §5; TT §8; RM §6 | Interface covers 14 categories; launch per TT §8; sample data through the same path | none |
| CF-14 | Diagnostics catalog source; Module 11 priority | OF §7; TT §4; MOD 11; RM §3; OF C-12 | TT §4 fixes C01 to C14; Module 11 is basic in the MVP | none |
| CF-15 | Alert channels | PV §12, §18; OF C-20; TT §8 | Email always, Slack when connected; Teams and push later | none |
| CF-16 | Messenger routing: tier B in both "A/B" (mid) and "B/C" (small) | TT §5.1 | `mid` for tier A or offer, price or trust slots; otherwise `small` | none |
| CF-17 | Model versions locked per mission against IDs in configuration | PV §9.2, §9.8, §19; TT §5.1 | Resolved IDs pinned in `mission.pin` at Check 2 | OD-15 |
| CF-18 | Advise label: Directional at best against non-causal label | OF §4; TT §10 | `result_kind = non_causal` with Directional, Inconclusive or Negative | none |
| CF-19 | Code-computed fields inside agent stores (scores, tiers, slots) against "code writes status, timers, mode only" | OF §3, §4 S12, S15; BPF §3.4 | One writer per table; code tables listed in §8.2 | none |
| CF-20 | Offer menu, metric contract, brand guide listed in the Brain store but edited in settings | OF §3; PV §9.7 | Settings own founder inputs; the Brain references them by version | none |
| CF-21 | Over-budget run: fail closed against trim, split, summarise | TT §5.1 r1; OF §3, N-10 | OF ladder governs behaviour; TT's check is the last step before each call | none |
| CF-22 | Deletion within 30 days against PITR 35 days and cross-region copies | TT §11; TT §4 | Live data purged within 30 days; backup tail disclosed | OD-20 |
| CF-23 | When holdout accounts may be touched again is unstated | BPF §6, §8; OF §4 S21 | Held out until the mission's final label | OD-21 |
| CF-24 | "Only Temporal Schedules and events start work" against a Graphile crontab | TT §1 r5, §2; OF §1 r4 | Agent runs start only from Temporal workflows; crontab starts code jobs only | none |
| CF-25 | Only the Data Pipeline holds credentials, against the approved D-01 | BPF §2; OF §1 r6; TT D-01 | D-01 applies: the Send Service holds sending-provider keys | none |
| CF-26 | Business hours fixed at 09:00 to 17:00 against founder-set hours | TT §3; BPF §4; OF §2 | 09:00 to 17:00 local is the default; the lead-rules setting overrides | none |
| CF-27 | Sync every 6 h and 24 h equals the freshness limits, so gates would flap; Pro syncs only on app open | BPF §5; OF §2; TT §8 | Premium polls at half each limit; Pro sends hold when evidence is stale | OD-22 |
| CF-28 | Module 12 has no priority | MOD 12; RM §3, §7 | RM governs: platform foundation | none |
| CF-29 | Lead Follow-up picks each account's play against one play per mission card | BPF §3.4; OF §5 | Lead Follow-up chooses only among plays and offers on the confirmed card; the handler validates | none |
| CF-30 | Temporal outage means "no sends" against approved sends being safety code | TT §5.3; OF §2 | OF governs behaviour; `sender` does not depend on Temporal and re-checks everything in Postgres | none |

## Appendix B. Open Decisions

Each decision the founder owns, with the sanctioned options, the default already applied, what changes otherwise, and the seam.

| ID | Decision | Options (sources) | Default applied | If the answer differs | Seam |
|---|---|---|---|---|---|
| OD-01 | Critic independence for Autopilot (A-1 against D-03) | Second provider [OF A-1]; same provider, stronger model [TT D-03] | Ask on D-03 tiering; Autopilot unreachable | A-1: add a family by ADR; D-03 for Autopilot: set the level to `tier` | Registry; verdict fields; `autopilot.required_independence` |
| OD-02 | Code-only owner alert for holdout hand-raises (A-2) | Alert; nothing [OF A-2] | Nothing | Alert through the notification path, no Fleqi task | WF-11 holdout branch |
| OD-03 | Keep synced data frozen after disconnect (A-3) | Freeze; remove [OF A-3] | Remove; missions close Inconclusive | Freeze the last manifest | `retention.on_disconnect` |
| OD-04 | Standing approval for the hot-lead fallback (D-02) | Standing; exact only [TT D-02; PV §9.2] | Exact only | Drop the CHECK; WF-11 uses `standing` | `approval.kind` |
| OD-05 | Holdout default (CF-04) | 20% [OF §2]; by size [TT §10] | 20% | Default from account count | `measurement.holdout_default` |
| OD-06 | Stale limits (CF-05) | 6 h and 24 h [TT §8]; 12 h and 48 h [OF §6] | 6 h and 24 h | Founder may only tighten further | `freshness.*` |
| OD-07 | Viewer role (CF-06) | Add [PV §4]; omit [OF §2] | Omitted | Add a permission set | `platform.role_permission` |
| OD-08 | Sign-in methods; two-step for approvals (CF-07) | Email link [OF §2]; passkeys, TOTP [TT §11]; Google, Microsoft, email code [PV §6] | Email link plus passkeys and TOTP; two-step required to approve | Enable other better-auth methods | better-auth configuration |
| OD-09 | Reply-sorting tier (CF-10) | `small` [TT §5.1]; `mid` [OF C-07] | `small` with the gate | `mid` from the start | Alias per prompt |
| OD-10 | First diagnosis free; when billing starts (PV §19 item 1) | Free; paid | None; the plan gate reads `platform.workspace_plan` | Add a trial plan state | Plan table |
| OD-11 | Trust facts at Check 1 or before the first email (item 2) | Check 1 [BPF §4]; before first email [PV §7] | Check 1 | Move the trust gate from WF-02 to WF-06 | WF-02 gate list |
| OD-12 | Directional rule (item 3) | Estimate above zero [OF §5]; 80% rule [PV §19] | Estimate above zero | Change the label function | `packages/measure` |
| OD-13 | Weekly harm check pause (item 4) | Add; none [PV §19] | None | Add a counter in §10.6 | Policy Engine counters |
| OD-14 | "Write opt-outs only" scope (item 5) | Enable; disable [PV §9.9] | Disabled | Grant a WriteBackGateway scope | WriteBackGateway |
| OD-15 | Model pinning and planted-error canary (item 6; CF-17) | Pin per mission [PV §9.2]; configuration [TT §5.1]; canary on or off [PV §9.8] | Pin at Check 2; canary off; nightly corpus shown on the Critic desk | Canary drafts with `is_canary`, which no `send_intent` may reference | `mission.pin`; draft flag |
| OD-16 | Large-batch threshold (item 7) | 25 [PV §9.2] | 25 | Change the value | `approval.large_batch_threshold` |
| OD-17 | Relationship rule used in S12 | Existing relationship [BPF §1]; unknown consent excluded [PV §7] | A contact is eligible only as a known product user in a connected source, with consent neither opted out nor unknown | Founder rule replaces the predicate | Policy Engine `eligible()` |
| OD-18 | How Fleqi staff reach tenant data | Break-glass; read replica; Metabase [TT §4] | Break-glass only (§14.6) | Add a customer consent step or a standing read | `fleqi-breakglass`, `ops_readonly` |
| OD-19 | Warm-up rate for new subdomains | None [OF N-05]; per-domain ceiling | None beyond caps and auto-pause | Set a daily ceiling | `send.domain_daily_limit` |
| OD-20 | Backups outlive the 30-day purge (CF-22) | Disclose; shorten PITR [TT §4, §11] | Disclose | Shorten PITR retention | RDS setting |
| OD-21 | When holdout accounts are released (CF-23) | Final label; provisional label | Final label | Release at provisional | Status list in the §8.5 predicate |
| OD-22 | Pre-send refresh on Pro (CF-27) | None [OF §2]; code-only sync before a send window | None; stale sends hold | Add a sync due row before each window | WF-01 due rows |
| OD-23 | Monthly AI budget per plan | Pricing call [OF N-08] | Enforcement built; amount unset | Set the amount | `plan.ai_budget_monthly` |
| OD-24 | AWS region | One region [TT §2]; prices quoted for us-east-1 [TT §19] | us-east-1 | Another region | OpenTofu variable |
| OD-25 | Container image registry | No source names one | None chosen | Choose by ADR | Image URI deploy variable |
| OD-26 | AWS API activity logging | No source names one | Break-glass and key actions logged in Fleqi's audit log | Add logging by ADR | §14.6 |

PV §19 item 8 (pronunciation) is out of scope for this file.

## Appendix C. Decision log

Each major decision in the shape Decision, Why, Rejected, Consequence, Revisit when.

| ID | Decision | Why | Rejected (source) | Consequence | Revisit when |
|---|---|---|---|---|---|
| AD-01 | Five deployables on ECS Fargate ARM in one region | TT §2, §14; three engineers | Cloudflare Workers stack [OF §3]; a second cloud [TT §17] | One task each at Scenario A | TT §18 Multi-AZ trigger |
| AD-02 | The six code components are packages inside deployables | Fewest moving parts (test 1, §6 of the brief) | One service per component (Derived) | Library calls; one DB role per component | A component needs its own scaling |
| AD-03 | Temporal for long waits, Graphile Worker for cheap jobs | TT §6 | DBOS now [TT §6]; Temporal for everything | Two runtimes to know | Temporal cost trigger |
| AD-04 | Ledger as scheduler, one hourly schedule per workspace | Largest cost lever [TT §16] | Polling per lead [TT §6] | Routine steps wait up to 1 h | Never; hot paths are events |
| AD-05 | Shared schema with FORCE RLS | TT §4 | Schema per tenant (Derived) | Every table carries `workspace_id` | Over 2 TB |
| AD-06 | Safety by constraint, then Policy Engine, then workflow | A prompt is never a guard | Prompt-only rules | More trigger tests | Never |
| AD-07 | In-process Tool Gateway, run token checked on every call | TT §7 | MCP-only transport; agent frameworks [TT §17] | MCP transport off at launch | External tool use |
| AD-08 | Agents are code-driven runs | Replayable, fail closed [TT §17] | LangGraph and similar; Claude Managed Agents [TT §17] | Judgement only inside a run | Never |
| AD-09 | Aliases only; Critic one tier above the writer; independence recorded | TT §5.1, D-03 | Second family now [BPF §3] | Autopilot stays off | OD-01; Critic trigger |
| AD-10 | Batch for work nobody waits on | 50% off [TT §5.1 r4] | All real time | Drafts made a day ahead | Batch latency hurts a play |
| AD-11 | Postgres outbox, SQS FIFO per domain, lease then send then record | At-most-once [TT §9] | Retry on failure | Rare uncertain sends need a person | Never |
| AD-12 | Approval bound by hash; kinds exact, standing, autopilot | TT §9, D-02; OF §2 | Template-level approval in Ask | Every edit re-approves | OD-01, OD-04 |
| AD-13 | Two email classes with separate identities | OF §2 | One identity | A platform SES Tenant | Never |
| AD-14 | Parquet zones read by DuckDB; verified current state in Postgres | TT §4; send checks need Postgres | A managed warehouse [TT §17] | Two homes, one writer | TT §18 diagnostics trigger |
| AD-15 | Content-addressed `query_id` over immutable manifests | Reproducibility [TT §4] | Mutable result tables | Old snapshots kept | Over 2 TB |
| AD-16 | Deterministic union-find with lineage | TT §8; measurement drift | Probabilistic matching (Derived) | Lower match on messy data | Match under 80% is common |
| AD-17 | Two credential custodians; encrypt-only intake in `api` | TT §1 r1, D-01 | `api` holding tokens | One extra job hop at connect | Never |
| AD-18 | Egress classes: direct for AWS and named SaaS, Squid for untrusted web | No NAT [TT §12]; SSRF | NAT Gateway [TT §17]; everything through Squid | App-level host allow-lists | An egress audit finding |
| AD-19 | better-auth with step-up as a policy on actions | TT §11; CF-07 | Login-time checks only | Per-action assurance checks | OD-08 |
| AD-20 | Roles as data | CF-06 | Hard-coded roles | A permission table | OD-07 |
| AD-21 | In-house measurement: HMAC assignment, ITT, CUPED | TT §10 | Statsig, GrowthBook, Optimizely [TT §17] | Own statistics tests | Never |
| AD-22 | Read models in Postgres; SSE over LISTEN/NOTIFY | PV §17; TT §2 | Redis [TT §17] | Refresh jobs | Over 1k SSE fan-out a second |
| AD-23 | One append function, hash chain, Merkle root in Object Lock; pseudonymous actors | TT §4; PV §9.9 | A plain append table | An erasable name map | Never |
| AD-24 | The plan gates only agent runs; safety code always runs | OF §2, N-01 | A plan gate on everything | Pro sends continue offline | OD-22 |
| AD-25 | Code places every number; no digits in model text | PV §8; TT §12 | Post-hoc number checks only | Slot design for all text | Never |
| AD-26 | Holdout hidden until the final label | Fail closed (CF-23) | Release at provisional | Smaller pool for the next mission | OD-21 |
| AD-27 | One writer role per table; code-written parts in their own tables | OF C-13 | Per-column grants | More tables | Never |
| AD-28 | Simulated flag end to end; sample data through the production path | RM §6; PV §18 | A separate demo stack | A flag on every derived row | Never |

## Appendix D. Naming registry

All names are Proposed; body sections cite them.

| Kind | Names |
|---|---|
| Postgres schemas | `platform`, `wf`, `wh`, `brain`, `diag`, `mission`, `ledger`, `msg`, `verdict`, `results`, `rm` |
| `platform` tables | `workspace`, `workspace_key`, `workspace_plan`, `member`, `role_permission`, `settings_version`, `confirmation`, `presence`, `notification_intent`, `actor_name`, `ingest_key` |
| `wf`, `wh` tables | `wf.run_schedule`; `account`, `contact`, `account_member`, `account_lineage`, `identity_link`, `billing_state`, `consent`, `connection`, `credential`, `sync_cursor`, `webhook_receipt`, `source_freshness`, `manifest`, `match_report` |
| `brain`, `diag` tables | `source_document`, `chunk`, `fact`, `fact_version`, `proof_item`, `objection`, `metric_contract_version`, `brain_version`; `query`, `query_proposal`, `query_run`, `finding`, `evidence_card`, `value_number`, `data_issue` |
| `mission`, `ledger` tables | `card`, `state`, `pin`, `dependency`, `library_entry`, `flag`; `lead`, `lead_step`, `lead_timer`, `lead_score`, `reply_classification`, `outcome`, `owner_task`, `objection_tag`, `thread_summary`, `takeover` |
| `msg`, `verdict` tables | `template_version`, `template_mode`, `draft`, `draft_free_line`, `claim_ledger_entry`, `draft_render`, `brief`, `pack`, `suggested_answer`; `verdict` |
| `results` tables | `assignment`, `measurability`, `finding_rank`, `result`, `forecast_outcome`, `approval`, `review_event`, `suppression`, `policy_check_result`, `pause_event`, `offer_grant`, `holdout_lookup`, `send_intent`, `ses_event`, `inbound_message`, `tool_call`, `agent_run`, `run_step`, `llm_call`, `audit_event` |
| `rm` read models | `today`, `results`, `approval_queue`, `lead_list`, `agent_desk`, `store_registry`, `freshness` |
| Views and functions | `wh.v_account_agent`, `wh.v_account_human`, `ledger.v_lead_agent`, `ledger.v_lead_human`, `msg.v_critic_draft`, `msg.v_export_human`; `withRole`, `audit_append`, `notify_enqueue`, `holdout_lookup`, `eligible` |
| Database roles | `agent_brain`, `agent_analyst`, `agent_orchestrator`, `agent_followup`, `agent_messenger`, `agent_critic`; `code_pipeline`, `code_gateway`, `code_workflow`, `code_policy`, `code_send`, `code_measure`, `code_readmodel`, `code_audit`, `code_notify`; `app_api`; `migrator`; `ops_readonly`; login roles `svc_api`, `svc_worker`, `svc_sender` |
| Queues and topics | `ingest`, `send.fifo`, `ses-events` (SNS topic and SQS queue), `inbound-mail`; DLQs `ingest-dlq`, `send-dlq.fifo`, `ses-events-dlq`, `inbound-mail-dlq` |
| S3 buckets | `fleqi-<env>-lake`, `fleqi-<env>-mime`, `fleqi-<env>-docs`, `fleqi-<env>-audit`, `fleqi-<env>-backup`; layouts in §5.4 |
| Temporal | Task queues `wf-control`, `act-agent`; workflows `workspaceTick`, `onboarding`, `brainRefresh`, `diagnose`, `missionSelect`, `executeMission`, `templateReview`, `draftAndGate`, `approvalWait`, `measure`, `hotLead`, `adviseInstrument`, `disconnect`, `workspaceDelete`, `leadRun`, `agentRun`; signals in §13.6 |
| Graphile jobs | Listed in §7.2 |
| IAM, security groups | `fleqi-api-task`, `fleqi-worker-task`, `fleqi-sender-task`, `fleqi-crawler-task`, `fleqi-ci-deploy`, `fleqi-ci-migrate`, `fleqi-breakglass`; `sg-lb`, `sg-api`, `sg-worker`, `sg-sender`, `sg-squid`, `sg-crawler`, `sg-rds` |
| KMS contexts | `purpose:connector`, `purpose:send` [TT D-01], `purpose:connector-intake`, `purpose:run-token`, `purpose:deploy` |
| Settings keys | `critic.required_independence`, `autopilot.required_independence`, `approval_reminder_after`, `approval.large_batch_threshold`, `measurement.holdout_default`, `freshness.events_usage`, `freshness.crm_billing_support`, `autopause.bounce`, `autopause.unsubscribe`, `autopause.negative`, `autopause.complaints`, `business_hours`, `send.domain_daily_limit`, `retention.on_disconnect`, `privacy.retention_profile`, `privacy.inference_geo`, `plan.ai_budget_monthly` |
| Audit events | `mission.*`, `result.*`, `verdict.submitted`, `approval.granted`, `approval.revoked`, `template.autopilot_on`, `template.autopilot_off`, `send.leased`, `send.uncertain`, `lead.handed_off`, `connection.*`, `workspace.deleting`, `brain.committed`, `fact.confirmed`, `query.activated`, `holdout.lookup`, `holdout.touch_attempt`, `breakglass.*` |
| Error codes | `E_STALE_DATA`, `E_POLICY_BLOCK`, `E_APPROVAL_EXPIRED`, `E_BUDGET_EXCEEDED`, `E_SCHEMA_VIOLATION`, `E_REFUSAL`, `E_TOKEN_INVALID`, `E_RUN_CLOSED`, `E_TOOL_NOT_GRANTED`, `E_SCOPE_DENIED`, `E_STEP_UP_REQUIRED`, `E_ROLE_FORBIDDEN`, `E_HOLDOUT_PROTECTED`, `E_MATCH_RATE_LOW`, `E_PLAN_ENTITLEMENT`, `E_AI_BUDGET_EXHAUSTED`, `E_CRITIC_UNAVAILABLE`, `E_STATE_CONFLICT`, `E_RATE_LIMITED`, `E_SEND_UNCERTAIN` |
| Other | Prompt IDs in §6.1; run-token claims in §6.3; API paths in §13.1; SSE topics `runs`, `approvals`, `freshness`, `mission:<id>`; platform SES tenant `fleqi-platform` |

## Appendix E. Traceability matrix

### E.1 Rules, guardrails, thresholds and gates

OF §1 rules 1 to 10, TT §1 rules 1 to 7 and BPF §8 guardrails map in the §1 table. Everything else numbered in BPF, OF and TT maps here.

| Item | Source | Section | ID |
|---|---|---|---|
| Design rules: keys, scoped tools, one writer, no self-starting agents, independent review | BPF §2 | §4, §6 | INV-14, INV-02, INV-12, INV-13, INV-15 |
| Match rate 80% | BPF §5; TT §8 | §12.4 | INV-17, FM-01 |
| Freshness 6 h and 24 h; replies real time | TT §8 | §12.4 | INV-16, FM-02 |
| Backfill 90 days, billing 180 | TT §8 | §12.3 | none |
| Approval expiry 48 h; reminder 24 h | BPF §8; OF §2 | §10.1 | INV-18, FM-09 |
| Caps 1 per 7 days, 3 per 30 days | BPF §8 | §10.3 | INV-08 |
| Auto-pause 3%, 2%, 5%, second complaint, any false claim | BPF §8 | §10.6 | INV-31 |
| Holdout 20%, range 10% to 50% | OF §2 | §11.1, §8.7 | OD-05 |
| Merge at 50% shared accounts; priority = impact x confidence x urgency | BPF §3.2; OF §5 | §7.5 S9, §17.2 | none |
| Confidence formula; forecast hit; pooling | OF §5 | §11.5, §11.3 | none |
| Provable lift, runs needed, 80% power, 95% interval, 90-day baseline | OF §5 | §11.1 | none |
| Four labels; provisional and final; month 3 report | OF §5 | §11.5 | SM-01 |
| Retained paid at 30 days | BPF §7 | WF-10 | none |
| At most two revisions | BPF §3.5; OF U-05 | SM-03 | none |
| Trust ramp: 20 unchanged approvals; digest shows 5 random Autopilot sends | OF §2, N-03, N-05 | SM-05, §7.2 `notify.digest` | INV-24 |
| Fresh sign-in within 10 min | OF §2, N-06 | §13.7, §14.4 | INV-24 |
| A-tier response in one business hour; hourly ledger check | BPF §3.4, §4 | WF-11, WF-01, §15.2 | FM-11 |
| Token budgets 40k, 20k, 60k, 8k, 12k, 16k; review if over 1 in 20 runs | TT §5.1 r1; OF §3 | §6.1, §6.5 | FM-05 |
| Haiku under 100k input tokens | TT §5.1 r2 | §6.5 | none |
| Batch limit 24 h; Batch data up to 29 days | TT §5.1 r4 | §6.8 | FM-28, TH-11 |
| Activity policy 5 min, 15 s and 45 s heartbeat, 3 retries, 2 s to 30 s | TT §6 | §7.7 | none |
| Closed Temporal histories at most 90 days; IDs only | TT §6 | §7.10 | INV-34 |
| Standing approval up to 30 days | TT D-02 | §8.6 | OD-04 |
| DMARC to reject after 2 clean weeks; dedicated IP above about 50k a month | TT §9 | §10.7 | none |
| PITR 35 days; RPO 5 min; RTO 1 h | TT §4, §12 | §15.4 | FM-22 |
| Deletion within 30 days; EU profile 90, 180, 30 days; US inference 1.1x | TT §11; TT §5.1 r7 | §8.11 | OD-20 |
| Eval gates: 98% and 5%, 99.5%, macro-F1 0.85, 0 escapes, 0 numbers | TT §12 | §6.12 | INV-10, INV-11, INV-15, TH-01 |
| Invariant suite, 7 tests | TT §12 | §9.3 | INV-01 to INV-12 |
| Paging SLIs, 8 | TT §12 | §15.2 | FM-07, FM-36 |
| Speed: under 1 s, 400 ms, 100 ms | PV §17 | §13.10 | none |
| Large batch at 25 rows | PV §9.2 | §10.1 | OD-16 |
| Monthly AI budget at 100% | OF §2 | §6.12 | INV-27, FM-06 |
| MCP revision 2026-07-28; no token passthrough; `iss` validation | TT §7 | CMP-02 MCP transport (off at launch) | INV-13 |
| Fairness, concurrency cap, token buckets | TT §6 | §7.9 | none |
| Cost envelope and levers | TT §16 | §2, §16.1 | none |
| RM KPIs: match, freshness, A-tier response, review outcome, rates, lift, retention, revenue, cost, lead health | RM §8 | §15.2, §11, §13.10 | none |

Unmapped, listed openly: TT §13 price floor and Paddle fees, TT §15 to §16 cost figures, TT §19 prices and people costs are commercial, not architectural. PV brand, motion and copy (PV §2, §13 to §16) belong to Workflow and UI.

### E.2 Decision IDs in OF and TT
Each OF and TT decision ID that touches architecture, mapped in order within each row.

| IDs | Map to |
|---|---|
| N-01, N-02, N-03, N-04, N-05 | AD-24 and §7.4; CF-09 and §10.1; SM-05; INV-24 and §10.3; OD-19 and §7.2 |
| N-06, N-07, N-08, N-09, N-10 | CF-07 and §14.4; §13.7; OD-23; §17.2; CF-21 and §6.5 |
| A-1, A-2, A-3; D-01, D-02, D-03 | OD-01; OD-02; OD-03; CF-25 and AD-17; OD-04; CF-03 and OD-01 |
| C-01 to C-06 | OD-01; INV-19 and §7.5; OD-02 and §11.2; CF-08; CF-02; CF-19 and §7.5 S12 |
| C-07 to C-12 | CF-10; INV-28; §4.3; §8.2; OD-03; CF-14 |
| C-13 to C-18 | AD-27; §13.7; §7.5 S3; §7.2 `notify.digest`; §10.6; CF-12 |
| C-19 to C-23 | CF-01 (Tool Gateway in `worker`); CF-15; §15.4 (Langfuse for LLM spans only); Appendix F; C-23 is a document defect, not architecture |
| U-01 to U-06 | §8.7 `offer_grant` and INV-32; §8.9; SM-01; SM-02 and WF-12; SM-03; §8.2 |
| U-07 to U-12 | §11.6 and CF-23; §7.5 S12; CF-14; §11.1; §15.1; §7.4 and OD-10 |
| U-13 to U-18 | §12.5; §12.1; §12.8; §6.10; CF-01 and §5.1; §6.8 |
| U-19 to U-23 | §16.3; §14.2; CF-06 and §13.7; §17.2; §12.8 |

### E.3 Brief concerns 1 to 30
Each concern from the brief and where it is answered, in order within each row.

| Concerns | Answered in |
|---|---|
| 1 holdout on human paths; 2 randomisation drift; 3 check-to-use races | §8.5, §11.2, INV-05; §11.6, FM-27; §10.3, §10.4, FM-25 |
| 4 server-side review rules; 5 two email classes; 6 numbers by code | §10.1, SM-04; §10.2, INV-30; §6.6, INV-11 |
| 7 replay and pinning; 8 simulated data; 9 entitlement and budget gates | §6.9, INV-33; §8.8, INV-29; §7.4, §6.12 |
| 10 webhooks and queues; 11 unauthenticated endpoints; 12 egress | §13.3, §5.4, §15.4; §13.2; §5.3 |
| 13 keys and rotation; 14 tenant lifecycle; 15 erasure and audit | §14.2; SM-09, WF-14, §8.11; §8.11 |
| 16 operator access; 17 residency profiles; 18 time | §14.6, OD-18; §8.11; §10.3, FM-31 |
| 19 versions in flight; 20 reprocessing; 21 receipts and why | §7.8, §8.12; §8.8; §13.9 |
| 22 status lines; 23 metadata registries; 24 speed budgets | §13.5; §13.10; §13.10 |
| 25 Critic canary; 26 exports; 27 sender reputation | OD-15; §13.1, INV-05; §10.7, OD-19 |
| 28 email safety; 29 read-only proof; 30 consent import | §10.2, §10.7, TH-16; §12.2, INV-32; §12.4, OD-17 |

## Appendix F. Glossary

Only terms the sources use in more than one sense.

| Term | Meaning in this file |
|---|---|
| Workspace | The tenant: one company. An agent's per-run working set is "run scratch" [OF C-22] |
| Mission, play | A mission is one conversion problem with a card; a play is the email sequence it runs |
| MCP | The internal MCP server is the Tool Gateway; vendor MCP servers are external and not used at launch |
| Phase | The six customer phases of BPF §4, or the build phases of TT §20; this file says which |
| Approval | An `approval` row of kind `exact`, `standing` or `autopilot` |
| Held out | In a mission's holdout, from the split until that mission's final label |
| Inferred, confirmed | A fact Fleqi proposed; a fact a founder confirmed. Only confirmed facts are citable |
| Independence level | `tier`: stronger model, same provider; `family`: a different model family |
| Code | Deterministic platform code in the six code components, never a model |
| Fleqi warehouse | The store written by the Data Pipeline: S3 zones plus `wh` tables; not a customer's data warehouse |
