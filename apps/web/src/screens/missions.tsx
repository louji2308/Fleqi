import { useState } from "react";
import { Badge, Button, Callout, Card, DefinitionList, Drawer, EmptyState } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useCommands, useWorkspace } from "../data/workspace";
import { formatPercent } from "../lib/format";

/**
 * SC-05 Missions / Check 2 (BT-4). Show the trace fields, then the proposed
 * contract. Confirm locks the contract; Decline records why and leaves drafts
 * empty. Agents activity is a drawer here, never a separate tab.
 */
export function MissionsScreen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();
  const mission = workspace.mission;
  const status = mission.status;
  const [why, setWhy] = useState("");
  const [activity, setActivity] = useState(false);

  const badge =
    status === "none"
      ? { tone: "info" as const, label: "No mission" }
      : status === "proposed"
        ? { tone: "warn" as const, label: "Waiting on you" }
        : status === "declined"
          ? { tone: "danger" as const, label: "Declined" }
          : status === "running"
            ? { tone: "info" as const, label: "Running" }
            : status === "closed"
              ? { tone: "ok" as const, label: "Closed" }
              : { tone: "ok" as const, label: "Locked" };

  return (
    <Screen
      title="Mission"
      lede="Review the goal, evidence, forecast and proposed contract. Nothing runs until you confirm."
      actions={<Badge tone={badge.tone}>{badge.label}</Badge>}
    >
      <Card title="Mission trace" subtitle="Each field opens the underlying receipt.">
        <DefinitionList
          items={[
            { term: "Desired outcome", detail: mission.goal || "No mission yet." },
            { term: "Code trigger", detail: <span className="fq-mono">{mission.trigger || "—"}</span> },
            { term: "Allowed tool", detail: mission.tool || "—" },
            { term: "Arguments (redacted)", detail: <span className="fq-mono">{mission.toolArgs || "—"}</span> },
            { term: "Tool result", detail: <span className="fq-mono">{mission.toolResult || "—"}</span> },
            { term: "Why this nudge", detail: mission.reason || "Nothing has been proposed yet." }
          ]}
        />
        {mission.id ? (
          <div className="fq-row" style={{ marginTop: 12 }}>
            <Button onClick={() => setActivity(true)}>Mission activity</Button>
          </div>
        ) : null}
      </Card>

      <Card title="Proposed contract">
        {status === "none" ? (
          <EmptyState
            title="No mission proposed"
            hint="A mission is proposed once a finding and a confirmed baseline exist."
          />
        ) : (
          <>
            <DefinitionList
              items={[
                { term: "Segment", detail: mission.segment },
                { term: "Metric / window", detail: `${mission.metric} • ${mission.window}` },
                { term: "Forecast lift", detail: formatPercent(mission.forecastLift) },
                { term: "Detectable lift", detail: formatPercent(mission.detectableLift) },
                { term: "Comparison", detail: mission.comparison }
              ]}
            />
        {(status === "confirmed" || status === "running" || status === "closed") && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="ok">
              Mission confirmed. Inputs are pinned and cannot change after confirmation. The split is{" "}
              {workspace.assignment.arms.map((arm) => `${arm.assigned} ${arm.arm}`).join(" • ")}.{" "}
              <a href="#/leads">Open leads</a>.
            </Callout>
          </div>
        )}
        {status === "declined" && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="danger">
              Mission declined{mission.declineReason ? `: “${mission.declineReason}”` : "."} No drafts were
              created.
            </Callout>
          </div>
        )}
        {status === "proposed" && (
          <div className="fq-stack" style={{ marginTop: 12 }}>
            {!workspace.workspace.baselineFrozen && (
              <Callout tone="warn">
                The fact baseline is not frozen yet. <a href="#/knowledge">Finish the fact review</a> before
                confirming this mission.
              </Callout>
            )}
            <label className="fq-small" htmlFor="decline-why">
              If you decline, record why (required)
            </label>
            <textarea
              id="decline-why"
              rows={2}
              value={why}
              onChange={(event) => setWhy(event.target.value)}
              style={{ padding: 8, borderRadius: 6, border: "1px solid var(--fq-border)" }}
            />
            <div className="fq-row">
              <Button
                variant="primary"
                disabled={pending !== null || !workspace.capabilities.canConfirmMission}
                onClick={() => void run({ type: "confirmMission" })}
              >
                {pending === "confirmMission" ? "Confirming…" : "Confirm mission"}
              </Button>
              <Button
                disabled={pending !== null || why.trim().length === 0 || !workspace.capabilities.canDeclineMission}
                onClick={() => void run({ type: "declineMission", reason: why })}
              >
                {pending === "declineMission" ? "Declining…" : "Decline"}
              </Button>
            </div>
          </div>
        )}
        {error && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="danger">{error.message}</Callout>
          </div>
        )}
          </>
        )}
      </Card>

      <Drawer open={activity} title="Mission activity" onClose={() => setActivity(false)}>
        <DefinitionList
          items={[
            { term: "Run", detail: <span className="fq-mono">{workspace.finding.runId}</span> },
            { term: "Agent", detail: "conversion_orchestrator" },
            { term: "Step 1", detail: "Read diagnosis receipt (query q-activation-v1)" },
            { term: "Step 2", detail: `Call ${mission.tool} • ${mission.toolResult}` },
            { term: "Step 3", detail: "Record brain decision receipt and propose the contract" },
            { term: "Stop reason", detail: "completed (no autonomous send, no nested agent)" }
          ]}
        />
      </Drawer>
    </Screen>
  );
}
