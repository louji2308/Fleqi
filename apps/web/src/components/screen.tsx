import { SimulatedHeader } from "@fleqi/ui";
import type { ReactNode } from "react";

/**
 * Shared screen frame: the persistent Simulated header (rendering contract,
 * INV-29) plus the editorial page title. The frozen as-of clock and workspace
 * revision live in the permanent navigation rail so every screen shows the
 * same provenance without repeating it four times.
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
  return (
    <div className="fq-screen">
      <SimulatedHeader />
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
