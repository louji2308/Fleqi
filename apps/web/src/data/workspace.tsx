import { createContext, useContext, type ReactNode } from "react";
import { kestrelFixture, type WorkspaceFixture } from "./fixture";

/**
 * Data seam for the SPA. Today it serves the versioned sample fixture; a later
 * phase implements the same interface over the API client (`hc`) without the
 * screens changing. No server package is imported at runtime (ARCH §4.5).
 */
export type WorkspaceSource = {
  getWorkspace(): WorkspaceFixture;
};

export const sampleSource: WorkspaceSource = {
  getWorkspace: () => kestrelFixture
};

const WorkspaceContext = createContext<WorkspaceSource>(sampleSource);

export function WorkspaceProvider({
  source = sampleSource,
  children
}: {
  source?: WorkspaceSource;
  children: ReactNode;
}) {
  return <WorkspaceContext.Provider value={source}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceFixture {
  return useContext(WorkspaceContext).getWorkspace();
}
