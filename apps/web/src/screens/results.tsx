import { useState } from "react";
import { Badge, Button, Callout, Card, DataTable, EmptyState, MetricValue } from "@fleqi/ui";
import { Sim } from "../components/sim";
import type { QueryReceipt } from "@fleqi/workspace/contract";
import { ReceiptDrawer } from "../components/receipt-drawer";
import { Screen } from "../components/screen";
import { useCommands, useWorkspace } from "../data/workspace";
import { formatNumber, formatPercent } from "../lib/format";

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/**
 * SC-10 Results (BT-8/9). Both assigned arms, integrity checks, the estimate
 * with its interval and label, and the separately observed post-touch count.
 *
 * When the current mission is confirmed but no window has run yet, this is
 * where the founder runs the simulated send/measure window. Real sends are
 * disabled everywhere else.
 */
export function ResultsScreen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();
  const results = workspace.results;
  const [receipt, setReceipt] = useState<QueryReceipt | null>(null);
  const [howOpen, setHowOpen] = useState(false);

  if (!results.hasResults) {
    return (
      <Screen
        title="Results"
        lede="The estimate appears only after an assigned mission closes its window."
        actions={<Badge tone="neutral">{results.status}</Badge>}
      >
        <Card title="No closed window yet">
          <EmptyState
            title="Nothing has been measured yet"
            hint={
              workspace.simulated
                ? "Confirm the mission, approve the exact email, then run the simulated window here."
                : "The estimate appears once a window closes and its replies and payments are measured."
            }
          />
          {error && (
            <div style={{ marginTop: 12 }}>
              <Callout tone="danger">{error.message}</Callout>
            </div>
          )}
          {workspace.simulated ? (
            <>
              <div className="fq-row" style={{ marginTop: 12 }}>
                <Button
                  variant="primary"
                  disabled={pending !== null || !workspace.capabilities.canAdvance}
                  onClick={() => void run({ type: "advanceMission" })}
                >
                  {pending === "advanceMission" ? "Running…" : "Run the window (simulated)"}
                </Button>
                <a className="fq-btn" href="#/check3">
                  Review the exact email first
                </a>
              </div>
              <p className="fq-small" style={{ marginTop: 8 }}>
                This step sends only to the treatment arm, records touches below the per-contact caps, and
                closes the window. Everything it produces is simulated and labelled.
              </p>
            </>
          ) : (
            <Callout tone="warn">
              No completed window yet. A live window needs a configured sender and an inbound channel; replies that
              arrive are listed under Leads and suppress a contact before any send.
            </Callout>
          )}
        </Card>
      </Screen>
    );
  }

  const estimate = results.estimate;
  const spansZero = estimate.low <= 0 && estimate.high >= 0;
  const comparisonValid = results.integrity.every((row) => row.result === "pass");
  const canRunWindow = workspace.simulated && workspace.capabilities.canAdvance;
  const openEstimate = () => setReceipt(results.receipt);
  const openInterval = () =>
    setReceipt(results.receipt ? { ...results.receipt, subject: "95% interval for the estimate" } : null);

  return (
    <Screen
      title="Results"
      lede="Same mission, closed window. The estimate is shown in accounts with its interval and label."
      actions={<Badge tone="warn">{results.status}</Badge>}
    >
      <section className="fq-figure" aria-label="Estimate">
        <div className="fq-figure__row">
          <div>
            <p className="fq-eyebrow">PRIOR CLOSED WINDOW / {results.window}</p>
            <MetricValue
              label="Estimated extra paid accounts"
              value={signed(estimate.value)}
              unit="accounts"
              simulated={workspace.simulated}
              receiptAvailable={results.receipt !== null}
              onOpenReceipt={openEstimate}
            />
          </div>
          <div className="fq-figure__side">
            <MetricValue
              label="95% interval"
              value={`${signed(estimate.low)} → ${signed(estimate.high)}`}
              unit="accounts"
              simulated={workspace.simulated}
              receiptAvailable={results.receipt !== null}
              onOpenReceipt={openInterval}
            />
            <p className="fq-small" style={{ marginTop: 8 }}>
              {spansZero ? "Zero sits inside the interval." : "Zero sits outside the interval."}
            </p>
          </div>
        </div>
        <div className="fq-figure__badges">
          <Badge tone={spansZero ? "warn" : "ok"}>{estimate.label}</Badge>
          <Badge tone="ok">Guardrails: {estimate.guardrails}</Badge>
          <Badge tone="neutral">Retention: {estimate.retention}</Badge>
        </div>
      </section>

      {canRunWindow && (
        <Card
          title="The current mission is ready to measure"
          subtitle="The numbers below are the last closed window. Running this window replaces them with the current mission."
        >
          {error && (
            <div style={{ marginBottom: 12 }}>
              <Callout tone="danger">{error.message}</Callout>
            </div>
          )}
          <div className="fq-row">
            <Button
              variant="primary"
              disabled={pending !== null}
              onClick={() => void run({ type: "advanceMission" })}
            >
              {pending === "advanceMission" ? "Running…" : "Run the window (simulated)"}
            </Button>
            <a className="fq-btn" href="#/check3">
              Review the exact email first
            </a>
          </div>
          <p className="fq-small" style={{ marginTop: 8 }}>
            Sends only to this mission's treatment arm, records touches below the per-contact caps, and closes
            the window. Everything it produces is simulated and labelled.
          </p>
        </Card>
      )}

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
                    {workspace.simulated ? <Sim>{formatNumber(arm.assigned)}</Sim> : formatNumber(arm.assigned)}
                  </td>
                  <td>
                    {workspace.simulated ? <Sim>{formatNumber(arm.paid)}</Sim> : formatNumber(arm.paid)}
                  </td>
                  <td>
                    {workspace.simulated ? (
                      <Sim>{formatPercent(arm.assigned === 0 ? 0 : arm.paid / arm.assigned)}</Sim>
                    ) : (
                      formatPercent(arm.assigned === 0 ? 0 : arm.paid / arm.assigned)
                    )}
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

      <Card title="Interpretation">
        <p style={{ marginTop: 0 }}>{estimate.forecastComparison}</p>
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
        {error && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="danger">{error.message}</Callout>
          </div>
        )}
      </Card>

      <Card title="Paid after a touch • observed">
        <MetricValue
          label="Paid after a touch"
          value={formatNumber(results.postTouchObserved)}
          simulated={workspace.simulated}
          receiptAvailable={results.receipt !== null}
          onOpenReceipt={() =>
            setReceipt(
              results.receipt
                ? {
                    ...results.receipt,
                    subject: "Observed purchases after a touch",
                    queryId: "q-post-touch-v1",
                    receiptId: results.postTouchReceiptId ?? results.receipt.receiptId
                  }
                : null
            )
          }
        />
        <p className="fq-small" style={{ marginTop: 8 }}>
          Observed only. It can include purchases that would have happened anyway and is never added to the
          estimated extra paid accounts.
        </p>
      </Card>

      <ReceiptDrawer receipt={receipt} onClose={() => setReceipt(null)} />

      {howOpen && results.receipt && (
        <div className="fq-card" style={{ borderStyle: "dashed" }}>
          <h2 className="fq-card__title">How we count</h2>
          <p>
            Every randomly assigned account stays in its original group, even if its email was cancelled. We
            compare paid rates in the two arms and scale the difference to the assigned population. The
            interval is a 95% Wald interval on that difference.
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
