import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { CONTRACT_VERSION } from "@fleqi/domain";
import {
  WORKSPACE_VIEW_VERSION,
  advanceMission,
  approveDraft,
  buildView,
  confirmMission,
  currentRevision,
  declineMission,
  decideFact,
  editFact,
  freezeBaseline,
  isSeeded,
  loadSample,
  readReceipt,
  readWorkspaceRow,
  receiptChainLength,
  resetWorkspace,
  secondIntent,
  undoApproval,
  type CommandResult,
  type WorkspaceError,
  type WorkspaceView
} from "@fleqi/workspace";

/**
 * Product API (ARCH §13.8: the server owns state; the SPA only renders it).
 *
 * Every command route runs the workspace command layer exactly once, writes no
 * partial state on refusal, and returns either the rebuilt read model or a
 * typed error envelope. The SPA never receives a number that was not queried.
 */

export type RevisionEvent = { revision: number; at: string; mode: WorkspaceView["mode"] };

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
  actor?: string;
};

const STATUS: Record<WorkspaceError["code"], 400 | 403 | 404 | 409 | 410 | 429> = {
  E_VALIDATION: 400,
  E_FORBIDDEN: 403,
  E_HOLDOUT: 403,
  E_NOT_FOUND: 404,
  E_STATE: 409,
  E_CONFLICT: 409,
  E_EXPIRED: 410,
  E_CAPPED: 429
};

const declineSchema = z.object({ reason: z.string().trim().min(3).max(500) });
const decisionSchema = z.object({ decision: z.enum(["confirmed", "rejected"]) });
const editSchema = z.object({ statement: z.string().trim().min(10).max(2000) });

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
  const actor = options.actor ?? "actor:founder";
  const bus = createEventBus();
  const heartbeatMs = options.heartbeatMs ?? 0;

  const app = new Hono();

  if (options.allowedOrigins && options.allowedOrigins.length > 0) {
    app.use(
      "/v1/*",
      cors({
        origin: options.allowedOrigins,
        allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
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

  function complete(c: Context, result: CommandResult<WorkspaceView>): Response {
    if (!result.ok) {
      return c.json({ error: result.error }, STATUS[result.error.code]);
    }
    const view = result.value;
    bus.publish({ revision: view.revision, at: now(), mode: view.mode });
    return c.json(view);
  }

  app.get("/v1/health", (c) => {
    const workspace = readWorkspaceRow(db);
    return c.json({
      ok: true,
      viewVersion: WORKSPACE_VIEW_VERSION,
      domainContractVersion: CONTRACT_VERSION,
      seeded: workspace !== undefined,
      revision: workspace?.revision ?? 0,
      mode: workspace?.mode ?? null,
      simulated: workspace ? workspace.mode === "sample" : null,
      receiptChain: workspace ? receiptChainLength(db, workspace.id) : 0,
      at: now()
    });
  });

  app.get("/v1/workspace", (c) => {
    if (!isSeeded(db)) {
      return c.json(
        failure("E_STATE", "The workspace is empty. Load the sample first.", {
          hint: "POST /v1/workspace/load"
        }),
        409
      );
    }
    return c.json(buildView(db));
  });

  app.post("/v1/workspace/load", (c) => complete(c, loadSample(db, { now: now(), actor })));
  app.post("/v1/workspace/reset", (c) => complete(c, resetWorkspace(db, { now: now(), actor })));

  app.get("/v1/receipts/:id", (c) => {
    const receipt = readReceipt(db, c.req.param("id"));
    if (!receipt) return c.json(failure("E_NOT_FOUND", "Unknown receipt."), 404);
    return c.json(receipt);
  });

  app.patch("/v1/facts/:id", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = editSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    return complete(c, editFact(db, c.req.param("id"), parsed.data.statement, { now: now(), actor }));
  });

  app.post("/v1/facts/:id/decision", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = decisionSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    return complete(c, decideFact(db, c.req.param("id"), parsed.data.decision, { now: now(), actor }));
  });

  app.post("/v1/baseline/freeze", (c) => complete(c, freezeBaseline(db, { now: now(), actor })));

  app.post("/v1/mission/confirm", (c) => complete(c, confirmMission(db, { now: now(), actor })));

  app.post("/v1/mission/decline", async (c) => {
    const body = await readJson(c.req.raw);
    const parsed = declineSchema.safeParse(body);
    if (!parsed.success) return invalid(c, parsed.error);
    return complete(c, declineMission(db, parsed.data.reason, { now: now(), actor }));
  });

  app.post("/v1/mission/advance", (c) => complete(c, advanceMission(db, { now: now(), actor })));

  app.post("/v1/approvals/:id/approve", (c) =>
    complete(c, approveDraft(db, c.req.param("id"), { now: now(), actor }))
  );
  app.post("/v1/approvals/:id/undo", (c) =>
    complete(c, undoApproval(db, c.req.param("id"), { now: now(), actor }))
  );
  app.post("/v1/approvals/:id/second-intent", (c) =>
    complete(c, secondIntent(db, c.req.param("id"), { now: now(), actor }))
  );

  app.get("/v1/events", (c) => {
    const encoder = new TextEncoder();
    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let unsubscribe: (() => void) | undefined;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const write = (event: RevisionEvent) => {
          if (closed) return;
          controller.enqueue(encoder.encode(`event: revision\ndata: ${JSON.stringify(event)}\n\n`));
        };
        const workspace = readWorkspaceRow(db);
        write({
          revision: workspace ? currentRevision(db) : 0,
          at: now(),
          mode: workspace?.mode ?? "sample"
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
