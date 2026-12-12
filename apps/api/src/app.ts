import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { AgentNameSchema, CONTRACT_VERSION } from "@fleqi/domain";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  WORKSPACE_VIEW_VERSION,
  advanceMission,
  approveDraft,
  buildView,
  clearSample,
  confirmMission,
  countUsers,
  createAccount,
  createIngestKey,
  currentRevision,
  declineMission,
  decideFact,
  editFact,
  enqueueJob,
  freezeBaseline,
  ingestPayments,
  ingestReplies,
  listIngestKeys,
  loadSample,
  MIGRATIONS,
  readReceipt,
  readSession,
  readWorkspaceRow,
  receiptChainLength,
  resetWorkspace,
  revokeIngestKey,
  revokeSession,
  secondIntent,
  signIn,
  undoApproval,
  verifyIngestKey,
  type CommandResult,
  type SessionContext,
  type WorkspaceError,
  type WorkspaceView
} from "@fleqi/workspace";
import { ConnectorError, importRows, ingestEvents, pullHubSpot, pullPostHog, pullStripe } from "@fleqi/connectors-core";
import { configureSender, sendApproval } from "@fleqi/sender";
import { analyzeWorkspace, reviewDraft } from "@fleqi/analysis";
import { SpendGuard, createAnthropicAdapter, type LLMPort } from "@fleqi/llm";

/**
 * Product API (ARCH §13.8: the server owns state; the SPA only renders it).
 *
 * Identity is the outer boundary: every non-auth route resolves its workspace
 * from the session cookie, never from a request field. A command is rejected
 * with `E_UNAUTHORIZED` before any workspace code runs. A stored workspace id
 * is therefore the only tenant key in play, and `complete()` can only publish
 * revisions for the caller's own workspace.
 */

export type RevisionEvent = {
  workspaceId: string;
  revision: number;
  at: string;
  mode: WorkspaceView["mode"];
};

export type EventBus = {
  subscribe(listener: (event: RevisionEvent) => void): () => void;
  publish(event: RevisionEvent): void;
  size(): number;
};

export function createEventBus(): EventBus {
  const listeners = new Set<(event: RevisionEvent) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish(event) {
      for (const listener of listeners) listener(event);
    },
    size() {
      return listeners.size;
    }
  };
}

export type ApiOptions = {
  db: DatabaseSync;
  /** Injectable clock so command tests are deterministic. */
  now?: () => string;
  /** Browser origins allowed to call the API. Empty means same-origin only. */
  allowedOrigins?: string[];
  /** SSE heartbeat; 0 disables it (tests). */
  heartbeatMs?: number;
  /** Mark the session cookie `Secure` when served over HTTPS. */
  secureCookies?: boolean;
  /** Injected model port; production builds the guarded Anthropic adapter on demand. */
  llm?: LLMPort;
};

type AppEnv = { Variables: { session: SessionContext } };

const STATUS: Record<WorkspaceError["code"], 400 | 401 | 403 | 404 | 409 | 410 | 429> = {
  E_VALIDATION: 400,
  E_UNAUTHORIZED: 401,
  E_FORBIDDEN: 403,
  E_HOLDOUT: 403,
  E_NOT_FOUND: 404,
  E_STATE: 409,
  E_CONFLICT: 409,
  E_EXPIRED: 410,
  E_CAPPED: 429
};

const signupSchema = z.object({
  email: z.string().trim().min(3).max(254),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(10).max(200),
  workspaceName: z.string().trim().min(2).max(120).optional()
});
const signinSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200)
});
const declineSchema = z.object({ reason: z.string().trim().min(3).max(500) });
const decisionSchema = z.object({ decision: z.enum(["confirmed", "rejected"]) });
const editSchema = z.object({ statement: z.string().trim().min(10).max(2000) });
const importSchema = z.object({
  kind: z.enum(["crm", "usage", "billing"]),
  label: z.string().trim().min(1).max(120),
  format: z.enum(["csv", "json"]),
  content: z.string().min(1).max(5_000_000)
});
const ingestKeySchema = z.object({ label: z.string().trim().min(2).max(120) });
const agentRunSchema = z
  .object({
    agent: AgentNameSchema,
    promptId: z.string().trim().min(3).max(120),
    inputs: z.record(z.string(), z.unknown()).default({}),
    missionId: z.string().uuid().optional()
  })
  .strict();
