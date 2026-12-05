import { Card, DefinitionList, EmptyState } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";

/**
 * SC-01 Today (BT-0/9). Problem card before controls, the founder's decision,
 * and the evidence index opened at the close of the demo.
 */
export function TodayScreen() {
  const workspace = useWorkspace();
  return (
    <Screen title="Today" lede="Where do new trial teams stall? Kestrel • fictional AI startup.">
      <Card title="The founder’s decision" subtitle="Priya decides which stalled trial team to nudge first.">
        <p style={{ marginTop: 0 }}>
          Fleqi helps AI-startup founders find where trial teams stall and choose a follow-up worth testing.
        </p>
        <a className="fq-btn fq-btn--primary" href="#/setup">
          Open sample workspace
        </a>
      </Card>

      <Card title="Mission">
        <EmptyState
          title="No mission yet"
          hint="Open the sample workspace, confirm what Fleqi believes, then run the diagnosis."
        />
      </Card>

      <Card title="Review evidence" subtitle="Provenance, cost, limits and entry cards tied to this revision.">
        <DefinitionList
          items={[
            {
              term: "Provenance",
              detail: `Fixture ${workspace.manifest.fixtureId} • sample site • frozen as-of ${workspace.manifest.asOf}`
            },
            { term: "Cost", detail: "Unknown for this sample revision (no run cost recorded here)." },
            {
              term: "Limits",
              detail: "Ask mode • 200 messages / 24 h sandbox cap • approval expiry 15 min • simulated data only."
            },
            { term: "Entry", detail: "Unknown (entry provenance is not yet verified)." }
          ]}
        />
      </Card>
    </Screen>
  );
}
