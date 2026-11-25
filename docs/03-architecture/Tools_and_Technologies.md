# Fleqi — Tools and Technologies Standard

| Item | Detail |
|---|---|
| **Status** | PROPOSED — v1.1 lean revision, waiting for sign-off. Historical note (25 Nov 2026): v1.1 supersedes v1.0; the formerly referenced `Tools_and_Technologies_v1.0_backup.md` is not present in this pack and is not evidence of a recoverable revision (DL-072). |
| **Version** | 1.1 |
| **Date** | 20 November 2026 |
| **Owner** | CTO |
| **Scope** | All 12 product modules, 6 agents, 4 code services, 6 development phases |
| **Review** | Every quarter, and also whenever a trigger in [§18](#18-change-triggers) happens |
| **Change control** | No tool may be replaced without a written ADR (decision record) that covers cost, reliability and a migration path |

> **About prices:** Prices in §16 and §19 were checked on vendor pages on 20 Nov 2026. Numbers marked *estimate* are planning numbers.
> **About model names:** Model names are current. The exact API model ID strings are set once at bootstrap. They are never hard-coded in application code.
> **About v1.1:** This revision moves to one model provider (Anthropic), removes tools that did the same job twice, and resizes Scenario A for 10 design partners. Every change and its reason is listed in [§22](#22-what-changed-in-v11). Scenario A goes from $1,005 to about $646 per month.

---

## Contents

1. [Core rules that never change](#1-core-rules-that-never-change)
2. [The stack on one page](#2-the-stack-on-one-page)
3. [Application layer](#3-application-layer)
4. [Data layer](#4-data-layer)
5. [AI layer](#5-ai-layer)
6. [Agent runtime, queues and scheduling](#6-agent-runtime-queues-and-scheduling)
7. [Tool Gateway and MCP](#7-tool-gateway-and-mcp)
8. [Connectors](#8-connectors)
9. [Email and deliverability](#9-email-and-deliverability)
10. [Measurement and experiments](#10-measurement-and-experiments)
11. [Security, identity and compliance](#11-security-identity-and-compliance)
12. [Delivery, quality and monitoring](#12-delivery-quality-and-monitoring)
13. [Business and internal tools](#13-business-and-internal-tools)
14. [System layout](#14-system-layout)
15. [Cost per customer](#15-cost-per-customer)
16. [Monthly budgets](#16-monthly-budgets)
17. [Tools we do not use](#17-tools-we-do-not-use)
18. [Change triggers](#18-change-triggers)
19. [Verified price register](#19-verified-price-register)
20. [Build order and sign-off](#20-build-order-and-sign-off)
21. [Short glossary](#21-short-glossary)
22. [What changed in v1.1](#22-what-changed-in-v11)

---

## 1. Core rules that never change

Every tool in this document was chosen so that these rules are enforced by the system itself, not only written down.

| # | Rule | How it is enforced |
|---|---|---|
| 1 | Code holds the credentials. Agents never touch a customer tool. | Two custodians (Data Pipeline and Send Service). Each has its own KMS and IAM setup. |
| 2 | Each store has one writer. Every write is versioned and audited. | Postgres grants per agent role. Append-only audit log with a hash chain. |
| 3 | Agents cannot see the holdout. | Agent roles can only read views that filter out holdout accounts. |
| 4 | The Critic is independent of the Messenger. | The reviewer is never the model that wrote the draft, and is always a stronger one (see D-03). Separate prompt. Separate database read scope (no reasoning, no earlier drafts). |
| 5 | No agent starts by itself. | Only Temporal Schedules and events start work. Agents never start control flow. |
| 6 | Every number traces back to a query ID. | `NOT NULL` foreign keys and a content-addressed `query_id`. |
| 7 | Fail closed. When unsure, stop. | Non-retryable error classes. A live re-check inside the send transaction. |

### Three approved exceptions

These are written down on purpose. They are not silent.

| ID | Exception | Detail |
|---|---|---|
| **D-01** | Sending-provider keys are held by the **Send Service**, not the Data Pipeline. | The connector spec says "provider key held by the Send Service". It uses a separate KMS context: `purpose:send`. |
| **D-02** | The hot-lead fallback uses a **standing approval**. | This meets the one-hour SLA without breaking content binding. A standing approval is: template hash + slot-schema hash + recipient class. It lasts up to 30 days, can be revoked, and the Critic checks every render. It is recorded as `approval_kind='standing'` with the user who agreed. |
| **D-03** | The Critic uses a **different model from the same provider**, not a different model family. | The spec asks for a different model family. We use one provider (Anthropic) to cut cost, keys and subprocessors. What keeps the review independent: (1) the reviewer is always a different and stronger model than the writer (Sonnet 5.5 reviews Haiku drafts, Opus 5.5 reviews Sonnet drafts and all templates); (2) the Critic never sees the Messenger's reasoning or earlier drafts; (3) code checks run first and carry the hard truth and compliance rules; (4) a person approves every send; (5) the seeded-violation corpus must include violations written by the Messenger's own models, and the 98% gate still blocks a deploy. If the gate fails, see [§18](#18-change-triggers). Settled by HD-06/DL-010; the open sign-off flag is closed under DL-076. |

---

## 2. The stack on one page

| Layer | Standard |
|---|---|
| Language / runtime | TypeScript 5.x end to end · Node 22 LTS · SQL |
| Monorepo | pnpm workspaces + Turborepo |
| API | Hono (Node adapter) + `@hono/zod-openapi` + `hc` typed client |
| Web app | Vite + React 19 + TanStack Router/Query + Tailwind + shadcn/ui (SPA) |
| Marketing site | Astro on Cloudflare Pages |
| Durable execution | **Temporal Cloud**, TypeScript SDK, pay-as-you-go (no base fee) |
| Background jobs | **Graphile Worker** (runs on Postgres) |
| Queues | SQS standard (ingest and webhooks) · SQS FIFO (send, group = domain) · SNS (SES events) |
| Scheduling | Temporal Schedules (one per workspace) + Graphile crontab (global) |
| System of record | **Amazon RDS PostgreSQL 17**, Graviton, row-level security. Single-AZ for design partners, Multi-AZ from the trigger in §18 |
| Analytics engine | **DuckDB inside workers + Parquet files on S3** |
| Vector + text search | pgvector HNSW on `halfvec(1024)` + built-in full-text search, merged with RRF |
| ORM / migrations | Drizzle ORM + drizzle-kit (reviewed SQL) |
| Pooling / realtime | PgBouncer sidecar · SSE + Postgres `LISTEN/NOTIFY` |
| Production models | **Anthropic: Claude Opus 5.5 / Sonnet 5.5 / Haiku 5.5** |
| Independent Critic | **Claude Sonnet 5.5** (reviews Haiku drafts) · **Claude Opus 5.5** (reviews Sonnet drafts, templates and escalations). No second provider (D-03) |
| Embeddings | Amazon Titan Text Embeddings V2 on Bedrock, 1024 dimensions. Uses our existing AWS account and IAM role, so there is no new vendor and no API key |
| Model access | Official Anthropic TypeScript SDK (`@anthropic-ai/aws-sdk`) behind our own `LLMPort` + alias registry |
| Billing route | Claude Platform on AWS (CCU metering, IAM auth, no long-lived key). One route only. The direct Anthropic API is a written break-glass step, not a standing second key |
| Tool boundary | Our own **Tool Gateway**, two transports (in-process + MCP `2026-07-28`) |
| Connectors | Our own TypeScript connectors + **Arctic** OAuth + KMS envelope encryption |
| Email sending | **Amazon SES, à-la-carte, one SES Tenant per workspace** |
| Email inbound | SES receipt rules → S3 → SQS → `mailparser` |
| Email rendering | Typed template → plain text + minimal HTML (React Email) |
| User identity | **better-auth** (self-hosted: organisations, RBAC, passkeys, TOTP) |
| Enterprise SSO | WorkOS (turned on per deal) |
| Secrets | AWS KMS (1 CMK + 1 DEK per workspace) · SOPS/age · Secrets Manager (RDS only) |
| Hosting | AWS, single region, **ECS Fargate ARM (Graviton)** |
| Egress control | Self-hosted Squid forward proxy with a domain allowlist |
| IaC / CI | OpenTofu (S3 backend, native locking) · GitHub Actions + OIDC on GitHub's own arm64 runners |
| Quality gates | Biome · Vitest · Testcontainers · Playwright · fast-check · Promptfoo |
| Observability | Sentry · Langfuse Core · OpenTelemetry → Grafana Cloud free tier (dashboards, alerts, on-call, uptime checks) |
| Internal BI | Metabase OSS, started when the read replica exists (Scenario B). Before that, run it locally on demand |
| Our own billing | Paddle (merchant of record) · metering in our Postgres |
| Staging / preview DB | Neon (one branch per PR) |
| Our product analytics | PostHog Cloud free tier |

---

## 3. Application layer

| Component | Standard | Rules |
|---|---|---|
| Deployables | `web`, `api`, `worker`, `sender` (+ `crawler` when needed) | `sender` can be deployed on its own and stopped on its own. |
| API contract | Zod schemas → OpenAPI 3.1 → `hc` client | One schema source for the public API, MCP and the web app. |
| Validation | Zod at every boundary; branded IDs | Parse, never cast. |
| Frontend state | TanStack Query; TanStack Table for ledgers | No SSR. The app is behind login. |
| Styling | Tailwind + shadcn/ui | Design tokens live in `packages/ui`. |
| Email templates | React Email → text + minimal HTML | **No open pixel. No click-tracking link rewriting.** |
| Dates / time zones | Luxon, one IANA time zone per contact | Business hours are 09:00–17:00 local time and safe across DST. |
| IDs | UUIDv7, created by the app | Sorted by time. Use PG18 `uuidv7()` when RDS offers it. |

### Package layout

```
apps/{web,api,worker,sender,crawler}
packages/{domain,db,tool-gateway,llm,prompts,policy,measure,connectors-*,ui}
diagnostics/C01..C14/{postgres,snowflake,bigquery,clickhouse}.sql + manifest.json
infra/   (OpenTofu)
evals/   (Promptfoo)
docs/adr/
```

---

## 4. Data layer

| Component | Standard | Configuration |
|---|---|---|
| Main database | RDS PostgreSQL 17, Graviton. **Single-AZ `db.t4g.medium` for design partners**, Multi-AZ from the §18 trigger | PITR for 35 days (5-minute log backups, so RPO ≤ 5 minutes still holds). Backups copied to the second region. Nightly logical dump to S3. Monthly restore game day. Going Multi-AZ is one online setting change, not a migration. |
| Tenancy | Shared schema + **RLS on every tenant table** | `FORCE ROW LEVEL SECURITY`. Non-superuser app role. `SET LOCAL app.workspace_id` in every transaction. |
| Agent isolation | One Postgres role per agent, with grants only on scoped views | Holdout is filtered inside the view. Messenger cannot read revisions. Critic cannot read Messenger traces. |
| Analytics store | Parquet on S3, laid out as `ws=<id>/dt=<date>/`, plus a daily manifest | Manifest = object ETags + row counts + hashes. |
| Query engine | DuckDB in the worker process (`httpfs`) | Short-lived STS credentials per run, limited to the workspace prefix. |
| Reproducibility | `query_id = sha256(sql ‖ params ‖ manifest_hash ‖ metric_contract_version)` | Inputs never change, so a replay gives the same number. |
| Vector search | pgvector HNSW, `halfvec(1024)` | Hybrid with `tsvector`, merged with RRF. |
| Migrations | drizzle-kit, expand/contract, manual approval job | Never break a long-running workflow that is still in progress. |
| Pooling | PgBouncer sidecar, transaction mode | `LISTEN` gets its own direct connection. |
| Cache / locks | Postgres + in-process LRU | **No Redis.** |
| Audit | Monthly partitions + `prev_hash` chain. Nightly Merkle root → S3 Object Lock (compliance mode) | Append-only. Only code can write. |
| Internal BI | Metabase OSS on the read replica, from Scenario B | The customer dashboard is custom React. Before the replica exists, Metabase runs locally on demand with a read-only role. |

### Diagnostics catalog (fixed at 14)

| Code | Diagnostic |
|---|---|
| C01 | Signup → activation |
| C02 | Time to activation |
| C03 | Aha-behaviour correlation |
| C04 | Trial-expiry cliff |
| C05 | Free-tier ceiling hits |
| C06 | Pre-churn usage decay |
| C07 | Conversion by cohort |
| C08 | Seat / expansion signals |
| C09 | Credit exhaustion → upgrade lag |
| C10 | Dunning leakage |
| C11 | Dormancy / reactivation |
| C12 | Activation → paid lag by tier |
| C13 | Retained-paid at 30 days and month 3 |
| C14 | Segment value concentration |

### Query lifecycle

`proposed` → `reviewed` → `active`

- Only `active` queries can create a `query_id`.
- Review = human approval + `EXPLAIN` check + row and time limits + parameter schema.

---

## 5. AI layer

### 5.1 Model registry

Aliases are the only way code refers to a model.

| Alias | Model | Used by | Price per 1M tokens (input / output) |
|---|---|---|---|
| `strong` | **Claude Opus 5.5** | Orchestrator | $4 / $20 |
| `mid` | **Claude Sonnet 5.5** | Brain builders, Analyst explanations, Messenger A/B, briefs, packs | $2 / $10 |
| `small` | **Claude Haiku 5.5** | Reply classification, tagging, Messenger B/C free line | $0.10 / $0.50 (prompt ≤100k) |
| `critic` | **Claude Sonnet 5.5** | Critic and Ethics Gateway, for drafts written by `small` | $2 / $10 (cached read $0.10) |
| `critic-strong` | **Claude Opus 5.5** | Critic for drafts written by `mid`, all templates, trust, pricing and credit claims, tier-A drafts | $4 / $20 (cached read $0.20) |
| `embed` | Amazon Titan Text Embeddings V2 (Bedrock) | Brain, objection map | about $0.02 *(estimate, check before build)* |

There is one model provider. Batch prices are half of the prices above. The registry enforces one rule in code: **a `critic*` alias may never resolve to the model that wrote the draft, or to a weaker one.**

#### Mandatory rules

1. **Tokenizer correction.**
   - Claude 4.7 and later produce about 30% more tokens for the same text.
   - Every budget is set per model. It is checked before each call with `count_tokens` against the target model ID.
   - Limits: Brain 40k · Analyst 20k · Orchestrator 60k · lead 8k · draft 12k · review 16k. (In plain-text terms these are about 77% of the numbers shown.)
   - Over the limit ⇒ **fail closed**.
2. **Haiku prompt limit.**
   - Keep every Haiku request under 100k input tokens.
   - Cache reads count toward this limit. Going over costs 5× more.
3. **Prompt caching is required** for stable prefixes: the policy rulebook, the brand guide and per-segment fact packs. A cache hit costs 0.05× on Opus 5.5 and Sonnet 5.5.
4. **Batch API is required for every call that nobody is waiting on.**
   - This covers nightly work (Brain refresh, diagnostic explanations, template generation, tagging, the Orchestrator's daily planning run) **and the scheduled draft-and-review path**: the ledger already knows each step's due time, so drafts and their first Critic review are prepared the day before and are waiting in the approvals inbox.
   - Real-time calls are kept for hot leads, reply classification, briefs, and second or third review rounds.
   - Batch gives 50% off every token and stacks with caching. Most batches finish within 1 hour. The limit is 24 hours.
   - A batch request is a single call with no tool loop. Code fetches the inputs first and passes them in.
   - Use the 1-hour cache duration inside batches. Order every prompt from most shared to least shared: global rulebook → workspace brand guide and policy → segment fact pack → the single item.
   - Batch data is stored by Anthropic for up to 29 days and is not eligible for zero data retention. Delete each batch as soon as its results are stored on our side, and say this in the DPA.
5. **Structured output** uses `output_config.format` (JSON schema) or a `strict: true` tool with `tool_choice: auto`. **Forced `tool_choice` returns a 400 error on Opus 5.5 and Sonnet 5.5**, so v1.0's "forced tool-use schemas" cannot be built. One repair attempt, then the error is non-retryable.
6. **Citations** are used on document blocks when the Brain extracts facts from source pages. A request uses either Citations or `output_config.format`, never both (the API rejects the combination). The Messenger's claim ledger is structured output whose fact IDs and query IDs are limited to the ones passed in. Every claim-ledger entry must resolve to a fact ID or a query ID, and code checks the foreign key.
7. **Data residency.** `inference_geo:"us"` costs 1.1× on all token types. Include this in the price of US-only enterprise deals.
8. **Two-stage Critic.** Code checks run first (see §5.2). Then the model runs: `critic` for drafts written by `small`, `critic-strong` for drafts written by `mid`, for every template, for trust facts, pricing or credit claims, and for tier-A accounts.
9. **Effort is pinned per alias.** Thinking is always on for Opus 5.5 and on by default for Sonnet 5.5 and Haiku 5.5, and thinking tokens are billed as output. Every alias sets `output_config.effort` explicitly. Start at `low` for `small` and for the free line, `medium` for the Critic, builders and explanations, and `high` for the Orchestrator. Then keep the lowest level that passes the eval gates in §12. Never change effort per request, because that breaks the cache.
10. **Skip unchanged work.** Every scheduled LLM job first hashes its inputs (sources, prompt version, model alias). If the hash matches the last successful run, the job is skipped and the earlier output stands. This applies to the Brain builders (crawl nightly, rebuild only sections whose sources changed), diagnostic explanations (only when the result set changed), the Orchestrator (only when findings or mission state changed, plus the weekly review), and the free line (reused across steps only while its evidence card is unchanged).
11. **Refusals are handled.** Check `stop_reason` before reading content. A `refusal` is treated like a failed step: fail closed, log, alert.
12. **Usage is logged per call.** Store `response.usage` (including cache reads and thinking tokens) per workspace and agent in Postgres. This feeds the cost-per-workspace alert and replaces any need for a second cost tool.

### 5.2 Critic checks — code first, then the model

| Check | Done by code (cost ≈ $0) | Done by the model |
|---|---|---|
| Truth | Claim → fact foreign key. Number → `query_id` foreign key. Proof → permission is valid. | Does the sentence say what the fact says? |
| AI claims | Banned-capability word list. Any data-use phrase must match a confirmed trust fact. | Finds paraphrases. |
| Ethics | Deadline and balance compared with billing. Scarcity and guilt word list. Pressure is blocked for tier C/D. | Tone and implied meaning. |
| Relevance | First line contains an evidence-card token. | Is it the account's own evidence? |
| Compliance | Sender identity, postal address, RFC 8058 one-click unsubscribe. | — |

**Verdicts:** `Pass`, `Revise` or `Block`. Each verdict names the rule that caused it. Maximum two revisions. The log is append-only.

### 5.3 Failover plan

| What fails | What happens |
|---|---|
| Anthropic | All drafting and reviewing waits in the queue (Batch allows 24 hours). **No new approvals. Fail closed.** Sends that are already approved and not expired still go out. With one provider there is one failure to plan for, not three. |
| Claude Platform on AWS route only | Break-glass: an operator creates a direct Anthropic API key, the registry switches route, and an audit entry is written. The key is deleted afterwards. |
| Bedrock embeddings | New text is not embedded. Search falls back to full-text only. Nothing is sent on a guess. |
| SES | Messages wait in the queue with a TTL. An alert is raised. No sends. |
| Temporal | Workers stop. The ledger stays intact. No sends. |

---

## 6. Agent runtime, queues and scheduling

| Concern | Standard |
|---|---|
| Long-lived state machines | Temporal Cloud workflows: mission lifecycle, approval waits, play windows, 30-day and month-3 retention. |
| Cheap, high-volume jobs | Graphile Worker: sync pages, embed chunks, parse MIME, classify replies, fill slots, DuckDB diagnostics. |
| **Scheduling rule** | **The Postgres ledger is the scheduler.** One hourly Temporal Schedule per workspace picks the due rows (`FOR UPDATE SKIP LOCKED`) and fans out only when there is work. Polling per lead is not allowed. |
| Approval wait | `awaitApproval` signal + a 48-hour timeout branch. Expiry is checked again at send time. |
| Brain commit | Five builder activities → barrier → **one committer in one transaction**. If any part fails, nothing is committed. |
| Activity policy | `startToClose` 5 min · heartbeat every 15s, timeout 45s · max 3 retries · exponential backoff 2s → 30s. |
| Non-retryable errors | `SchemaViolation` (after one repair), `PolicyBlock`, `BudgetExceeded`, `ApprovalExpired`, `StaleData`. |
| Determinism | No `Date.now`, `Math.random` or I/O in workflow code. SQL and LLM calls live in activities. |
| Safe deploys | Temporal Worker Deployment Versioning (Build ID) + the patching API. |
| Send ordering | SQS FIFO with `MessageGroupId = sending_domain`. |
| Fairness | Deficit round-robin across workspaces. A concurrency cap per workspace. A token bucket per provider. |
| Background guarantee | All work runs on always-on Fargate workers. The browser only writes intent. |

### Temporal plan

- Start on **pay-as-you-go** (no base fee; $50 per million actions; support costs 10% of usage).
- **Claim the credits before anything else:** $150 for a new account (90 days), and apply to the Temporal Startup Program ($6,000 in credits for companies with less than $30M in funding). At about $55 per month this covers Temporal for the whole design-partner stage.
- Move to **Business** when **MRR ≥ $20k**.
- Closed histories are kept for 90 days at most. Temporal is **not** the audit archive.
- **Workflow and activity payloads carry IDs only, never personal data.** Temporal Cloud then holds no customer data and does not need to be a subprocessor.

### Why Temporal and Graphile Worker both stay

They look like two tools for one job, but they are not. Temporal holds the few long waits that must survive deploys and crashes (48-hour approvals, play windows, 30-day and month-3 timers) and gives us time-skipping tests. Graphile Worker runs the many cheap jobs for $0 on Postgres, which would cost money as Temporal actions. The replacement we checked (DBOS) needs a paid management service for production, so it would not be cheaper at this size.

---

## 7. Tool Gateway and MCP

- One typed handler registry with **two transports**: in-process (default) and MCP Streamable HTTP (for external or future use).
- Each run gets an **EdDSA JWT**. `sub` = `run_id`, `aud` = `tool-gateway`. Claims: `{workspace_id, agent, tool_allowlist, write_scopes, exp ≤ run_timeout, jti}`. The token is checked on every call, including in-process calls. Every call is audited.
- MCP revision **`2026-07-28`**:
  - OAuth 2.1 resource server
  - RFC 8707 resource indicators
  - PKCE
  - **`iss` validation**
  - CIMD by default, with DCR as fallback
  - **No token passthrough**
  - Session IDs are never used as authentication
- The Gateway runs `SET LOCAL app.workspace_id` and `SET LOCAL ROLE agent_<name>` inside the run transaction.

### Defences against prompt injection

- Recipients, tools and timing are never taken from model output.
- Dual-LLM pattern: the privileged planner never sees raw untrusted text.
- External content is wrapped in tagged envelopes.
- Egress allowlist on links that are sent out.
- The Critic's read scope excludes Messenger reasoning and earlier drafts.

### Vendor MCP servers

- **Not at launch.**
- Later, only if all of these hold: official servers only, on an allowlist, exact version pinned and vendored, never `npx -y` at runtime, accessed through a proxy, and results treated as data.

---

## 8. Connectors

**Standard: our own TypeScript connectors. No iPaaS or ELT tools.**

```ts
interface Connector {
  authenticate(ctx): Promise<Credential>;
  backfill(ctx, cursor?): AsyncIterable<RawRecord>;     // 90 days; billing 180 days
  incremental(ctx, cursor): AsyncIterable<RawRecord>;
  handleWebhook(ctx, payload): RawRecord[];
  normalize(raw): CanonicalRecord[];
  health(ctx): { freshness, matchRate, rateLimitHeadroom };
}
```

| Rule | Standard |
|---|---|
| Launch set | HubSpot · Stripe · PostHog · Mixpanel · website/docs crawl · **event ingest API** (`POST /v1/events`) |
| Segment rule | API and usage-pricing workspaces **must** connect a metering source before they leave Phase 1. Options: Stripe meters, Orb, Metronome, Lago or OpenMeter. |
| Second wave | Salesforce, Pipedrive, Attio, Amplitude, Intercom, Slack, calendar, warehouse |
| One source per category | Enforced by a unique partial index. A connected warehouse **replaces** that category's connector. |
| OAuth | Arctic + KMS envelope encryption. A refresh worker with jitter and a lock per provider. |
| Webhook first | Poll only to reconcile. Cursors are checkpointed. |
| Rate limits | Token buckets per provider. `Retry-After` is honoured. `opossum` circuit breakers. Daily quota tracking. |
| Identity resolution | Deterministic union-find with provenance. `tldts` for the public suffix list. No plus-stripping on B2B domains. Free-mail domains are excluded from domain matching. |
| Match gate | **Below 80% blocks Phase 3.** |
| Freshness gates | Events and usage ≤ 6 hours · CRM, billing and support ≤ 24 hours · replies in real time. Checked **per evidence source** inside the send transaction. |
| Disconnect | Revoke the credential, cancel running syncs, pause dependent missions through `mission_dependency`, and notify the founder. |
| Write-back | A separate `WriteBackGateway` with its own OAuth scope, its own audit stream and idempotency keys. It **refuses any write to holdout accounts**. CSV export is the default. |
| Crawl | `fetch` + `sitemap.xml` + `/llms.txt` + Readability + turndown. Crawlee/Playwright only for JS-heavy sites. Firecrawl is a paid last resort. |
| Documents | Founder upload → `unpdf`. OCR only when needed. |
| Optional categories | AI observability: **metadata and counts only**. Call recordings: **founder-approved calls only**. Enrichment: company level, by domain. |

---

## 9. Email and deliverability

| Item | Standard |
|---|---|
| Provider | **Amazon SES v2, à-la-carte.** Turn off the default "Essentials" plan right away ($0.10 vs $0.16 per 1,000 emails). |
| Tenant isolation | **One SES Tenant per workspace** ($0.005 per tenant per month + $0.005 per 1,000 emails). It keeps identity, configuration and reputation separate. |
| Domain | One subdomain per workspace. Easy DKIM (3 CNAMEs). Custom MAIL FROM. DMARC `p=quarantine`, then `reject` after 2 clean weeks. |
| IP strategy | **Shared pools at launch.** Dedicated IPs only above about 50k emails per month for that domain. |
| List hygiene | Auto Validation ($0.01 per 1,000) + API validation at enrolment ($0.01 per address). |
| Inbound | Classic SES receipt rules → S3 → SQS → `mailparser` → `email-reply-parser`. **Not Mail Manager** ($50 per month per open ingress endpoint). |
| Reply addressing | Plus-addressed HMAC token, with `References` / `In-Reply-To` as fallback. Duplicates removed by Message-ID. |
| Idempotency | `send_intent` is unique on (workspace, lead, mission, step). Flow: lease → send → record. The `Message-ID` is deterministic: `hmac(...)@sub.domain`. The MIME is archived to S3. After a crash, we reconcile by Message-ID. If it cannot be reconciled ⇒ mark `uncertain`, suppress it and page on-call. **At-most-once. Never retry blindly.** |
| Approval binding | `sha256(mime ‖ recipients ‖ offer_terms)`. Expires after 48 hours. Standing approvals follow D-02. |
| Caps | 1 email per 7 days and 3 per 30 days, per contact. |
| Events | SES → SNS → SQS → suppression list + auto-pause counters. |
| Seed testing | GlockApps, pay per test, plus our own Gmail / Outlook / Yahoo seed inboxes. **Not** VDM Global ($1,250 per month). |
| DMARC monitoring | Postmark DMARC Digests (free). Our own `rua` parsing later. |
| DNS onboarding | Copy-paste with live verification. Cloudflare API auto-config. Entri as a later upgrade. |

### Live re-check inside the send transaction

An email is sent only if **all** of these are true:

- the approval is valid
- the hash matches
- the contact is not suppressed
- the caps are OK
- `holdout = false`
- there is no newer reply
- the account has not already paid
- the owner has not taken over
- the evidence is fresh
- it is inside business hours

### Auto-pause triggers

Sending pauses automatically on any of these:

- bounces above 3%
- unsubscribes above 2%
- negative replies above 5%
- a second complaint
- any false claim

---

## 10. Measurement and experiments

**Standard: our own code. No experimentation vendor.**

| Item | Standard |
|---|---|
| Assignment | Seeded `HMAC(mission_id, account_id)`. Clustered by account. Stratified by segment × tier. Done **before any draft exists**. |
| Holdout default | **30% below 5k accounts, 20% above 10k.** Allowed range: 10–50%. |
| Power gate | The mission-card validator refuses underpowered missions and shows the MDE that can be reached. |
| Main analysis | Two-proportion z-test, fixed horizon, **intention-to-treat**. |
| Variance reduction | CUPED on pre-period usage and paid propensity. |
| Monitoring only | Confidence sequences. Clearly not used for decisions. |
| Pooling | Stratified fixed-effect combination. Combined interval = √(Σ variances). |
| Labels | **Attributed** (interval > 0, no guardrail broken, retained-paid no worse) · **Directional** · **Inconclusive** · **Negative**. |
| Two counts | Never added together: incremental lift vs paid-after-touch (context only). |
| Revenue | Called **added** only when the label is Attributed. Otherwise it is **influenced**. |
| Cost per extra paid | Credits granted + metered extra usage cost, taken from `offer_grant`. |
| Mission types | **Advise** and **Instrument** missions never report incremental lift. Use before/after with a non-causal label, or stepped-wedge. |
| Metric contract | Version is frozen when the mission is confirmed and is embedded in every `query_id`. |

### Formulas

```
extra paid      = (p_t − p_h) × N_t
SE              = √( p_t(1−p_t)/N_t + p_h(1−p_h)/N_h )
95% interval    = (p_t − p_h ± 1.96 · SE) × N_t
```

### Power reference

Total accounts needed. Baseline paid rate 18%, α = 0.05 (two-sided), 80% power.

| MDE | 80/20 | 70/30 | 60/40 | 70/30 + CUPED (ρ = 0.5) |
|---|---|---|---|---|
| 2 pp | 18,862 | 14,371 | 12,575 | 10,778 |
| 3 pp | 8,544 | 6,510 | 5,696 | 4,882 |
| 5 pp | 3,186 | 2,427 | 2,124 | 1,820 |
| 10 pp | 857 | 653 | 571 | 489 |

---

## 11. Security, identity and compliance

| Concern | Standard |
|---|---|
| User login | better-auth, self-hosted in our Postgres. Organisations, RBAC (Owner / Admin / Member), passkeys + TOTP, session rotation, rate limits. |
| Enterprise SSO | WorkOS SAML/SCIM, turned on per deal. The cost is carried in Enterprise pricing. |
| Customer credentials | KMS envelope encryption: **one CMK**, one DEK per workspace, `EncryptionContext = {workspace_id, purpose}`. |
| Deploy secrets | SOPS/age in git. Secrets Manager only for rotating RDS credentials. |
| Deletion | Crypto-shred the workspace DEK + purge the S3 prefix within 30 days + issue a deletion certificate. Covers vectors, Parquet, MIME and traces. |
| Supply chain | Exact version pins, lockfile integrity, Socket.dev, Renovate, `gitleaks`, Trivy, Semgrep OSS, Syft SBOM, StepSecurity Harden-Runner. |
| Cloud access | GitHub OIDC → short-lived AWS roles. **Zero long-lived keys.** |
| Egress | Squid forward proxy with a domain allowlist for crawl and MCP traffic. |
| Log hygiene | pino redaction. Sentry `beforeSend` scrubbing. Emails are hashed in traces. |
| Retention | As in the spec: versions, ledger changes and verdicts are kept for the life of the workspace. Audit log is append-only. Warehouse data is kept while connected. **A minimisation profile is available for EU customers** (raw MIME 90 days, transcripts 180 days, traces 30 days) and is disclosed in the DPA. |
| Compliance path | Controls now. **Comp AI or Sprinto at about month 12.** SOC 2 Type I, then Type II. |
| Legal | GDPR DPA + subprocessor list (Anthropic, AWS, Paddle, Sentry, Langfuse, Grafana Labs; Neon only if staging ever holds real data) + DSAR export and delete. CAN-SPAM and ePrivacy "existing relationship" basis. CASL windows. EU AI Act transparency. **Counsel sign-off is required.** |
| Pentest | **Mandatory before GA.** |

---

## 12. Delivery, quality and monitoring

| Concern | Standard |
|---|---|
| IaC | OpenTofu with an S3 backend and native locking. **No NAT Gateway** (public subnets + tight security groups + S3 gateway endpoint). |
| CI/CD | GitHub Actions + OIDC. ARM images are built on GitHub's own arm64 runners (included in plan minutes since January 2026), with the buildx cache. Migrations wait behind a manual approval job. |
| Lint / format | Biome |
| Unit / integration tests | Vitest + Testcontainers (real Postgres with RLS) |
| Workflow tests | **Temporal time-skipping test environment** (the 48-hour expiry and 90-day timers run in milliseconds) |
| End-to-end tests | Playwright |
| Property tests | fast-check on caps, suppression, randomisation and holdout |
| Fault injection | Kill `sender` in the middle of an SES call ⇒ assert zero duplicate deliveries |
| Load tests | k6 on ingest |
| LLM evals | **Promptfoo in CI**, Langfuse datasets in production. PRs run a small smoke set, and only when prompts, policy or the LLM package changed. The full suites run nightly through the Batch API. |
| Errors / release health | Sentry Team |
| LLM traces and prompts | Langfuse Core. Instrument once with OpenTelemetry: LLM spans go to Langfuse, everything else goes to Grafana. LLM payloads are not sent to both. Cost comes from our own usage log (§5.1 rule 12). |
| Infrastructure telemetry | OpenTelemetry → Grafana Cloud free tier |
| Uptime / on-call | Grafana Cloud free tier: alert rules, on-call (3 users included) and synthetic uptime checks. One Sentry uptime monitor is the independent second check. |
| Environments | Local docker-compose · **Neon branch per PR** (free tier) · shared staging with anonymised fixtures on Fargate Spot, scaled to zero outside working hours · static web preview per PR |

### Eval gates that block a deploy

| Suite | Gate |
|---|---|
| Critic seeded-violation corpus | ≥ 98% caught, ≤ 5% false blocks. At least a third of the corpus is violations written by the Messenger's own models (this tests the same-provider blind spot named in D-03) |
| Messenger claim grounding | ≥ 99.5% resolve to a valid fact or query ID |
| Reply classification (9 categories) | macro-F1 ≥ 0.85 |
| Prompt-injection suite | **0 escapes** |
| Analyst explanation faithfulness | 0 numbers that are not in the result set |

### Invariant test suite (breaks the build if any test fails)

- Holdout never receives a Fleqi email or task.
- No send happens without a matching approval hash.
- Caps are never exceeded.
- Every claim resolves.
- One writer per store.
- No cross-tenant or cross-agent read.
- Every number has a query ID.

### Alerts that page someone (SLIs)

- `uncertain` sends
- Holdout-touch attempts (must always be zero)
- A-tier response time vs the 1-business-hour target
- Age of the approval queue
- Connector freshness
- Match rate
- Drift in the Critic block rate
- Cost per workspace vs budget

### Disaster recovery

- Single region + a pilot-light second region (cross-region snapshots, S3 CRR, OpenTofu re-apply).
- **RPO ≤ 5 minutes. RTO ≤ 1 hour.**
- Quarterly game day: restore Postgres, replay a mission from immutable snapshots, and check that the query IDs are identical.

---

## 13. Business and internal tools

| Concern | Standard |
|---|---|
| Customer billing | **Paddle** (merchant of record, 5% + $0.50). It handles global VAT and sales tax. |
| Metering | Our own Postgres ledger for credits and offer grants. It also enforces mission budgets. |
| Price floor | **$399/month minimum. $499 recommended for the API/usage segment.** |
| Our own product analytics | PostHog Cloud free tier (we use a connector that we also ship). |
| Team tools | Paid: GitHub Team · 1Password. Free plans until they limit us: Linear · Notion · Slack · Cal.com |

---

## 14. System layout

```
Cloudflare (DNS / WAF / static SPA)
  └─ api      : Hono on Fargate ARM  (REST + SSE + MCP + better-auth)
  └─ worker   : Temporal worker + Graphile Worker + DuckDB
  └─ sender   : outbox drain → SES  (isolated, can be killed)
  └─ crawler  : Playwright, on demand

RDS PostgreSQL 17  (Single-AZ → Multi-AZ at the §18 trigger; + read replica at scale)
S3          : Parquet · raw MIME · audit archive (Object Lock)
SQS / SNS   : ingress, SES events, FIFO send ordering
External    : Temporal Cloud · Anthropic (via AWS CCU) · Bedrock embeddings (same AWS account)
Security    : Squid egress proxy · KMS · Secrets Manager
```

---

## 15. Cost per customer

### LLM cost for one medium customer per month

Assumes 2,000 leads and 3,600 sends, with the 1.30× tokenizer factor applied.

All numbers in this section are *estimates*. They reuse v1.0's token assumptions so the two versions can be compared.

| Workload | v1.0 | v1.1 | What changed |
|---|---|---|---|
| Free line + claim ledger, A/B (Sonnet 5.5) | 10.11 | 4.05 | Reused while the evidence card is unchanged (about a third fewer calls); most calls through Batch |
| Free line + claim ledger, B/C (Haiku 5.5) | 1.24 | 0.50 | Same |
| **Critic (4,320 reviews)** | **23.54** | **17.38** | Sonnet 5.5 reviews Haiku drafts (3,024); Opus 5.5 reviews Sonnet drafts (1,296); context tightened to 1.5k; first review through Batch |
| Reply classification (Haiku 5.5, 500) | 0.13 | 0.13 | No change. Real time |
| Diagnostic explanations (Sonnet 5.5 batch) | 2.35 | 1.65 | Skipped when the result set did not change |
| Brain builders ×5 (Sonnet 5.5 batch) | 3.53 | 1.18 | Rebuilt only when a source changed |
| Orchestrator + missions/lessons (Opus 5.5) | 4.70 | 2.00 | Daily run through Batch, and only when something changed |
| Briefs / packs / answers (Sonnet 5.5, 100) | 1.23 | 1.23 | No change. Real time |
| Embeddings (3M tokens) | 0.45 | 0.06 | Titan V2 on Bedrock *(price to verify)* |
| **Total** | **$47.29** | **$28.18** | **40% lower** |

- **How the Critic number is built.** v1.0's optimised Sol review costs about $0.0040. The same review on Sonnet 5.5 costs about $0.0052 (same price, but about 30% more tokens) and about $0.0103 on Opus 5.5. That is $28.97 in real time. About 80% of reviews go through Batch at half price, which gives $17.38. **Without the Batch path, the one-provider Critic would cost more than v1.0, not less.** The Batch path is what makes this change pay.
- **The Critic is still about 60% of LLM spend.** It is not cut further on purpose. It is the product's promise.
- **Not in the table:** thinking tokens. v1.0 did not count them either. Rule 9 in §5.1 keeps them small, and §16 carries a separate allowance.
- Small customer: about $12–16. Large customer (10k leads): about $140–175.
- LLM cost follows sends. A design partner who sends 1,000 emails a month costs about a third of these numbers.

---

## 16. Monthly budgets

| Line | **A · 10 design partners** | **B · 50 customers** | **C · 250 customers** |
|---|---|---|---|
| Compute (Fargate ARM) | $75 | $375 | $1,471 + $163 Spot |
| Postgres | $53 (Single-AZ) | $638 (Multi-AZ + replica) | $2,784 |
| ClickHouse (hot tenants) | — | — | $400 |
| Network / storage / queues | $40 | $57 | $310 |
| SES (à-la-carte + Tenants + validation + inbound) | $4.76 | $23.80 | $119.01 |
| Temporal Cloud | $55 | $274 | $1,372 |
| Observability + dev SaaS | $96 | $540 | $1,020 |
| LLM | $282 | $1,409 | $7,045 |
| Evals + thinking-token allowance | $40 | $100 | $300 |
| **TOTAL per month** | **$646** | **$3,417** | **$14,984** |
| v1.0 total, for comparison | $1,005 | $4,319 | $15,850 |
| Infrastructure only | $324 | $1,908 | $7,639 |
| MRR | $3,990 | $19,950 | $112,250 |
| **COGS** | 16.2% | **17.1%** | **13.3%** |
| **Gross margin** | 83.8% | **82.9%** | **86.7%** |

Scenario B and C change only in the LLM line and the new allowance line. Their infrastructure is left as v1.0 sized it.

### What Scenario A is made of

| Line | Detail *(estimates)* |
|---|---|
| Compute $75 | One task each, not two: `api` 0.5 vCPU / 1 GB ($14), `worker` 1 vCPU / 4 GB ($34), `sender` 0.25 vCPU ($7), Squid 0.25 vCPU ($7), crawler on demand ($3). Staging on Fargate Spot, off outside working hours ($10). Safe because every unit of work is durable: a restarted task loses nothing and sends nothing twice. |
| Postgres $53 | `db.t4g.medium` Single-AZ ($47) + 50 GB gp3 ($6). v1.0 paid about the same again for the standby. |
| Observability + dev SaaS $96 | Sentry Team $26 · Langfuse Core $29 · GitHub Team $16 (4 seats) · 1Password about $20 · Neon about $5 · Grafana Cloud, PostHog, Linear, Notion, Slack and Cal.com on free plans. Removed: Better Stack and Depot. |
| LLM $282 | 10 medium customers × $28.18. |

**The honest floor.** About **$324 per month is fixed** before the first customer. Each medium customer then adds about **$28 of LLM cost plus a few dollars of SES and Temporal**. LLM is now 44% of the bill and it only grows when emails are actually sent.

**Cash in the first months is lower than $646.** Temporal's credits cover its $55. AWS Activate Founders gives $1,000 in credits, which covers the AWS infrastructure lines (about $173 per month) for about half a year. AWS credits do not cover Claude Platform on AWS, because it bills through AWS Marketplace.

### Cost per customer at 50 customers

- COGS per customer: **$68.34** ($28.18 LLM + $2.00 allowance + $38.16 infrastructure).
- Gross margin: **82.9%** at $399 · **86.3%** at $499.
- **$199 is still not viable** (gross margin 65.7%).

### One-off costs

| Item | Cost |
|---|---|
| Pentest | $8–15k |
| Legal / DPA | $3–6k |
| SOC 2 Type I (month 12) | about $15–25k |
| Deliverability / domains | $500 |

### People cost

- 3 engineers + the founder ≈ **$45–70k per month**.
- This is why we still buy durability (Temporal, RDS) and the two observability tools we use every day (Sentry, Langfuse), and build only the product.
- v1.1 cuts only what was paid for twice or sized for a later stage.

### Cost levers, from biggest to smallest

1. Ledger as scheduler (saves about $7,850 per month at 50 customers, compared with polling per lead)
2. Batch API on the scheduled draft-and-review path
3. Critic routing: the reviewer is one tier above the writer, never the top model for everything
4. Skip unchanged work (input hash)
5. Prompt caching, ordered from most shared to least shared
6. Effort pinned per alias
7. Stage-sized infrastructure: one task per service and Single-AZ until the §18 trigger
8. One tool per job in observability and CI
9. No NAT Gateway
10. DuckDB instead of a managed warehouse
11. Static SPA
12. One KMS CMK

---

## 17. Tools we do not use

| Not used | Reason |
|---|---|
| LangGraph, LangChain, CrewAI, AutoGen, OpenAI Agents SDK | They hand control flow to the models. Fleqi promises code-controlled, replayable, fail-closed flow. |
| OpenAI and Google models (GPT-6.1 Sol, Gemini 4 Carbon / Hydrogen, `gemini-embedding-001`) | A second and third provider meant two more API keys, two more subprocessors, a failover path to test, and no saving. See D-03 for how the Critic stays independent. |
| Vercel AI SDK | It exists to switch between providers. With one provider it only hides the features we depend on (caching, Batch, `count_tokens`, citations). |
| Voyage AI embeddings | Anthropic has no embedding model and points to Voyage. It is a good model, but it is another vendor and another key. Bedrock is already inside our AWS account. |
| Better Stack | Grafana Cloud's free tier already gives alerting, on-call for 3 users and uptime checks. |
| Depot | GitHub's own arm64 runners now work in private repos and count toward plan minutes. |
| Claude Managed Agents | Moves execution outside our durable log, gateway and replay guarantee. No Batch discount. |
| Claude Fable 5.2 / Mythos 5.2 | $8 / $40 for long-horizon autonomy that we deliberately do not want. |
| Mem0, Zep, Letta, Cognee | They would create a second source of truth with no audit. |
| Merge, Fivetran, Airbyte, Nango Cloud (at launch) | Cost per connection. We still have to build the canonical model anyway. |
| Snowflake, BigQuery, ClickHouse (at launch) | Fixed cost for work that DuckDB does for about $0, with worse reproducibility. |
| Statsig, GrowthBook, Optimizely | They would expose the holdout. They cannot do account-clustered ITT with credit budgets. |
| Pinecone, Qdrant Cloud, Weaviate | A second stateful system with its own backup and tenancy story. |
| Redis, Kafka, Redpanda, RabbitMQ | Postgres + SQS already cover locks, ordering, buffering and durability. |
| Next.js SSR / RSC | The app is behind login and needs no SEO. A static SPA is cheaper and simpler. |
| Prisma | Drizzle fits RLS `SET LOCAL` and PgBouncer better. |
| Vanta / Drata at seed stage | Controls come before the certificate. |
| Dedicated SES IPs at launch | They hurt reputation at low volume per domain. |
| SES Mail Manager · VDM Global | $50 per endpoint per month and $1,250 per month, for things we get cheaper. |
| Open / click tracking | Unreliable, hurts inbox placement, and is not needed for billing-based measurement. |
| Opsgenie · Grafana OnCall OSS | Opsgenie support ends 5 Apr 2027. OnCall OSS was archived 24 Mar 2026. |
| NAT Gateway | $40–80 per month for nothing. |
| A second cloud | Multi-cloud with 3 engineers lowers reliability. |

---

## 18. Change triggers

These are rules for governance. They are not open decisions.

| Trigger | Action |
|---|---|
| Temporal costs more than $400/month before $20k MRR | Move to **DBOS Transact** on the existing Postgres. |
| MRR ≥ $20k | Temporal pay-as-you-go → Business. |
| The Critic catches less than 98% on the seeded corpus | First raise the Critic's effort one level. Then move all reviews to `critic-strong` (Opus 5.5). **If it still fails, D-03 is withdrawn** and a second model family is added for the Critic by ADR. |
| First customer with an uptime SLA, or 25 paying customers, or MRR ≥ $10k (whichever comes first) | RDS Single-AZ → Multi-AZ, and run two tasks each for `api` and `worker`. |
| More than 3 people on call | Move on-call from the Grafana free tier to a paid plan (Grafana IRM or Better Stack). |
| CI image builds slower than 10 minutes at the median | Add Depot. |
| Bedrock embedding quality fails the retrieval eval | Self-host the open-weight `voyage-4-nano` in the worker (1024 dimensions, so no schema change). |
| p95 diagnostic time > 60s, or > 200M rows per 90 days for one customer | Move that customer to ClickHouse Cloud. |
| p95 vector search > 150 ms | pgvector → **VectorChord**. |
| More than 50M vectors | Evaluate turbopuffer or LanceDB. |
| Connector #10 **and** more than 0.5 engineer-days per week on OAuth maintenance | Use Nango self-hosted for auth only. |
| Proven need for distributed rate limiting, or more than 1k SSE fan-out per second | Add Upstash Redis. |
| More than 2 TB of data, or more than 3 replicas | RDS → Aurora. |
| Langfuse costs more than $200/month | Plan a self-hosted setup (note: it adds to a commercial ClickHouse plan). |
| Telemetry above 50 GB/month | Grafana Cloud → SigNoz self-hosted. |
| First SAML/SCIM deal | Turn on WorkOS. |
| About $150–200k MRR | Re-check Paddle vs Stripe Billing + Tax (+ Creem / Stripe Managed Payments). |
| Domain-verification drop-off above 20% | Add Entri. |
| A new Claude generation ships | Run §15 again through the eval gates. The alias registry makes this a config-only change. |
| A cheaper Critic is wanted | Test a Haiku 5.5 first-pass screen in front of the Critic. Adopt it only if the seeded corpus stays at or above 98%. |

---

## 19. Verified price register

Checked on 20 Nov 2026. The last column shows the source reference.

| Item | Verified value | Source |
|---|---|---|
| Claude Opus 5.5 / Sonnet 5.5 / Haiku 5.5 | $4/$20 · $2/$10 · $0.10/$0.50 (≤100k) | [[1]] |
| Cache hits | 0.05× on Opus 5.5 and Sonnet 5.5; 0.1× on most others | [[1]] |
| Batch API | 50% off input and output; stacks with caching | [[1]] |
| Tokenizer | Claude 4.7+ gives about 30% more tokens for the same text | [[1]] |
| US-only inference | `inference_geo:"us"` = 1.1× on all categories | [[1]] |
| Claude Platform on AWS | CCU at $0.01, hourly metering, billed in arrears | [[1]] |
| Cache writes and reads | Writes 1.25× (5 minutes) or 2× (1 hour). Reads: Opus 5.5 $0.20, Sonnet 5.5 $0.10, Haiku 5.5 $0.01 per 1M | Anthropic pricing page, re-checked for v1.1 |
| Batch prices | Opus 5.5 $2/$10 · Sonnet 5.5 $1/$5 · Haiku 5.5 $0.05/$0.25. Most batches finish within 1 hour, limit 24 hours, data kept up to 29 days | Anthropic pricing and batch pages, re-checked for v1.1 |
| Haiku 5.5 over 100k prompt tokens | $0.50/$2.50; cache reads and writes count toward the 100k | Anthropic pricing page, re-checked for v1.1 |
| Forced `tool_choice` | Rejected (400) by Opus 5.5 and Sonnet 5.5 | Anthropic migration guide |
| Anthropic embeddings | None. Anthropic's docs point to Voyage AI | Anthropic embeddings page |
| Titan Text Embeddings V2 (Bedrock) | about $0.02 per 1M tokens — **not confirmed on the AWS page; check before build** | *estimate* |
| Temporal actions | **$50 per million** for the first 5M, then $45 | temporal.io/pricing, re-checked for v1.1 |
| Temporal pay-as-you-go / Business | No base fee + 10% / the greater of $500 or 10% | temporal.io/pricing, re-checked for v1.1 |
| Temporal credits | $150 for new accounts (90 days); Startup Program $6,000 (under $30M funding) | temporal.io/pricing |
| Grafana Cloud free tier | 10k metric series, 50 GB each of logs and traces, 14-day retention, 3 users, 3 on-call users, 100k synthetic API checks | grafana.com/pricing |
| Langfuse Hobby | Free, 50k units, 2 users, 30 days. Core adds $8 per extra 100k units | langfuse.com/pricing |
| GitHub arm64 runners | Standard arm64 runners work in private repos since 29 Jan 2026 and use plan minutes | GitHub changelog |
| RDS db.t4g.medium | about $47/month Single-AZ (third-party listing; AWS page not confirmed) | *estimate* |
| AWS Activate Founders | $1,000 in credits; not valid for AWS Marketplace except third-party models on Bedrock | AWS Activate terms |
| Temporal storage | $0.042 per GB-hour active · $0.00105 per GB-hour retained | [[29]] |
| SES à-la-carte outbound | $0.10 per 1,000 + $0.12 per GB of attachments | [[48]] |
| SES Essentials default | $0.16 per 1,000; new accounts are enrolled automatically | [[48]] |
| **SES Tenants** | $0.005 per tenant per month + $0.005 per 1,000; isolates reputation | [[48]] |
| SES Auto Validation | $0.01 per 1,000 emails | [[48]] |
| SES classic inbound | $0.10 per 1,000 + $0.09 per 1,000 chunks | [[54]] |
| SES Mail Manager open ingress | $50 per month per endpoint | [[48]] |
| Fargate ARM (us-east-1) | $0.03238 per vCPU-hour + $0.00356 per GB-hour | [[153]] |
| RDS db.r7g.large | $0.239/hour single-AZ · $0.478/hour Multi-AZ | [[168]] |
| Neon | $0.106 per CU-hour · $0.35 per GB-month · $1.50 per branch-month | [[207]] |
| Postmark | $15/month per 10k · $245/month at 300k | [[90]] [[91]] |
| Langfuse Cloud | Core $29 · Pro $199 | [[112]] |
| Sentry Team | $26/month, 50k errors + 100k transactions | [[114]] |
| Merge Unified | $650/month for 10 accounts, $65 each after that | [[118]] |
| Nango Growth | $50/month + about $1 per connection | [[124]] |
| Paddle · Stripe | 5% + $0.50 · 2.9% + $0.30, plus 0.7% Billing and 0.5% Tax | [[133]] [[135]] |
| MCP revision | **2026-07-28**; `iss` validation, CIMD by default | [[176]] [[179]] [[178]] |
| Opsgenie end of life · OnCall OSS | 5 Apr 2027 · archived 24 Mar 2026 | [[193]] [[194]] |

### Check again before signing any contract

- Temporal volume tiers beyond $50 per million
- Neon: two reports disagree ($0.106 vs $0.14 per CU-hour)
- Bedrock embedding price (Titan V2) and the exact RDS `db.t4g.medium` and gp3 prices
- 1Password, Neon and Sentry plan prices used in Scenario A
- Whether any credit programme can be applied to Claude Platform on AWS
- Scope of Stripe Managed Payments as merchant of record
- Anthropic DPA retention and zero-data-retention terms (trust facts need a source document)

---

## 20. Build order and sign-off

| Phase | Weeks | Name |
|---|---|---|
| 1 | 1–3 | Foundation |
| 2 | 4–5 | Understanding |
| 3 | 6–7 | Diagnose and decide |
| 4 | 8–10 | Prepare and approve |
| 5 | 11–12 | Execute |
| 6 | 13–14 | Measure and learn |
| — | 15–20 | Hardening → GA |

Every phase has exit tests. They are objective, and they block the build if they fail.

### Phase 1 — Foundation (weeks 1–3)

- Cross-tenant **and** cross-agent fuzz test: 0 leaks.
- Match rate is computed. Below 80% blocks Phase 3.
- Metering is enforced for the API segment.
- The one-source-per-category constraint works.
- Disconnect pauses the dependent missions.
- Kill a worker in the middle of a sync ⇒ it resumes with no duplicates.

### Phase 2 — Understanding (weeks 4–5)

- Every trust fact has a `source_document_id` and a confirmation (enforced by the database).
- A Brain version replays byte for byte.
- 5 builders → 1 committer. A partial failure ⇒ no commit.

### Phase 3 — Diagnose and decide (weeks 6–7)

- Any diagnostic replays to an identical `query_id` and identical numbers.
- The power validator rejects an underpowered mission and shows the correct required N.

### Phase 4 — Prepare and approve (weeks 8–10)

- The holdout is unreadable **at the database role level**.
- Critic catches at least 98% on the seeded-violation corpus.
- Injection suite: 0 escapes.
- The 48-hour expiry is proven in time-skipping tests.
- A standing approval is consented, scoped and revocable.

### Phase 5 — Execute (weeks 11–12)

- Fault injection in the middle of an SES call ⇒ **0 duplicate deliveries**, and `uncertain` is shown.
- Caps property test passes over 10k schedules.
- Stale data in any category blocks sends.
- Auto-pause fires at every threshold.
- SES Tenant isolation is verified.

### Phase 6 — Measure and learn (weeks 13–14)

- Simulated data reproduces the reference example (N = 1,000 ⇒ Directional; 5× ⇒ Attributed).
- Retention timers fire.
- A lesson writes a new Brain version.

### Hardening → GA (weeks 15–20)

- Pentest is closed.
- A restore plus a mission replay reproduces the query IDs.
- SLOs are met.
- On-call runbooks are ready.
- DPA and subprocessor list are published.

### Immediate actions

1. D-03 is settled by HD-06/DL-010 (DL-076); write the ADR for v1.1 in `docs/adr/` (§22 is the summary). No further founder sign-off is required for D-03.
2. Pin `critic` to Sonnet 5.5 and `critic-strong` to Opus 5.5. Build the seeded-violation corpus, including violations written by Haiku 5.5 and Sonnet 5.5, and run it. **If it scores below 98%, follow the §18 trigger before any other Phase 4 work.**
3. Run an effort sweep (`low`, `medium`, `high`) per alias on the eval suites and pin the lowest level that passes.
4. Apply for the Temporal credits and AWS Activate before creating any paid resource.
5. Switch SES from Essentials to **à-la-carte** and turn on **Tenants**, one per workspace.
6. Rewrite all six token budgets with `count_tokens` against the 5.5 model IDs (with the +30% correction).
7. Confirm the three prices marked *estimate* in §19.

### Sign-off required

| Who | What they approve |
|---|---|
| CTO | Architecture |
| Founder | D-02 standing approval, Single-AZ at the design-partner stage, retention profile, price floor (D-03 settled by HD-06/DL-010; no open sign-off) |
| Counsel | DPA, subprocessors, email legal basis, AI Act transparency |

---

## 21. Short glossary

| Term | Meaning |
|---|---|
| ADR | Architecture Decision Record. A short written note that explains a technical decision. |
| CMK / DEK | Master key in AWS KMS / a data key, one per workspace, protected by the master key. |
| COGS | Cost of goods sold. The cost of running the service for customers. |
| CUPED | A statistics method that uses data from before the test to reduce noise. |
| DPA | Data Processing Agreement. |
| DR | Disaster recovery. |
| ITT | Intention-to-treat. Everyone is analysed as assigned, whether or not they received the treatment. |
| KMS | AWS Key Management Service. |
| MCP | Model Context Protocol. A standard way for AI models to call tools. |
| MDE | Minimum detectable effect. The smallest change a test can reliably find. |
| MRR | Monthly recurring revenue. |
| pp | Percentage points. |
| RLS | Row-level security in Postgres. |
| RPO / RTO | Most data you can lose / most time to get back running, after a failure. |
| RRF | Reciprocal rank fusion. A way to merge two ranked search result lists. |
| SLI / SLO | A measured signal of service health / the target for that signal. |

---

## 22. What changed in v1.1

Goal: one model provider, no tool paid for twice, and a Scenario A that a startup with 10 design partners can afford. Scenario A: **$1,005 → about $646 per month**.

### Changed

| # | Change | Why | Saves at A |
|---|---|---|---|
| 1 | Critic moved from GPT-6.1 Sol and Gemini 4 Carbon to Claude (Sonnet 5.5 reviews Haiku drafts, Opus 5.5 reviews Sonnet drafts and templates). Recorded as exception D-03. | One provider, one key, two fewer subprocessors, one failure to plan for. Independence is kept by "the reviewer is a different and stronger model", the read scope, code checks, human approval and the eval gate. | Cost-neutral by itself |
| 2 | Scheduled drafts and first reviews go through the Batch API. | Nobody waits on them: the ledger knows the due time a day ahead. Half price. | about $130 |
| 3 | Skip unchanged work by input hash (Brain, diagnostics, Orchestrator, free line). | We paid a model every night to re-read pages that had not changed. | about $50 |
| 4 | Embeddings moved from Google to Titan V2 on Bedrock. | Anthropic has no embedding model. Bedrock is already in our AWS account: no new vendor, no key. | about $4 |
| 5 | Vercel AI SDK replaced by the official Anthropic SDK. One billing route, not two. | A multi-provider layer has no job with one provider. A standing backup key broke the "zero long-lived keys" rule. | — |
| 6 | Structured output rule rewritten. | **Defect in v1.0:** forced `tool_choice` is rejected by Opus 5.5 and Sonnet 5.5. | — |
| 7 | New rules: effort pinned per alias, refusals handled, usage logged per call. | Thinking tokens are billed as output and were not controlled or counted in v1.0. | Protects the budget |
| 8 | RDS Single-AZ for design partners, Multi-AZ at a trigger. | The standby doubled the database bill. RPO ≤ 5 minutes still holds through 5-minute log backups, and the system fails closed. | about $57 |
| 9 | One Fargate task per service, staging on Spot and off at night. | Work is durable by design, so a restart loses nothing. | about $55 |
| 10 | Better Stack removed. Depot removed. Linear, Notion and Slack on free plans. | Grafana's free tier already covers on-call and uptime. GitHub now builds arm64 itself. | about $97 |
| 11 | Temporal credits and AWS Activate added as first actions. | Free money a startup should not leave unclaimed. | Cash only |

### Deliberately not changed

| Kept | Why |
|---|---|
| The Critic on every draft, with strong models | It is the product's promise. It is 60% of LLM spend and stays that way. |
| Temporal Cloud next to Graphile Worker | Different jobs. $55, covered by credits. The replacement would not be cheaper at this size. |
| Sentry Team and Langfuse Core | $55 together. They are how the team sees errors and LLM behaviour every day. |
| The load balancer, Squid proxy, KMS design, audit log with Object Lock | Small money, real security. |
| The whole supply-chain and test tool list in §11 and §12 | Free or open source. Removing them saves nothing. |
| Paddle, pentest, counsel sign-off, SOC 2 path | Outside the monthly bill, and not places to save. |
| Opus 5.5 for the Orchestrator | 36 calls a month. Quality matters more than $2. |

### Open points for the reader

- `Business problem flow.md` was aligned to HD-06/DL-010 and D-03 on 25 Nov 2026 (DL-071); the former "different model family" wording is superseded.
- v1.0's Scenario B and C totals did not equal the sum of their own lines ($4,319 vs $4,273 and $15,850 vs $15,970). v1.1 totals are the sum of the lines.
- The LLM numbers are estimates until real `usage` data exists. Measure in the first week with one design partner.

---

*End of standard. Any change to this document needs an ADR in `docs/adr/` that refers to this version.*
