import { useState } from "react";
import { Badge, Button, Callout, Card, DataTable, MetricValue } from "@fleqi/ui";
import { Sim } from "../components/sim";
import type { QueryReceipt } from "../data/fixture";
import { ReceiptDrawer } from "../components/receipt-drawer";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";
import { formatNumber, formatPercent } from "../lib/format";

/**
 * SC-10 Results (BT-8/9). Both assigned arms, integrity checks, the estimate
 * with its interval and label, and the separately observed post-touch count.
 */
export function ResultsScreen() {
  const workspace = useWorkspace();
  const results = workspace.results;
  const [receipt, setReceipt] = useState<QueryReceipt | null>(null);
  const [howOpen, setHowOpen] = useState(false);

  const estimate = results.estimate;
  const spansZero = estimate.low <= 0 && estimate.high >= 0;
  const comparisonValid = results.integrity.every((row) => row.result === "pass");

  return (
    <Screen
      title="Results"
      lede="Same mission, closed window. The estimate is shown in accounts with its interval and label."
      actions={<Badge tone="warn">{results.status}</Badge>}
    >
      <Card title="Two assigned arms" subtitle={`Window ${results.window}. Every assigned account stays in its original arm.`}>
        {comparisonValid ? (
          <DataTable caption="Assigned and paid counts by arm with paid rate">
            <thead>
              <tr>
                <th scope="col">Arm</th>
                <th scope="col">Assigned</th>
                <th scope="col">Paid</th>
                <th scope="col">Paid rate</th>
              </tr>
            </thead>
            <tbody>
              {results.arms.map((arm) => (
                <tr key={arm.arm}>
                  <td>{arm.arm}</td>
                  <td>
                    <Sim>{formatNumber(arm.assigned)}</Sim>
                  </td>
                  <td>
                    <Sim>{formatNumber(arm.paid)}</Sim>
                  </td>
                  <td>
                    <Sim>{formatPercent(arm.paid / arm.assigned)}</Sim>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        ) : (
          <Callout tone="danger">Comparison invalid: an integrity check failed. See below.</Callout>
        )}
      </Card>

      <Card title="Integrity checks">
        <DataTable caption="Split, holdout and guardrail checks">
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Result</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {results.integrity.map((row) => (
              <tr key={row.check}>
                <td>{row.check}</td>
                <td>
                  <Badge tone={row.result === "pass" ? "ok" : "danger"}>{row.result}</Badge>
                </td>
                <td>{row.detail}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </Card>

      <Card title="Estimated extra paid accounts">
        <div className="fq-grid-2">
          <MetricValue
            label="Estimated extra paid accounts"
            value={estimate.value > 0 ? `+${estimate.value}` : String(estimate.value)}
            unit="accounts"
            simulated
            onOpenReceipt={() => setReceipt(results.receipt)}
          />
          <MetricValue
            label="95% interval"
            value={`${estimate.low} … +${estimate.high}`}
            unit="accounts"
            simulated
            onOpenReceipt={() => setReceipt({ ...results.receipt, subject: "95% interval for the estimate" })}
          />
        </div>
        <div className="fq-row" style={{ marginTop: 12 }}>
          <Badge tone="warn">{estimate.label}</Badge>
          <Badge tone="ok">Guardrails: {estimate.guardrails}</Badge>
          <Badge tone="neutral">Retention: {estimate.retention}</Badge>
        </div>
        <p className="fq-small" style={{ marginTop: 10 }}>
          {estimate.forecastComparison}
        </p>
        {spansZero && (
          <Callout tone="warn">The sample is compatible with no gain: the interval spans zero.</Callout>
        )}
        <p className="fq-small">{estimate.method}</p>
        <div className="fq-row" style={{ marginTop: 12 }}>
          <Button onClick={() => setHowOpen(true)}>How we count</Button>
          <a className="fq-btn" href="#/missions">
            Open mission trace
          </a>
        </div>
      </Card>

      <Card title="Paid after a touch • observed">
        <MetricValue
          label="Paid after a touch"
          value={formatNumber(results.postTouchObserved)}
          simulated
          onOpenReceipt={() =>
            setReceipt({ ...results.receipt, subject: "Observed purchases after a touch", queryId: "q-post-touch-v1" })
          }
        />
        <p className="fq-small" style={{ marginTop: 8 }}>
          Observed only. It can include purchases that would have happened anyway and is never added to the
          estimated extra paid accounts.
        </p>
      </Card>

      <ReceiptDrawer receipt={receipt} onClose={() => setReceipt(null)} />

      {howOpen && (
        <div className="fq-card" style={{ borderStyle: "dashed" }}>
          <h2 className="fq-card__title">How we count</h2>
          <p>
            Every randomly assigned account stays in its original group, even if its email was cancelled. We
            compare paid rates in the two arms and scale the difference to 800 assigned accounts. The interval
            is a 95% Wald interval on that difference.
          </p>
          <p className="fq-small">
            Query <span className="fq-mono">{results.queryId}</span> • metric version {results.metricVersion} •
            source as-of {results.receipt.sourceAsOf}
          </p>
          <div className="fq-row">
            <Button onClick={() => setReceipt(results.receipt)}>Open query receipt</Button>
            <Button onClick={() => setHowOpen(false)}>Close</Button>
          </div>
        </div>
      )}
    </Screen>
  );
}
