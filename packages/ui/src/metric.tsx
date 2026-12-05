import type { ReactNode } from "react";
import { SimulatedBadge } from "./primitives";

/**
 * A displayed metric: keyboard-focusable value with "Open query receipt".
 *
 * Rendering contract: each displayed metric is focusable and opens its query
 * receipt (query ID, mission/run, source/as-of time, metric version, inputs and
 * numerator/denominator where applicable). Sample values also carry the
 * Simulated badge (INV-29 / SD-04).
 */
export function MetricValue({
  label,
  value,
  unit,
  simulated = false,
  receiptAvailable = true,
  onOpenReceipt
}: {
  label: string;
  value: string;
  unit?: string;
  simulated?: boolean;
  receiptAvailable?: boolean;
  onOpenReceipt?: () => void;
}) {
  const accessibleName = `${label}: ${value}${unit ? ` ${unit}` : ""}. ${
    receiptAvailable ? "Open query receipt" : "Receipt unavailable"
  }`;

  return (
    <div className="fq-metric">
      <span className="fq-metric__label">
        {label} {simulated && <SimulatedBadge />}
      </span>
      {receiptAvailable && onOpenReceipt ? (
        <button
          type="button"
          className="fq-metric__value fq-btn--link"
          style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer" }}
          aria-label={accessibleName}
          onClick={onOpenReceipt}
        >
          {value}
          {unit && <span className="fq-metric__unit">{unit}</span>}
        </button>
      ) : (
        <span className="fq-metric__value">
          {value}
          {unit && <span className="fq-metric__unit">{unit}</span>}
        </span>
      )}
      {receiptAvailable && onOpenReceipt && (
        <button type="button" className="fq-btn--link fq-metric__receipt" onClick={onOpenReceipt}>
          Open query receipt
        </button>
      )}
    </div>
  );
}

export function ValueWithSimulatedBadge({ children, simulated = true }: { children: ReactNode; simulated?: boolean }) {
  return (
    <span>
      {children} {simulated && <SimulatedBadge />}
    </span>
  );
}
