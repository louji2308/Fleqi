import { Badge, Button, Callout, Card, DefinitionList } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useCommands, useWorkspace } from "../data/workspace";

/**
 * SC-01 Today (BT-0/9). Problem statement before controls, the founder's
 * decision, and the evidence index.
 *
 * Copy is mode-aware: the Kestrel/Priya framing appears only in the labelled
 * sample. A live workspace speaks about the owner's own data and never claims a
 * simulation or a customer it does not have.
 */
export function TodayScreen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();
  const mission = workspace.mission;
  const simulated = workspace.simulated;
  const founder = workspace.workspace.founder;
  const hasMission = mission.id !== "";

  const missionTone =
    mission.status === "proposed"
      ? "warn"
      : mission.status === "declined"
        ? "danger"
        : mission.status === "none"
          ? "info"
          : "ok";

  return (
    <Screen
      title="Today"
      lede={
        simulated
          ? "Where do new trial teams stall? Kestrel is a fictional AI startup."
          : "Where do new trial teams stall? Fleqi reads your connected sources."
      }
    >
      <section className="fq-hero" aria-labelledby="today-decision">
        <p className="fq-eyebrow">01 / THE FOUNDER&apos;S DECISION</p>
        <h2 className="fq-display" id="today-decision">
          Find the stall.
          <br />
          Choose the nudge.
        </h2>
        <p className="fq-hero__body">
          {simulated
            ? "Priya decides which stalled trial team to nudge first. Fleqi helps AI-startup founders find where trial teams stall and choose a follow-up worth testing."
            : `${founder} decides which stalled trial team to nudge first. Fleqi finds where trial teams stall in your own data and proposes a follow-up worth testing.`}
        </p>
        <div className="fq-row">
          <a className="fq-btn fq-btn--primary" href="#/setup">
            {simulated ? "Open sample workspace" : "Connect a source"}
          </a>
          <a className="fq-btn" href="#/findings">
            See the diagnosis
          </a>
        </div>
      </section>

      <div className="fq-grid-2">
        <Card
          title="Mission"
          actions={<Badge tone={missionTone}>{hasMission ? mission.status : "none"}</Badge>}
        >
          <p style={{ marginTop: 0 }}>{mission.goal || "No mission has been proposed yet."}</p>
          <p className="fq-small">
            {mission.status === "proposed"
              ? "The contract is waiting on the fact review and the mission."
              : hasMission
                ? `Revision ${workspace.revision} · segment ${workspace.assignment.arms.reduce((n, arm) => n + arm.assigned, 0)} accounts assigned.`
                : "A mission appears once your sources have produced a finding worth acting on."}
          </p>
          <div className="fq-row">
            <a className="fq-btn" href="#/knowledge">
              Review facts
            </a>
            <a className="fq-btn" href="#/missions">
              Review mission
            </a>
          </div>
          {!simulated && !hasMission ? (
            <div className="fq-stack">
              <div className="fq-row">
                <Button
                  variant="primary"
                  disabled={pending !== null}
                  onClick={() => void run({ type: "runAnalysis" })}
                >
                  {pending === "runAnalysis" ? "Analyzing…" : "Run the analysis"}
                </Button>
                <span className="fq-small">
                  One model call over your imported rows; the spend guard applies.
                </span>
              </div>
              {error ? <Callout tone="danger">{error.message}</Callout> : null}
            </div>
          ) : null}
        </Card>

        <Card title="Review evidence" subtitle="Provenance, cost, limits and entry cards tied to this revision.">
          <DefinitionList
            items={[
              {
                term: "Provenance",
                detail: `Fixture ${workspace.manifest.fixtureId} · ${simulated ? "sample site" : "imported sources"} · ${simulated ? "frozen as-of" : "as-of"} ${workspace.manifest.asOf} · revision ${workspace.revision}`
              },
              { term: "Contract", detail: `View ${workspace.viewVersion} · domain ${workspace.domainContractVersion}` },
              {
                term: "Cost",
                detail: simulated
                  ? "Unknown for this sample revision (no run cost recorded here)."
                  : "Unknown for this revision (no run cost recorded here)."
              },
              {
                term: "Limits",
                detail: `Ask mode · send caps ${workspace.settings.policy.find((row) => row.name === "Send cap (7 days)")?.value ?? "—"} / ${workspace.settings.policy.find((row) => row.name === "Send cap (30 days)")?.value ?? "—"} · approval expiry ${workspace.settings.policy.find((row) => row.name === "Approval expiry")?.value ?? "—"} · ${simulated ? "simulated data only" : "real imported data; no send channel is configured yet"}.`
              },
              { term: "Entry", detail: "Unknown (entry provenance is not yet verified)." }
            ]}
          />
        </Card>
      </div>
    </Screen>
  );
}
