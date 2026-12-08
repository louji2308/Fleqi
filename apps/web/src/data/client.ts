import type { WorkspaceError, WorkspaceView } from "@fleqi/workspace/contract";

/**
 * Browser client for the product API (ARCH §13.8).
 *
 * The SPA never reads a fixture and never computes a business number: it asks
 * the server for the versioned read model, sends commands, and re-renders the
 * view the server returns. A refused command leaves the previous view intact
 * and surfaces a typed error.
 *
 * `initial()` performs the "empty workspace" bootstrap once: if the store has
 * no workspace yet, it loads the versioned sample and returns it.
 */

export type WorkspaceCommand =
  | { type: "loadSample" }
  | { type: "resetWorkspace" }
  | { type: "decideFact"; id: string; decision: "confirmed" | "rejected" }
  | { type: "editFact"; id: string; statement: string }
  | { type: "freezeBaseline" }
  | { type: "confirmMission" }
  | { type: "declineMission"; reason: string }
  | { type: "advanceMission" }
  | { type: "approve"; id: string }
  | { type: "undo"; id: string }
  | { type: "secondIntent"; id: string };

export type CommandOutcome =
  | { ok: true; view: WorkspaceView }
  | { ok: false; error: WorkspaceError };

export type WorkspaceClient = {
  initial(): Promise<WorkspaceView>;
  run(command: WorkspaceCommand): Promise<CommandOutcome>;
  /** Revision stream. Returns an unsubscribe function. */
  subscribe(onRevision: (revision: number) => void): () => void;
};

export class ApiError extends Error {
  readonly code: WorkspaceError["code"];
  readonly status: number;

  constructor(message: string, code: WorkspaceError["code"] = "E_STATE", status = 0) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

type ApiFailure = { error: WorkspaceError };

function commandPath(command: WorkspaceCommand): { method: string; path: string; body?: unknown } {
  switch (command.type) {
    case "loadSample":
      return { method: "POST", path: "/v1/workspace/load" };
    case "resetWorkspace":
      return { method: "POST", path: "/v1/workspace/reset" };
    case "decideFact":
      return {
        method: "POST",
        path: `/v1/facts/${encodeURIComponent(command.id)}/decision`,
        body: { decision: command.decision }
      };
    case "editFact":
      return {
        method: "PATCH",
        path: `/v1/facts/${encodeURIComponent(command.id)}`,
        body: { statement: command.statement }
      };
    case "freezeBaseline":
      return { method: "POST", path: "/v1/baseline/freeze" };
    case "confirmMission":
      return { method: "POST", path: "/v1/mission/confirm" };
    case "declineMission":
      return { method: "POST", path: "/v1/mission/decline", body: { reason: command.reason } };
    case "advanceMission":
      return { method: "POST", path: "/v1/mission/advance" };
    case "approve":
      return { method: "POST", path: `/v1/approvals/${encodeURIComponent(command.id)}/approve` };
    case "undo":
      return { method: "POST", path: `/v1/approvals/${encodeURIComponent(command.id)}/undo` };
    case "secondIntent":
      return { method: "POST", path: `/v1/approvals/${encodeURIComponent(command.id)}/second-intent` };
  }
}

function isFailure(value: unknown): value is ApiFailure {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as ApiFailure).error === "object" &&
    (value as ApiFailure).error !== null &&
    typeof (value as ApiFailure).error.code === "string"
  );
}

async function parse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim().length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * `base` is empty by default: Vite proxies `/v1` to the API in development and
 * the deployed SPA is served by the same origin. Set `VITE_API_BASE` to point
 * at a separate API origin.
 */
export function createHttpClient(base = import.meta.env.VITE_API_BASE ?? ""): WorkspaceClient {
  const prefix = base.replace(/\/$/, "");

  async function request(path: string, init?: RequestInit): Promise<Response> {
    return fetch(`${prefix}${path}`, {
      ...init,
      headers: {
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...init?.headers
      }
    });
  }

  async function run(command: WorkspaceCommand): Promise<CommandOutcome> {
    const { method, path, body } = commandPath(command);
    const response = await request(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const payload = await parse(response);
    if (isFailure(payload)) return { ok: false, error: payload.error };
    if (!response.ok) {
      return {
        ok: false,
        error: {
          code: "E_STATE",
          message: `The server returned ${response.status}.`
        }
      };
    }
    if (!payload || typeof payload !== "object" || !("viewVersion" in payload)) {
      return { ok: false, error: { code: "E_STATE", message: "The server returned no workspace." } };
    }
    return { ok: true, view: payload as WorkspaceView };
  }

  return {
    async initial() {
      const response = await request("/v1/workspace");
      const payload = await parse(response);
      if (response.ok && payload && typeof payload === "object" && "viewVersion" in payload) {
        return payload as WorkspaceView;
      }
      if (response.status === 409 && isFailure(payload) && payload.error.code === "E_STATE") {
        const loaded = await run({ type: "loadSample" });
        if (loaded.ok) return loaded.view;
        throw new ApiError(loaded.error.message, loaded.error.code, response.status);
      }
      if (isFailure(payload)) throw new ApiError(payload.error.message, payload.error.code, response.status);
      throw new ApiError(`Could not load the workspace (HTTP ${response.status}).`, "E_STATE", response.status);
    },

    run,

    subscribe(onRevision) {
      if (typeof EventSource === "undefined") return () => {};
      const source = new EventSource(`${prefix}/v1/events`);
      const handler = (event: MessageEvent<string>) => {
        try {
          const data = JSON.parse(event.data) as { revision?: number };
          if (typeof data.revision === "number") onRevision(data.revision);
        } catch {
          // ignore malformed frames; the next valid frame wins
        }
      };
      source.addEventListener("revision", handler as EventListener);
      return () => {
        source.removeEventListener("revision", handler as EventListener);
        source.close();
      };
    }
  };
}
