# Remaining — credentials, access and open decisions

> Status check: 2026-12-09. **No secret values are recorded in this file.** Credentials live only in `C:\Users\LOUJAN B\.fleqi` (outside the repo) and are read at runtime. Never commit `.fleqi`, `.env*`, keys, tokens or passwords.

## 1. Available (verified where noted)

| Item | Location | Verified | Used for |
|---|---|---|---|
| AWS sandbox IAM key, profile `fleqi-sandbox` | `~/.fleqi/fleqi-sandbox_accessKeys.csv` (AWS CLI profile) | `sts get-caller-identity` OK | SES v2, KMS, S3, CloudWatch |
| SES sandbox sending, region `ap-south-2`, account `079569675620` | same IAM user | Sending enabled, sandbox (not production) | real send adapter (P-6.4) |
| SES verified identities | `louji2308@gmail.com`, `loujanb.cse2025@citchennai.net` | confirmed; one authorised test send delivered 2026-12-10 (message id `012001a25de784bd-…-000000`) | sender identity + test inbox only |
| Anthropic LLM key | `~/.fleqi/llm-key.txt` (`FLEQI_LLM_KEY_FILE`) | `/v1/models` OK | Buyer Brain, Analyst, Orchestrator, writer, Critic |
| Stripe restricted key (test mode) | `~/.fleqi/stripe-readonly.txt` (`FLEQI_STRIPE_KEY_FILE`) | customers endpoint OK; test account now holds 3 customers, 1 subscription (qty 3) and 2 invoices created 2026-12-11 | Stripe pull (P-6.2b) |
| PostHog personal API key | `~/.fleqi/posthog-api-key.txt` (`FLEQI_POSTHOG_KEY_FILE`) | `/api/projects/` OK (project 805459, US host; 0 events) | PostHog pull (P-6.2c) |
| HubSpot private-app token | `~/.fleqi/hubspot-dev-key.txt` (`FLEQI_HUBSPOT_KEY_FILE`) | contacts endpoint OK (2 contacts) | HubSpot pull (P-6.2c) |
| Temporal Cloud key + namespace `fleqi-ex02.d4gli` | `~/.fleqi/temporal-api-key.txt`; address in `cloud-probes.json` | present, not exercised yet | durable mission/sync jobs (P-6.6) |
| KMS key `alias/fleqi-sandbox-ex02` | `cloud-probes.json` | present | credential envelope |
| S3 bucket `fleqi-ex02-probe-079569675620` | `cloud-probes.json` | present | MIME archive / raw lake |
| RDS Postgres `fleqi-ex02-db`, db `fleqi`, user `fleqi_admin` | `~/.fleqi/db-probe/db-conn.json` + password file | **credential present; connection timed out** | real multi-tenant store (P-6.7) |
| LLM spend ledger | `~/.fleqi/spend-ledger.jsonl` | ~$84.32 of $100 remaining; hard stop $95 | model budget |

## 2. Access issues (not missing secrets)

1. **Postgres security group.** `sg-0592bda33503a7e64` allows only the operator IP recorded on 2026-12-03. Current public IP: **`223.239.60.13`**. Add `223.239.60.13/32` on TCP 5432, or keep SQLite WAL for single-node until deployment.
2. **SES sandbox.** Sending works only to the two verified addresses. Sending to arbitrary users needs a verified domain (DKIM/SPF) and SES production access. Code will support it; the account limit is external.

## 3. Still needed

| # | What | Where to put it | Needed for |
|---|---|---|---|
| 1 | One real source connector: Stripe restricted **read-only** key (`rk_...`), or HubSpot private-app read token, or PostHog/Mixpanel read credentials | `~/.fleqi/stripe-key.txt`, `~/.fleqi/hubspot-token.txt`, or `~/.fleqi/posthog.json` | real ingestion (P-6.2) — customers, trials, usage, invoices |

*Update 2026-12-10:* the Stripe test key, PostHog key and a HubSpot private-app token arrived. All three are verified read-only; Stripe is in **test mode**, so its rows are labelled as such. The PostHog pull adapter is not built (pushed events already use the events webhook).
| 2 | Inbound mailbox for real replies: `{ "host", "port", "user", "password", "mailbox", "tls" }` (app password) | `~/.fleqi/imap.json` | reply measurement (P-6.5); alternative is SES inbound + SNS setup — **done 2026-12-11**: Gmail app password verified, live poll ingested a real reply once |
| 3 | Sending scope: stay sandbox/test-inbox **or** provide a domain to verify for SES | answer in chat; DNS access if domain | production sending |
| 4 | Stripe webhook signing secret, once the endpoint exists | `~/.fleqi/stripe-webhook-secret.txt` | event-driven measurement (optional; polling works first) |
| 5 | Deployment target + public HTTPS URL (only if deploying now) | answer in chat | auth cookies, webhooks, real users |
| 6 | Confirmation that the $100 LLM ceiling / $95 hard stop still applies | answer in chat | real analysis runs |
| 7 | Optional product website URL | answer in chat | crawler |
| 8 | Design template (if any files accompany the PDF) | `docs/design/` | visual pass (P-6.9) |

**Fonts.** Resolved 2026-12-10: the founder's HTML prototype embeds the real
families, Figtree (UI/display) and Red Hat Mono (receipts), and both are now
self-hosted in `apps/web/public/fonts` with their OFL licence. The earlier PDF
outlined every glyph and named no family, which is why it was unrecoverable from
the PDF alone. Design tokens and the type scale: `docs/design/design-system.md`.

Not needed: auth passwords (own session auth), SMTP username/password (SES v2 uses the IAM key), Figma access (design comes from the PDF).

## 4. Decisions pending

- Postgres migration: still open. The live instance runs SQLite WAL on a Fly volume; RDS is not reachable from the current IP.
- Stripe live vs test mode (either is a real integration; test data will be labelled). The live instance currently syncs the **test-mode** key.
- Sandbox-only sends vs verified domain: production sends stay dry-run; SES live send needs the explicit gate plus a verified domain.
- ~~Local-first vs deploy now~~ — decided 2026-12-11: deployed to Fly.io at `https://fleqi-prod.fly.dev`.

## 5. Handling rules

- Read secrets at runtime from `~/.fleqi` or environment variables; never hard-code, log or commit them.
- `.env*` stays git-ignored; run a secret scan over every staged diff.
- External sends stay limited to verified test addresses until the founder explicitly authorises otherwise (ES-01).
- Model calls stay inside the recorded spend ceiling; no speculative agent runs.
- A missing credential fails closed with a typed error and a clear message — never a silent mock.
