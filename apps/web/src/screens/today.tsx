import { Badge, Card, DefinitionList } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";

/**
 * SC-01 Today (BT-0/9). Problem statement before controls, the founder's
 * decision, and the evidence index opened at the close of the demo.
 */
export function TodayScreen() {
  const workspace = useWorkspace();
  const mission = workspace.mission;

  return (
    <Screen title="Today" lede="Where do new trial teams stall? Kestrel is a fictional AI startup.">
      <section className="fq-hero" aria-labelledby="today-decision">
        <p className="fq-eyebrow">01 / THE FOUNDER&apos;S DECISION</p>
        <h2 className="fq-display" id="today-decision">
          Find the stall.
          <br />
          Choose the nudge.
        </h2>
        <p className="fq-hero__body">
          Priya decides which stalled trial team to nudge first. Fleqi helps AI-startup founders find where
          trial teams stall and choose a follow-up worth testing.
        </p>
        <div className="fq-row">
          <a className="fq-btn fq-btn--primary" href="#/setup">
            Open sample workspace
          </a>
          <a className="fq-btn" href="#/findings">
            See the diagnosis
          </a>
        </div>
      </section>

      <div className="fq-grid-2">
        <Card
          title="Mission"
          actions={<Badge tone={mission.status === "proposed" ? "warn" : mission.status === "declined" ? "danger" : "ok"}>{mission.status}</Badge>}
        >
          <p style={{ marginTop: 0 }}>{mission.goal || "No mission has been proposed yet."}</p>
          <p className="fq-small">
            {mission.status === "proposed"
              ? "The contract is waiting on the fact review and the mission."
              : `Revision ${workspace.revision} · segment ${workspace.assignment.arms.reduce((n, arm) => n + arm.assigned, 0)} accounts assigned.`}
          </p>
          <div className="fq-row">
            <a className="fq-btn" href="#/knowledge">
              Review facts
            </a>
            <a className="fq-btn" href="#/missions">
              Review mission
            </a>
          </div>
        </Card>

        <Card title="Review evidence" subtitle="Provenance, cost, limits and entry cards tied to this revision.">
          <DefinitionList
            items={[
              {
                term: "Provenance",
                detail: `Fixture ${workspace.manifest.fixtureId} · sample site · frozen as-of ${workspace.manifest.asOf} · revision ${workspace.revision}`
              },
              { term: "Contract", detail: `View ${workspace.viewVersion} · domain ${workspace.domainContractVersion}` },
              { term: "Cost", detail: "Unknown for this sample revision (no run cost recorded here)." },
              {
                term: "Limits",
                detail: `Ask mode · send caps ${workspace.settings.policy.find((row) => row.name === "Send cap (7 days)")?.value ?? "—"} / ${workspace.settings.policy.find((row) => row.name === "Send cap (30 days)")?.value ?? "—"} · approval expiry ${workspace.settings.policy.find((row) => row.name === "Approval expiry")?.value ?? "—"} · simulated data only.`
              },
              { term: "Entry", detail: "Unknown (entry provenance is not yet verified)." }
            ]}
          />
        </Card>
      </div>
    </Screen>
  );
}
