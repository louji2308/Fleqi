import { SimulatedBadge } from "@fleqi/ui";
import type { ReactNode } from "react";

/** A sample value with its per-value Simulated badge (rendering contract, INV-29). */
export function Sim({ children }: { children: ReactNode }) {
  return (
    <span>
      {children} <SimulatedBadge />
    </span>
  );
}
