import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { Button, ErrorState, LoadingState } from "@fleqi/ui";
import type { WorkspaceError, WorkspaceView } from "@fleqi/workspace/contract";
import { AuthScreen } from "../auth";
import { ImportSourceForm } from "../components/import-source";
import {
  ApiError,
  createHttpClient,
  type SessionInfo,
  type WorkspaceClient,
  type WorkspaceCommand
} from "./client";

/**
 * Data seam for the SPA. The provider resolves the session first, then loads
 * the versioned read model for that session's workspace and re-renders it after
 * every accepted command; screens never own product state and never type a
 * business number.
 *
 * Three gates are rendered instead of the workspace:
 *   - anonymous: sign in / create the first account
 *   - empty:     the real workspace has no data yet; loading the labelled
 *                sample is an explicit, labelled action, never automatic
 *   - fatal:     the API did not answer; the message is shown, not hidden
 *
 * `initialView` / `client` exist so screen tests can render a captured read
 * model and script command outcomes. Production always uses the HTTP client.
 */

export type Commands = {
  run(command: WorkspaceCommand): Promise<boolean>;
  pending: WorkspaceCommand["type"] | null;
  error: WorkspaceError | null;
  clearError(): void;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
};

type Gate = "loading" | "anonymous" | "empty" | "ready" | "fatal";

const WorkspaceContext = createContext<WorkspaceView | null>(null);
const CommandsContext = createContext<Commands | null>(null);

export function WorkspaceProvider({
  client,
  initialView,
  children
}: {
  client?: WorkspaceClient;
  initialView?: WorkspaceView;
  children: ReactNode;
}) {
  const api = useMemo(() => client ?? createHttpClient(), [client]);
  const [view, setView] = useState<WorkspaceView | null>(initialView ?? null);
  const [gate, setGate] = useState<Gate>(initialView ? "ready" : "loading");
  const [fatal, setFatal] = useState<string | null>(null);
  const [emptyName, setEmptyName] = useState<string | null>(null);
  const [signupOpen, setSignupOpen] = useState(false);
  const [error, setError] = useState<WorkspaceError | null>(null);
  const [pending, setPending] = useState<WorkspaceCommand["type"] | null>(null);
  const revision = useRef(initialView?.revision ?? 0);
  const hydrated = useRef(initialView !== undefined);

  const enter = useCallback((next: WorkspaceView) => {
    revision.current = next.revision;
    setView(next);
    setFatal(null);
    setGate("ready");
  }, []);

  const refresh = useCallback(async () => {
    try {
      if (api.session) {
        const session = await api.session();
        if (!session) {
          setView(null);
          setGate("anonymous");
          if (api.status) setSignupOpen((await api.status()).signupOpen);
          return;
        }
      }
      enter(await api.initial());
    } catch (cause) {
      if (cause instanceof ApiError) {
        if (cause.code === "E_UNAUTHORIZED") {
          setView(null);
          setGate("anonymous");
          if (api.status) setSignupOpen((await api.status().catch(() => ({ signupOpen: false }))).signupOpen);
          return;
        }
        if (cause.status === 409) {
          setEmptyName(typeof cause.detail?.["name"] === "string" ? cause.detail["name"] : null);
          setGate("empty");
          return;
        }
        setFatal(cause.message);
        setGate("fatal");
        return;
      }
      setFatal(cause instanceof Error ? cause.message : "The API did not respond.");
      setGate("fatal");
    }
  }, [api, enter]);

  useEffect(() => {
    if (!hydrated.current) void refresh();
  }, [refresh]);

  useEffect(() => {
    if (gate !== "ready") return;
    return api.subscribe((next) => {
      if (next > revision.current) void refresh();
    });
  }, [api, gate, refresh]);

  const run = useCallback(
    async (command: WorkspaceCommand) => {
      setPending(command.type);
      setError(null);
      try {
        if (command.type === "clearSample") {
          if (!api.clearSample) {
            setError({ code: "E_STATE", message: "This client cannot clear the sample." });
            return false;
          }
          await api.clearSample();
          // The empty workspace has no read model: re-resolve the gate.
          await refresh();
          return true;
        }
        const outcome = await api.run(command);
        if (outcome.ok) {
          enter(outcome.view);
          return true;
        }
        setError(outcome.error);
        return false;
      } catch (cause) {
        setError({
          code: cause instanceof ApiError ? cause.code : "E_STATE",
          message: cause instanceof Error ? cause.message : "The command could not be sent."
        });
        return false;
      } finally {
        setPending(null);
      }
    },
    [api, enter, refresh]
  );

  const signOut = useCallback(async () => {
    await api.signout?.();
    setView(null);
    setGate("anonymous");
    if (api.status) setSignupOpen((await api.status().catch(() => ({ signupOpen: false }))).signupOpen);
  }, [api]);

  const commands = useMemo<Commands>(
    () => ({ run, pending, error, clearError: () => setError(null), refresh, signOut }),
    [run, pending, error, refresh, signOut]
  );

  if (gate === "anonymous" && api.signin && api.signup) {
    return (
      <AuthScreen
        client={api}
        signupOpen={signupOpen}
        onSignedIn={(_session: SessionInfo) => {
          void refresh();
        }}
      />
    );
  }

  if (gate === "empty") {
    return (
      <main className="fq-auth">
        <div className="fq-auth__panel">
          <span className="fq-auth__brand">fleqi.</span>
          <p className="fq-eyebrow">Workspace</p>
          <h1 className="fq-display">{emptyName ?? "Your workspace"}</h1>
          <p className="fq-lede">
            This workspace is real and empty. Connect a source when ingestion ships, or explore the product with the
            labelled sample below.
          </p>
          <p className="fq-form-note">
            The sample is simulated data (Kestrel, a fictional company). Every screen keeps the Simulated header
            while it is loaded.
          </p>
          <div className="fq-row">
            <Button
              variant="primary"
              disabled={pending !== null}
              onClick={async () => {
                const loaded = await run({ type: "loadSample" });
                if (!loaded) return;
              }}
            >
              {pending === "loadSample" ? "Loading…" : "Load the labelled sample"}
            </Button>
            <Button variant="ghost" onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
          {error ? (
            <p className="fq-form-note" role="alert">
              {error.message}
            </p>
          ) : null}
          <p className="fq-eyebrow" style={{ margin: 0 }}>
            Or import real rows
          </p>
          <ImportSourceForm run={run} pending={pending} error={error} />
        </div>
      </main>
    );
  }

  if (!view) {
    if (gate === "fatal") {
      return (
        <div style={{ padding: 32 }}>
          <ErrorState what="the workspace" onRetry={() => void refresh()} />
          <p className="fq-small" role="alert">
            {fatal}
          </p>
        </div>
      );
    }
    return (
      <div style={{ padding: 32 }}>
        <LoadingState what="the workspace" />
      </div>
    );
  }

  return (
    <WorkspaceContext.Provider value={view}>
      <CommandsContext.Provider value={commands}>{children}</CommandsContext.Provider>
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceView {
  const view = useContext(WorkspaceContext);
  if (!view) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return view;
}

export function useCommands(): Commands {
  const commands = useContext(CommandsContext);
  if (!commands) throw new Error("useCommands must be used inside WorkspaceProvider");
  return commands;
}
