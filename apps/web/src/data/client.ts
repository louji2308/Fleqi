import type { WorkspaceError, WorkspaceView } from "@fleqi/workspace/contract";

/**
 * Browser client for the product API (ARCH §13.8).
 *
 * The SPA never reads a fixture and never computes a business number: it asks
 * the server for the versioned read model, sends commands, and re-renders the
 * view the server returns. A refused command leaves the previous view intact
 * and surfaces a typed error.
 *
 * `initial()` never loads data by itself. An empty workspace answers 409 and a
 * missing session answers 401; both are surfaced to the caller so the UI can
 * render onboarding or the sign-in screen instead of defaulting to a sample.
 */

export type WorkspaceCommand =
  | { type: "loadSample" }
  | { type: "resetWorkspace" }
  | { type: "clearSample" }
  | { type: "importSource"; kind: "crm" | "usage" | "billing"; label: string; format: "csv" | "json"; content: string }
  | { type: "runAnalysis" }
  | { type: "reviewDraft"; id: string }
  | { type: "decideFact"; id: string; decision: "confirmed" | "rejected" }
  | { type: "editFact"; id: string; statement: string }
  | { type: "freezeBaseline" }
  | { type: "confirmMission" }
  | { type: "declineMission"; reason: string }
  | { type: "advanceMission" }
  | { type: "approve"; id: string }
  | { type: "sendApproval"; id: string }
  | { type: "undo"; id: string }
  | { type: "secondIntent"; id: string };

export type CommandOutcome =
  | { ok: true; view: WorkspaceView }
  | { ok: false; error: WorkspaceError };

export type SessionInfo = {
  user: { id: string; email: string; name: string };
  workspaceId: string;
  expiresAt: string;
};

export type AuthInput = {
  email: string;
  password: string;
  name?: string;
  workspaceName?: string;
};

export type IngestKeyInfo = {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type WorkspaceClient = {
  initial(): Promise<WorkspaceView>;
  /** Current signed-in session, or null when there is none. */
  session?(): Promise<SessionInfo | null>;
  /** Whether the first-account sign-up is still open. */
  status?(): Promise<{ signupOpen: boolean }>;
  signup?(input: AuthInput & { name: string }): Promise<SessionInfo>;
  signin?(input: AuthInput): Promise<SessionInfo>;
  signout?(): Promise<void>;
  /** Delete the labelled sample and return to an empty live workspace. */
  clearSample?(): Promise<void>;
  ingestKeys?(): Promise<IngestKeyInfo[]>;
  createIngestKey?(label: string): Promise<IngestKeyInfo & { key: string }>;
  revokeIngestKey?(id: string): Promise<void>;
  run(command: WorkspaceCommand): Promise<CommandOutcome>;
  /** Revision stream. Returns an unsubscribe function. */
  subscribe(onRevision: (revision: number) => void): () => void;
};

export class ApiError extends Error {
  readonly code: WorkspaceError["code"];
  readonly status: number;
  readonly detail: WorkspaceError["detail"];

  constructor(
    message: string,
    code: WorkspaceError["code"] = "E_STATE",
    status = 0,
    detail: WorkspaceError["detail"] = undefined
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

type ApiFailure = { error: WorkspaceError };

function commandPath(command: WorkspaceCommand): { method: string; path: string; body?: unknown } {
  switch (command.type) {
    case "loadSample":
      return { method: "POST", path: "/v1/workspace/load" };
    case "resetWorkspace":
      return { method: "POST", path: "/v1/workspace/reset" };
    case "clearSample":
      // Resolved by the provider through `WorkspaceClient.clearSample`, since
      // the response is not a read model.
      throw new Error("clearSample is handled by the provider");
    case "importSource":
      return {
        method: "POST",
        path: "/v1/sources/import",
        body: {
          kind: command.kind,
          label: command.label,
          format: command.format,
          content: command.content
        }
      };
    case "runAnalysis":
      return { method: "POST", path: "/v1/analysis/run" };
    case "reviewDraft":
      return { method: "POST", path: `/v1/drafts/${encodeURIComponent(command.id)}/review` };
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
    case "sendApproval":
      return { method: "POST", path: `/v1/approvals/${encodeURIComponent(command.id)}/send` };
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

async function finishAuth(response: Response): Promise<SessionInfo> {
  const payload = await parse(response);
  if (isFailure(payload)) {
    throw new ApiError(payload.error.message, payload.error.code, response.status, payload.error.detail);
  }
  if (!response.ok || !payload || typeof payload !== "object" || !("user" in payload)) {
    throw new ApiError(`The sign-in request failed (HTTP ${response.status}).`, "E_STATE", response.status);
  }
  return payload as SessionInfo;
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
      credentials: "include",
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
      if (isFailure(payload)) {
        throw new ApiError(payload.error.message, payload.error.code, response.status, payload.error.detail);
      }
      throw new ApiError(`Could not load the workspace (HTTP ${response.status}).`, "E_STATE", response.status);
    },

    async session() {
      const response = await request("/v1/auth/session");
      if (response.status === 401) return null;
      const payload = await parse(response);
      if (isFailure(payload)) throw new ApiError(payload.error.message, payload.error.code, response.status);
      if (!response.ok || !payload || typeof payload !== "object" || !("user" in payload)) {
        throw new ApiError(`Could not read the session (HTTP ${response.status}).`, "E_STATE", response.status);
      }
      return payload as SessionInfo;
    },

    async status() {
      const response = await request("/v1/auth/status");
      const payload = await parse(response);
      if (!response.ok || !payload || typeof payload !== "object" || !("signupOpen" in payload)) {
        return { signupOpen: false };
      }
      return { signupOpen: Boolean((payload as { signupOpen: unknown }).signupOpen) };
    },

    async signup(input) {
      const response = await request("/v1/auth/signup", {
        method: "POST",
        body: JSON.stringify(input)
      });
      return finishAuth(response);
    },

    async signin(input) {
      const response = await request("/v1/auth/signin", {
        method: "POST",
        body: JSON.stringify(input)
      });
      return finishAuth(response);
    },

    async signout() {
      await request("/v1/auth/signout", { method: "POST" });
    },

    async clearSample() {
      const response = await request("/v1/workspace/clear-sample", { method: "POST" });
      const payload = await parse(response);
      if (isFailure(payload)) {
        throw new ApiError(payload.error.message, payload.error.code, response.status);
      }
      if (!response.ok) {
        throw new ApiError(`Could not clear the sample (HTTP ${response.status}).`, "E_STATE", response.status);
      }
    },

    async ingestKeys() {
      const response = await request("/v1/ingest-keys");
      const payload = await parse(response);
      if (!response.ok || !payload || typeof payload !== "object" || !("keys" in payload)) {
        return [];
      }
      return (payload as { keys: IngestKeyInfo[] }).keys;
    },

    async createIngestKey(label: string) {
      const response = await request("/v1/ingest-keys", {
        method: "POST",
        body: JSON.stringify({ label })
      });
      const payload = await parse(response);
      if (isFailure(payload)) {
        throw new ApiError(payload.error.message, payload.error.code, response.status);
      }
      return payload as IngestKeyInfo & { key: string };
    },

    async revokeIngestKey(id: string) {
      await request(`/v1/ingest-keys/${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    run,

    subscribe(onRevision) {
      if (typeof EventSource === "undefined") return () => {};
      const source = new EventSource(`${prefix}/v1/events`, { withCredentials: true });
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
