import { useState } from "react";
import { Badge, Callout, Card, DataTable, EmptyState, Button } from "@fleqi/ui";
import { Sim } from "../components/sim";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";
import { formatNumber, formatPercent } from "../lib/format";

/**
 * SC-02 Setup (BT-1). Load the versioned sample records, show CRM/usage/billing
 * rows, the frozen as-of time, the weakest source and its match rate.
 */
export function SetupScreen() {
  const workspace = useWorkspace();
  const [loaded, setLoaded] = useState(false);
  const [emptyNote, setEmptyNote] = useState(false);

  const weakest = workspace.sources.find((source) => source.weakest) ?? workspace.sources[0]!;
  const belowGate = weakest.matchRate < workspace.matchGate;

  return (
    <Screen title="Setup" lede="These sample records connect signups, usage and later payments.">
      <Card
        title="Workspace sources"
        subtitle={`Frozen as-of ${workspace.workspace.asOf}. The fixture is versioned; importing it twice must produce the same counts.`}
        actions={
          loaded ? (
            <a className="fq-btn" href="#/knowledge">
              Review extracted facts
            </a>
          ) : undefined
        }
      >
        {!loaded ? (
          <div className="fq-stack">
            <EmptyState
              title="No sources loaded"
              hint="Load the versioned sample fixture into this empty workspace, or start with an empty workspace and connect your own sources."
            />
            {emptyNote && (
              <Callout>
                No connectors are configured in this sample, so an empty workspace has nothing to import yet.
              </Callout>
            )}
            <div className="fq-row">
              <Button onClick={() => setEmptyNote(true)}>Start from an empty workspace</Button>
              <Button variant="primary" onClick={() => setLoaded(true)}>
                Load sample data
              </Button>
            </div>
          </div>
        ) : (
          <div className="fq-stack">
            <DataTable caption="Loaded sample sources with row counts and match rates">
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Rows</th>
                  <th scope="col">Match rate</th>
                  <th scope="col">As-of</th>
                </tr>
              </thead>
              <tbody>
                {workspace.sources.map((source) => (
                  <tr key={source.id}>
                    <td>
                      {source.label} {source.weakest && <Badge tone="warn">Weakest source</Badge>}
                    </td>
                    <td>
                      <Sim>{formatNumber(source.rows)}</Sim>
                    </td>
                    <td>
                      <Sim>{formatPercent(source.matchRate)}</Sim>
                    </td>
                    <td>{source.asOf}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            {belowGate ? (
              <Callout tone="warn">
                <strong>Match rate below the {formatPercent(workspace.matchGate)} gate</strong> for{" "}
                {weakest.label} ({formatPercent(weakest.matchRate)}). Review the failing mapping before
                continuing.
              </Callout>
            ) : (
              <Callout tone="ok">
                Weakest source {weakest.label} is at {formatPercent(weakest.matchRate)}, above the{" "}
                {formatPercent(workspace.matchGate)} gate. Overall match is limited by this source.
              </Callout>
            )}
            <div className="fq-row">
              <a className="fq-btn fq-btn--primary" href="#/knowledge">
                Review extracted facts
              </a>
              <Button onClick={() => setLoaded(false)}>Reset workspace</Button>
            </div>
          </div>
        )}
      </Card>
    </Screen>
  );
}
