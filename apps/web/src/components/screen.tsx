import { SimulatedHeader } from "@fleqi/ui";
import type { ReactNode } from "react";
import { useWorkspace } from "../data/workspace";

/**
 * Shared screen frame: the persistent Simulated header (rendering contract,
 * INV-29) plus the visible as-of clock the fixture is frozen at (SD-02).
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
    <div className="fq-stack">
      <SimulatedHeader />
      <div className="fq-row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <div>
          <h1 className="fq-h1">{title}</h1>
          {lede && <p className="fq-lede">{lede}</p>}
        </div>
        <div className="fq-row">
          <span className="fq-small">
            Frozen as-of <time dateTime={workspace.workspace.asOf}>{workspace.workspace.asOf.replace("T", " ").replace(".000Z", " UTC")}</time>
          </span>
          {actions}
        </div>
      </div>
      {children}
    </div>
  );
}