const eventSchema = z.object({
  externalId: z.string().trim().min(1).max(200),
  account: z.string().trim().min(1).max(320),
  kind: z.string().trim().min(1).max(80),
  occurredAt: z.string().trim().min(10).max(40)
});
const eventsSchema = z.object({ events: z.array(eventSchema).min(1).max(10_000) });
const repliesSchema = z.object({
  replies: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(200),
        account: z.string().trim().min(1).max(320),
        kind: z.enum(["positive", "neutral", "unsubscribe", "bounce", "complaint"]),
        body: z.string().max(5000).optional(),
        occurredAt: z.string().trim().min(10).max(40)
      })
    )
    .min(1)
    .max(1000)
});
const paymentsSchema = z.object({
  payments: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(200),
        account: z.string().trim().min(1).max(320),
        amountCents: z.number().int().nonnegative(),
        period: z.string().trim().max(20).optional(),
        occurredAt: z.string().trim().min(10).max(40)
      })
    )
    .min(1)
    .max(1000)
});

function failure(
  code: WorkspaceError["code"],
  message: string,
  detail?: WorkspaceError["detail"]
): { error: WorkspaceError } {
  return { error: { code, message, ...(detail ? { detail } : {}) } };
}

export function createApp(options: ApiOptions) {
  const { db } = options;
  const now = options.now ?? (() => new Date().toISOString());
  const bus = createEventBus();
  const heartbeatMs = options.heartbeatMs ?? 0;
  const secureCookies = options.secureCookies ?? false;

  const app = new Hono<AppEnv>();

  if (options.allowedOrigins && options.allowedOrigins.length > 0) {
    app.use(
      "/v1/*",
      cors({
        origin: options.allowedOrigins,
        credentials: true,
        allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["content-type", "accept"],
        maxAge: 600
      })
    );
  }

  app.notFound((c) => c.json(failure("E_NOT_FOUND", `No route for ${c.req.method} ${c.req.path}`), 404));

  app.onError((error, c) => {
    const message = error instanceof Error ? error.message : "unexpected error";
    console.error("[api] unhandled", message);
    return c.json(failure("E_STATE", "The request could not be completed.", { reason: message }), 500);
  });

  function issueSessionCookie(c: Context<AppEnv>, token: string) {
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: secureCookies,
      path: "/",
      maxAge: Math.floor(SESSION_TTL_MS / 1000)
    });
  }

  function sessionOf(c: Context<AppEnv>): SessionContext {
    return c.get("session");
  }

  // Public: auth endpoints, liveness and the key-authenticated ingest endpoint.
  app.use("/v1/*", async (c, next) => {
    const path = c.req.path;
    if (
      path.startsWith("/v1/auth/") ||
      path === "/v1/health" ||
      path === "/v1/ready" ||
      path.startsWith("/v1/ingest/")
    ) {
      return next();
    }
    const token = getCookie(c, SESSION_COOKIE) ?? "";
    const session = readSession(db, token, now());
    if (!session) {
      if (token) deleteCookie(c, SESSION_COOKIE, { path: "/" });
      return c.json(failure("E_UNAUTHORIZED", "Sign in to continue."), 401);
    }
    c.set("session", session);
    await next();
  });

  app.get("/v1/health", (c) =>
    c.json({
      ok: true,
      viewVersion: WORKSPACE_VIEW_VERSION,
      domainContractVersion: CONTRACT_VERSION,
      at: now()
    })
  );

  app.get("/v1/ready", (c) => {
    try {
      db.prepare("SELECT 1").get();
      const applied = Number(
        (db.prepare("SELECT COUNT(*) AS n FROM schema_migration").get() as { n: number }).n
      );
      const users = Number((db.prepare("SELECT COUNT(*) AS n FROM app_user").get() as { n: number }).n);
      if (applied !== MIGRATIONS.length) {
        return c.json(
          { ready: false, reason: `schema at ${applied} of ${MIGRATIONS.length} migrations` },
          503
        );
      }
      return c.json({
        ready: true,
        schemaVersion: applied,
        signupOpen: users === 0,
        at: now()
      });
    } catch (error) {
      return c.json(
        { ready: false, reason: error instanceof Error ? error.message : "database unavailable" },
        503
      );
    }
  });

  app.get("/v1/auth/status", (c) => c.json({ signupOpen: countUsers(db) === 0 }));

  app.get("/v1/auth/session", (c) => {
    const token = getCookie(c, SESSION_COOKIE) ?? "";
    const session = readSession(db, token, now());
    if (!session) return c.json(failure("E_UNAUTHORIZED", "No active session."), 401);
    return c.json({ user: session.user, workspaceId: session.workspaceId, expiresAt: session.expiresAt });
  });

  app.post("/v1/auth/signup", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const created = createAccount(db, { ...parsed.data, now: now() });
    if (!created.ok) return c.json({ error: created.error }, STATUS[created.error.code]);
    const signed = signIn(db, { email: parsed.data.email, password: parsed.data.password, now: now() });
    if (!signed.ok) return c.json({ error: signed.error }, STATUS[signed.error.code]);
    issueSessionCookie(c, signed.value.token);
    return c.json(
      {
        user: signed.value.user,
        workspaceId: signed.value.workspaceId,
        expiresAt: signed.value.expiresAt
      },
      201
    );
  });

  app.post("/v1/auth/signin", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = signinSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const signed = signIn(db, { ...parsed.data, now: now() });
    if (!signed.ok) return c.json({ error: signed.error }, STATUS[signed.error.code]);
    issueSessionCookie(c, signed.value.token);
    return c.json({
      user: signed.value.user,
      workspaceId: signed.value.workspaceId,
      expiresAt: signed.value.expiresAt
    });
  });

  app.post("/v1/auth/signout", (c) => {
    const token = getCookie(c, SESSION_COOKIE) ?? "";
    revokeSession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  function complete(c: Context<AppEnv>, result: CommandResult<WorkspaceView>): Response {
    if (!result.ok) {
      return c.json({ error: result.error }, STATUS[result.error.code]);
    }
    const view = result.value;
    bus.publish({ workspaceId: sessionOf(c).workspaceId, revision: view.revision, at: now(), mode: view.mode });
    return c.json(view);
  }

  app.get("/v1/workspace", (c) => {
    const workspaceId = sessionOf(c).workspaceId;
    const workspace = readWorkspaceRow(db, workspaceId);
    if (!workspace) {
      return c.json(failure("E_STATE", "The workspace no longer exists."), 409);
    }
    const hasData = db
      .prepare("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?")
      .get(workspaceId) as { n: number } | undefined;
    if (Number(hasData?.n ?? 0) === 0) {
      return c.json(
        failure("E_STATE", "This workspace has no data yet.", {
          hint: "Load the labelled sample, or connect a source when ingestion ships.",
          name: workspace.name,
          mode: workspace.mode
        }),
        409
      );
    }
    return c.json(buildView(db, workspaceId));
  });

  const scoped = (c: Context<AppEnv>) => ({ now: now(), actor: `user:${sessionOf(c).user.id}`, workspaceId: sessionOf(c).workspaceId });

  app.post("/v1/workspace/load", (c) => complete(c, loadSample(db, scoped(c))));
  app.post("/v1/workspace/reset", (c) => complete(c, resetWorkspace(db, scoped(c))));
  app.post("/v1/workspace/clear-sample", (c) => {
    const result = clearSample(db, scoped(c));
    if (!result.ok) return c.json({ error: result.error }, STATUS[result.error.code]);
    const workspaceId = sessionOf(c).workspaceId;
    bus.publish({ workspaceId, revision: currentRevision(db, workspaceId), at: now(), mode: "live" });
    return c.json({ ok: true, cleared: true });
  });

  function connectorFailure(c: Context<AppEnv>, error: unknown): Response {
    if (error instanceof ConnectorError) {
      return c.json(
        failure(
          error.code,
          error.message,
          error.rows.length > 0 ? { rows: error.rows.join(",") } : undefined
        ),
        error.code === "E_STATE" ? 409 : 400
      );
    }
    throw error;
  }

  /**
   * Start one agent run. This is the only start path (INV-13): the API enqueues
   * a durable job, the worker mints the run token and executes it. The job is
   * content-addressed with a random subject, so double-clicking starts two runs
   * instead of silently merging them.
   */
  app.post("/v1/agents/run", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = agentRunSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const { workspaceId } = sessionOf(c);
    const at = now();
    const jobId = enqueueJob(db, {
      workspaceId,
      kind: "agent_run",
      subject: `${parsed.data.agent}:${parsed.data.promptId}:${randomUUID()}`,
      payload: parsed.data,
      runAt: at,
      now: at
    });
    return c.json({ accepted: true, jobId }, 202);
  });

  app.post("/v1/sources/import", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const { workspaceId } = sessionOf(c);
    try {
      const summary = importRows(db, { workspaceId, ...parsed.data, now: now() });
      bus.publish({ workspaceId, revision: currentRevision(db, workspaceId), at: now(), mode: "live" });
      return c.json({ ...buildView(db, workspaceId), import: summary });
    } catch (error) {
      return connectorFailure(c, error);
    }
  });

  /** Read a provider key from a direct env var or a file named by another. */
  function providerKey(direct: string, fileEnv: string): string {
    const fromEnv = process.env[direct];
    if (fromEnv) return fromEnv.trim();
    const path = process.env[fileEnv];
    if (!path) return "";
    try {
      return readFileSync(path, "utf8").trim();
    } catch {
      return "";
    }
  }

  /**
   * Pull Stripe customers, subscriptions and invoices. The key is never
   * returned, logged or written to the database.
   */
  app.post("/v1/sources/pull/stripe", async (c) => {
    const apiKey = providerKey("STRIPE_API_KEY", "FLEQI_STRIPE_KEY_FILE");
    if (!apiKey) {
      return c.json(
        failure("E_STATE", "Stripe is not configured: set STRIPE_API_KEY or FLEQI_STRIPE_KEY_FILE."),
        503
      );
    }
    const workspaceId = sessionOf(c).workspaceId;
    try {
      const pull = await pullStripe(db, { workspaceId, apiKey, now: now() });
      bus.publish({ workspaceId, revision: currentRevision(db, workspaceId), at: now(), mode: "live" });
      return c.json({ ok: true, pull });
    } catch (error) {
      return connectorFailure(c, error);
    }
  });

  /**
   * Pull HubSpot CRM contacts as account rows. The token is never returned,
   * logged or written to the database.
   */
  app.post("/v1/sources/pull/hubspot", async (c) => {
    const token = providerKey("HUBSPOT_TOKEN", "FLEQI_HUBSPOT_KEY_FILE");
    if (!token) {
      return c.json(
        failure("E_STATE", "HubSpot is not configured: set HUBSPOT_TOKEN or FLEQI_HUBSPOT_KEY_FILE."),
        503
      );
    }
    const workspaceId = sessionOf(c).workspaceId;
    try {
      const pull = await pullHubSpot(db, { workspaceId, token, now: now() });
      bus.publish({ workspaceId, revision: currentRevision(db, workspaceId), at: now(), mode: "live" });
      return c.json({ ok: true, pull });
    } catch (error) {
      return connectorFailure(c, error);
    }
  });

  /**
   * Pull PostHog product events into usage rows. Unknown event names are
   * skipped and counted. The key is never returned, logged or stored.
   */
  app.post("/v1/sources/pull/posthog", async (c) => {
    const apiKey = providerKey("POSTHOG_API_KEY", "FLEQI_POSTHOG_KEY_FILE");
    if (!apiKey) {
      return c.json(
        failure("E_STATE", "PostHog is not configured: set POSTHOG_API_KEY or FLEQI_POSTHOG_KEY_FILE."),
        503
      );
    }
    const workspaceId = sessionOf(c).workspaceId;
    try {
      const pull = await pullPostHog(db, {
        workspaceId,
        apiKey,
        now: now(),
        host: process.env["POSTHOG_HOST"],
        projectId: process.env["POSTHOG_PROJECT_ID"]
      });
      bus.publish({ workspaceId, revision: currentRevision(db, workspaceId), at: now(), mode: "live" });
      return c.json({ ok: true, pull });
    } catch (error) {
      return connectorFailure(c, error);
    }
  });

  app.get("/v1/ingest-keys", (c) => c.json({ keys: listIngestKeys(db, sessionOf(c).workspaceId) }));  app.post("/v1/ingest-keys", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = ingestKeySchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const created = createIngestKey(db, {
      workspaceId: sessionOf(c).workspaceId,
      label: parsed.data.label,
      now: now()
    });
    // The secret is returned exactly once; only its hash is stored.
    return c.json(created, 201);
  });

  app.delete("/v1/ingest-keys/:id", (c) => {
    const revoked = revokeIngestKey(db, sessionOf(c).workspaceId, c.req.param("id"), now());
    if (!revoked) return c.json(failure("E_NOT_FOUND", "Unknown ingest key."), 404);
    return c.body(null, 204);
  });

  app.post("/v1/ingest/events", async (c) => {
    const header = c.req.header("authorization") ?? "";
    const key = header.toLowerCase().startsWith("bearer ")
      ? header.slice(7).trim()
      : (c.req.header("x-fleqi-ingest-key") ?? "");
    const verified = verifyIngestKey(db, key, now());
    if (!verified) {
      return c.json(failure("E_UNAUTHORIZED", "A valid ingest key is required."), 401);
    }
    const body = await readJson(c.req.raw);
    const parsed = eventsSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    try {
      const summary = ingestEvents(db, {
        workspaceId: verified.workspaceId,
        events: parsed.data.events,
        now: now()
      });
      bus.publish({
        workspaceId: verified.workspaceId,
        revision: currentRevision(db, verified.workspaceId),
        at: now(),
        mode: "live"
      });
      return c.json({ ok: true, ingest: summary }, 202);
    } catch (error) {
      return connectorFailure(c, error);
    }
  });

  /** Reply intake from a mail provider webhook. The ingest key names the workspace. */
  app.post("/v1/ingest/replies", async (c) => {
    const header = c.req.header("authorization") ?? "";
    const key = header.toLowerCase().startsWith("bearer ")
      ? header.slice(7).trim()
      : (c.req.header("x-fleqi-ingest-key") ?? "");
    const verified = verifyIngestKey(db, key, now());
    if (!verified) {
      return c.json(failure("E_UNAUTHORIZED", "A valid ingest key is required."), 401);
    }
    const body = await readJson(c.req.raw);
    const parsed = repliesSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const summary = ingestReplies(db, {
      workspaceId: verified.workspaceId,
      replies: parsed.data.replies,
      now: now()
    });
    bus.publish({
      workspaceId: verified.workspaceId,
      revision: currentRevision(db, verified.workspaceId),
      at: now(),
      mode: "live"
    });
    return c.json({ ok: true, intake: summary }, 202);
  });

  /** Payment intake from a billing provider webhook. */
  app.post("/v1/ingest/payments", async (c) => {
    const header = c.req.header("authorization") ?? "";
    const key = header.toLowerCase().startsWith("bearer ")
      ? header.slice(7).trim()
      : (c.req.header("x-fleqi-ingest-key") ?? "");
    const verified = verifyIngestKey(db, key, now());
    if (!verified) {
      return c.json(failure("E_UNAUTHORIZED", "A valid ingest key is required."), 401);
    }
    const body = await readJson(c.req.raw);
    const parsed = paymentsSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    const summary = ingestPayments(db, {
      workspaceId: verified.workspaceId,
      payments: parsed.data.payments.map((payment) => ({
        ...payment,
        period: payment.period ?? payment.occurredAt.slice(0, 7)
      })),
      now: now()
    });
    bus.publish({
      workspaceId: verified.workspaceId,
      revision: currentRevision(db, verified.workspaceId),
      at: now(),
      mode: "live"
    });
    return c.json({ ok: true, intake: summary }, 202);
  });

  app.get("/v1/receipts/:id", (c) => {
    const receipt = readReceipt(db, c.req.param("id"), sessionOf(c).workspaceId);
    if (!receipt) return c.json(failure("E_NOT_FOUND", "Unknown receipt."), 404);
    return c.json(receipt);
  });

  app.patch("/v1/facts/:id", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = editSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    return complete(c, editFact(db, c.req.param("id"), parsed.data.statement, scoped(c)));
  });

  app.post("/v1/facts/:id/decision", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = decisionSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    return complete(c, decideFact(db, c.req.param("id"), parsed.data.decision, scoped(c)));
  });

  app.post("/v1/baseline/freeze", (c) => complete(c, freezeBaseline(db, scoped(c))));
  app.post("/v1/mission/confirm", (c) => complete(c, confirmMission(db, scoped(c))));

  app.post("/v1/mission/decline", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = declineSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    return complete(c, declineMission(db, parsed.data.reason, scoped(c)));
  });

  app.post("/v1/mission/advance", (c) => complete(c, advanceMission(db, scoped(c))));

  /**
   * Independent Critic review of one draft. A passing review queues an
   * approval bound to the exact email; anything else leaves no approval.
   */
  app.post("/v1/drafts/:id/review", async (c) => {
    const llm = options.llm ?? createAnthropicAdapter({ spendGuard: new SpendGuard() });
    const workspaceId = sessionOf(c).workspaceId;
    const outcome = await reviewDraft(db, {
      workspaceId,
      draftId: c.req.param("id"),
      now: now(),
      llm
    });
    if (!outcome.ok) return c.json({ error: outcome.error }, STATUS[outcome.error.code]);
    bus.publish({ workspaceId, revision: outcome.view.revision, at: now(), mode: outcome.view.mode });
    return c.json({
      ...outcome.view,
      review: {
        verdict: outcome.verdict,
        approvalId: outcome.approvalId,
        costUsd: outcome.costUsd,
        modelId: outcome.modelId
      }
    });
  });

  /**
   * Run one grounded analysis over the workspace's imported rows. The model
   * port is injected in tests; production builds the Anthropic adapter with the
   * shared spend guard, so the $100 ceiling / $95 hard stop always applies.
   */
  app.post("/v1/analysis/run", async (c) => {
    const llm = options.llm ?? createAnthropicAdapter({ spendGuard: new SpendGuard() });
    const workspaceId = sessionOf(c).workspaceId;
    const outcome = await analyzeWorkspace(db, { workspaceId, now: now(), llm });
    if (!outcome.ok) return c.json({ error: outcome.error }, STATUS[outcome.error.code]);
    bus.publish({
      workspaceId,
      revision: outcome.view.revision,
      at: now(),
      mode: outcome.view.mode
    });
    return c.json({
      ...outcome.view,
      analysis: { ...outcome.meta, proposal: outcome.proposal }
    });
  });

  app.post("/v1/approvals/:id/approve", (c) => complete(c, approveDraft(db, c.req.param("id"), scoped(c))));
  app.post("/v1/approvals/:id/undo", (c) => complete(c, undoApproval(db, c.req.param("id"), scoped(c))));
  app.post("/v1/approvals/:id/second-intent", (c) =>
    complete(c, secondIntent(db, c.req.param("id"), scoped(c)))
  );

  /**
   * Deliver one approved email. The default port is a dry run (exact MIME
   * archived, no external message). A live SES send requires the explicit
   * environment gate in `configureSender`; without it this route never leaves
   * the machine.
   */
  app.post("/v1/approvals/:id/send", async (c) => {
    const configured = configureSender(process.env);
    if (!configured.ok) {
      return c.json(failure("E_STATE", configured.error, { hint: "The send stayed local; nothing was delivered." }), 503);
    }
    const workspaceId = sessionOf(c).workspaceId;
    const delivery = await sendApproval(db, {
      workspaceId,
      approvalId: c.req.param("id"),
      now: now(),
      ...configured.config
    });
    if (!delivery.ok) return c.json({ error: delivery.error }, STATUS[delivery.error.code]);
    bus.publish({ workspaceId, revision: currentRevision(db, workspaceId), at: now(), mode: "live" });
    return c.json({ ...buildView(db, workspaceId), delivery });
  });

  app.get("/v1/events", (c) => {
    const workspaceId = sessionOf(c).workspaceId;
    const encoder = new TextEncoder();
    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let unsubscribe: (() => void) | undefined;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const write = (event: RevisionEvent) => {
          if (closed || event.workspaceId !== workspaceId) return;
          controller.enqueue(encoder.encode(`event: revision\ndata: ${JSON.stringify(event)}\n\n`));
        };
        const workspace = readWorkspaceRow(db, workspaceId);
        write({
          workspaceId,
          revision: workspace ? currentRevision(db, workspaceId) : 0,
          at: now(),
          mode: workspace?.mode ?? "live"
        });
        unsubscribe = bus.subscribe(write);
        const stop = () => {
          if (closed) return;
          closed = true;
          unsubscribe?.();
          if (heartbeat) clearInterval(heartbeat);
          try {
            controller.close();
          } catch {
            // already closed by the client
          }
        };
        c.req.raw.signal.addEventListener("abort", stop);
        if (heartbeatMs > 0) {
          heartbeat = setInterval(() => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(": heartbeat\n\n"));
            } catch {
              stop();
            }
          }, heartbeatMs);
          heartbeat.unref?.();
        }
      },
      cancel() {
        closed = true;
        unsubscribe?.();
        if (heartbeat) clearInterval(heartbeat);
      }
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no"
      }
    });
  });

  return { app, bus };
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim().length === 0) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { __invalid: true };
  }
}

function invalid(c: Context, error: z.ZodError): Response {
  const issues = error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message
  }));
  return c.json(
    {
      error: {
        code: "E_VALIDATION" as const,
        message: "The request body is invalid.",
        detail: { issues: JSON.stringify(issues) }
      }
    },
    400
  );
}
