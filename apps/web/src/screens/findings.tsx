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
      <Card
        title={finding.title}
        subtitle={`Stalled step: ${finding.stalledStep} • Window ${finding.window}`}
        actions={
          <a className="fq-btn fq-btn--primary" href="#/missions">
            Inspect proposed mission
          </a>
        }
      >
        <div className="fq-grid-2">
          <MetricValue
            label="Eligible trials"
            value={formatNumber(finding.eligible)}
            simulated
            onOpenReceipt={() => setReceipt(finding.receipt)}
          />
          <MetricValue
            label="Activated"
            value={formatNumber(finding.completed)}
            simulated
            onOpenReceipt={() => setReceipt({ ...rateReceipt, subject: "Activated trials (numerator)" })}
          />
          <MetricValue
            label="Activation rate"
            value={formatPercent(rate)}
            simulated
            onOpenReceipt={() => setReceipt(rateReceipt)}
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
