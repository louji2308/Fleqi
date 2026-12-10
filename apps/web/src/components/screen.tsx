import { SimulatedHeader } from "@fleqi/ui";
import type { ReactNode } from "react";
import { useWorkspace } from "../data/workspace";

/**
 * Shared screen frame: the persistent Simulated header (rendering contract,
 * INV-29) only while the workspace is the labelled sample, plus the editorial
 * page title. A live workspace carries no Simulated claim; its provenance is
 * the source rows and receipts. The frozen as-of clock and workspace revision
 * live in the permanent navigation rail.
 */
export function Screen({
  title,
  lede,
  actions,
  children
}: {
  title: string;
  lede?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const workspace = useWorkspace();
  return (
    <div className="fq-screen">
      {workspace.simulated ? <SimulatedHeader /> : null}
      <header className="fq-screen__head">
        <div className="fq-screen__titleblock">
          <h1 className="fq-h1">{title}</h1>
          {lede && <p className="fq-lede">{lede}</p>}
        </div>
        {actions && <div className="fq-screen__actions">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
