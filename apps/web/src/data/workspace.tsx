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
import { ErrorState, LoadingState } from "@fleqi/ui";
import type { WorkspaceError, WorkspaceView } from "@fleqi/workspace/contract";
import { ApiError, createHttpClient, type WorkspaceClient, type WorkspaceCommand } from "./client";

/**
 * Data seam for the SPA. The provider loads the versioned read model from the
 * product API and re-renders it after every accepted command; screens never
 * own product state and never type a business number.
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
};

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
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<WorkspaceError | null>(null);
  const [pending, setPending] = useState<WorkspaceCommand["type"] | null>(null);
  const revision = useRef(initialView?.revision ?? 0);
  const hydrated = useRef(initialView !== undefined);

  const refresh = useCallback(async () => {
    try {
      const next = await api.initial();
      revision.current = next.revision;
      setView(next);
      setFatal(null);
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : "The API did not respond.";
      setFatal(message);
    }
  }, [api]);

  useEffect(() => {
    if (!hydrated.current) void refresh();
  }, [refresh]);

  useEffect(() => {
    return api.subscribe((next) => {
      if (next > revision.current) void refresh();
    });
  }, [api, refresh]);

  const run = useCallback(
    async (command: WorkspaceCommand) => {
      setPending(command.type);
      setError(null);
      try {
        const outcome = await api.run(command);
        if (outcome.ok) {
          revision.current = outcome.view.revision;
          setView(outcome.view);
          setFatal(null);
          return true;
        }
        setError(outcome.error);
        return false;
      } catch (cause) {
        setError({
          code: "E_STATE",
          message: cause instanceof Error ? cause.message : "The command could not be sent."
        });
        return false;
      } finally {
        setPending(null);
      }
    },
    [api]
  );

  const commands = useMemo<Commands>(
    () => ({ run, pending, error, clearError: () => setError(null), refresh }),
    [run, pending, error, refresh]
  );

  if (!view) {
    if (fatal) {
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
