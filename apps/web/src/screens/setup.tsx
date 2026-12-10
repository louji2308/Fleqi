import { Badge, Button, Callout, Card, DataTable } from "@fleqi/ui";
import { Sim } from "../components/sim";
import { Screen } from "../components/screen";
import { ImportSourceForm } from "../components/import-source";
import { useCommands, useWorkspace } from "../data/workspace";
import { formatNumber, formatPercent } from "../lib/format";

/**
 * SC-02 Setup (BT-1). Show the real source rows with their provenance, the
 * frozen as-of time, the weakest source and its match rate.
 *
 * A live workspace can import CSV/JSON rows here. A sample workspace shows the
 * labelled Kestrel fixture instead and offers to leave the simulation; real
 * imports are refused while sample rows exist so the two never mix.
 */
export function SetupScreen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();

  const weakest = workspace.sources.find((source) => source.weakest) ?? workspace.sources[0];
  const belowGate = weakest ? weakest.matchRate < workspace.matchGate : false;
  const isSample = workspace.mode === "sample";

  return (
    <Screen
      title="Setup"
      lede={
        isSample
          ? "These sample records connect signups, usage and later payments."
          : "These source records came from your connected tools and imports."
      }
    >
      {workspace.sources.length > 0 ? (
        <Card
          title="Workspace sources"
          subtitle={`${isSample ? "Frozen" : "Data"} as-of ${workspace.workspace.asOf}. Every import stores the payload hash it came from.`}
          actions={
            <a className="fq-btn" href="#/knowledge">
              Review extracted facts
            </a>
          }
        >
          <div className="fq-stack">
            <DataTable caption="Loaded sources with row counts and match rates">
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
                      {isSample ? <Sim>{formatNumber(source.rows)}</Sim> : formatNumber(source.rows)}
                    </td>
                    <td>
                      {isSample ? <Sim>{formatPercent(source.matchRate)}</Sim> : formatPercent(source.matchRate)}
                    </td>
                    <td>{source.asOf}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            {weakest ? (
              belowGate ? (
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
              )
            ) : null}
            {error && <Callout tone="danger">{error.message}</Callout>}
            <div className="fq-row">
              <a className="fq-btn fq-btn--primary" href="#/knowledge">
                Review extracted facts
              </a>
              {isSample ? (
                <Button
                  variant="danger"
                  disabled={pending !== null || !workspace.capabilities.canReset}
                  onClick={() => void run({ type: "resetWorkspace" })}
                >
                  {pending === "resetWorkspace" ? "Resetting…" : "Reset workspace"}
                </Button>
              ) : null}
            </div>
            <p className="fq-small">
              {isSample
                ? "Reset deletes the sample rows and reseeds the same versioned fixture. The revision advances, so every receipt from the previous run stays traceable to its own revision."
                : "Imported rows are deduplicated by external id. A re-import updates the same records and records the new payload hash."}
            </p>
          </div>
        </Card>
      ) : null}

      <Card
        title={isSample ? "Leave the sample" : "Import a source"}
        subtitle={
          isSample
            ? "Real rows are never mixed into the labelled sample. Clearing it removes only synthetic rows and returns an empty live workspace."
            : "CSV text or JSON rows for CRM accounts, product usage or billing invoices."
        }
      >
        <div className="fq-stack">
          {isSample ? (
            <>
              <Callout tone="sim">
                This workspace is the Kestrel sample: every number is simulated and labelled. Clearing it
                deletes only that synthetic data.
              </Callout>
              <Button
                variant="danger"
                disabled={pending !== null}
                onClick={() => void run({ type: "clearSample" })}
              >
                {pending === "clearSample" ? "Clearing…" : "Clear sample and start a real workspace"}
              </Button>
              {error ? <Callout tone="danger">{error.message}</Callout> : null}
            </>
          ) : (
            <ImportSourceForm run={run} pending={pending} error={error} />
          )}
        </div>
      </Card>
    </Screen>
  );
}
