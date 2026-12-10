import { useState } from "react";
import { Badge, Callout, Card, MetricValue } from "@fleqi/ui";
import type { QueryReceipt } from "@fleqi/workspace/contract";
import { ReceiptDrawer } from "../components/receipt-drawer";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";
import { formatNumber, formatPercent } from "../lib/format";

/**
 * SC-04 Findings (BT-3). Stalled step, eligible denominator, completions,
 * window, rate and the query receipt beside each value.
 *
 * Layout follows frame 04: the finding and its one number are the page's
 * figure (title at display size, rate at 112 px), with the supporting counts
 * underneath. Every value still opens its receipt and carries its badge.
 */
export function FindingsScreen() {
  const workspace = useWorkspace();
  const finding = workspace.finding;
  const [receipt, setReceipt] = useState<QueryReceipt | null>(null);
  const rate = finding.completed / finding.eligible;
  const rateReceipt: QueryReceipt = {
    ...finding.receipt,
    queryId: "q-activation-rate-v1",
    subject: "Activation rate = completions / eligible trials",
    numerator: finding.completed,
    denominator: finding.eligible
  };

  return (
    <Screen
      title="Findings"
      lede="The diagnosis opens here once the facts are confirmed. No second diagnostic is run from this screen."
      actions={<Badge tone="info">Diagnosis receipt attached</Badge>}
    >
      <section className="fq-figure fq-figure--metric" aria-labelledby="finding-title">
        <div className="fq-figure__row">
          <div>
            <p className="fq-eyebrow">01 / THE DIAGNOSIS</p>
            <h2 className="fq-display" id="finding-title">
              {finding.title}
            </h2>
            <MetricValue
              label="Activation rate"
              value={formatPercent(rate)}
              simulated={workspace.simulated}
              onOpenReceipt={() => setReceipt(rateReceipt)}
            />
          </div>
          <div className="fq-figure__side">
            <p className="fq-eyebrow">STALLED STEP / WINDOW</p>
            <p className="fq-h2" style={{ marginBottom: 16 }}>
              {finding.stalledStep}
            </p>
            <p className="fq-small fq-mono" style={{ marginBottom: 16 }}>
              {finding.window}
            </p>
            <a className="fq-btn fq-btn--primary" href="#/missions">
              Inspect proposed mission
            </a>
          </div>
        </div>
      </section>

      <Card title="Metric inputs" subtitle="Every count below is read from rows; the receipt resolves the arithmetic.">
        <div className="fq-grid-3">
          <MetricValue
            label="Eligible trials"
            value={formatNumber(finding.eligible)}
            simulated={workspace.simulated}
            onOpenReceipt={() => setReceipt(finding.receipt)}
          />
          <MetricValue
            label="Activated"
            value={formatNumber(finding.completed)}
            simulated={workspace.simulated}
            onOpenReceipt={() => setReceipt({ ...rateReceipt, subject: "Activated trials (numerator)" })}
          />
          <MetricValue
            label="Metric version"
            value={finding.metricVersion}
            simulated={false}
            receiptAvailable={false}
          />
        </div>
        <div className="fq-row" style={{ marginTop: 14 }}>
          <span className="fq-small fq-mono">{finding.queryId}</span>
          <span className="fq-small">run {finding.runId}</span>
        </div>
        {workspace.sources.some((source) => source.matchRate < workspace.matchGate) && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="danger">
              A source mapping is below the match gate. <a href="#/setup">Return to Setup</a> to fix it.
            </Callout>
          </div>
        )}
      </Card>
      <ReceiptDrawer receipt={receipt} onClose={() => setReceipt(null)} />
    </Screen>
  );
}
