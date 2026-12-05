import { useState } from "react";
import { Badge, Button, Callout, Card, DefinitionList, Drawer } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";
import { formatPercent } from "../lib/format";

/**
 * SC-05 Missions / Check 2 (BT-4). Show the trace fields, then the proposed
 * contract. Confirm locks the contract; Decline records why and leaves drafts
 * empty. Agents activity is a drawer here, never a separate tab.
 */
export function MissionsScreen() {
  const workspace = useWorkspace();
  const mission = workspace.mission;
  const [status, setStatus] = useState<"proposed" | "confirmed" | "declined">(mission.status);
  const [why, setWhy] = useState("");
  const [activity, setActivity] = useState(false);

  return (
    <Screen
      title="Missions • Check 2"
      lede="Review the goal, evidence, forecast and proposed contract. Nothing runs until you confirm."
      actions={<Badge tone={status === "confirmed" ? "ok" : status === "declined" ? "danger" : "warn"}>{status === "proposed" ? "Waiting on you" : status === "confirmed" ? "Locked" : "Declined"}</Badge>}
    >
      <Card title="Mission trace" subtitle="Each field opens the underlying receipt.">
        <DefinitionList
          items={[
            { term: "Desired outcome", detail: mission.goal },
            { term: "Code trigger", detail: <span className="fq-mono">{mission.trigger}</span> },
            { term: "Allowed tool", detail: mission.tool },
            { term: "Arguments (redacted)", detail: <span className="fq-mono">{mission.toolArgs}</span> },
            { term: "Tool result", detail: <span className="fq-mono">{mission.toolResult}</span> },
            { term: "Why this nudge", detail: mission.reason }
          ]}
        />
        <div className="fq-row" style={{ marginTop: 12 }}>
          <Button onClick={() => setActivity(true)}>Mission activity</Button>
        </div>
      </Card>

      <Card title="Proposed contract">
        <DefinitionList
          items={[
            { term: "Segment", detail: mission.segment },
            { term: "Metric / window", detail: `${mission.metric} • ${mission.window}` },
            { term: "Forecast lift", detail: formatPercent(mission.forecastLift) },
            { term: "Detectable lift", detail: formatPercent(mission.detectableLift) },
            { term: "Comparison", detail: mission.comparison }
          ]}
        />
        {status === "confirmed" && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="ok">
              Mission confirmed. Inputs are pinned and cannot change after Check 2. Eligible leads and drafts
              proceed under the frozen contract.
            </Callout>
          </div>
        )}
        {status === "declined" && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="danger">
              Mission declined{why ? `: “${why}”` : "."} No drafts were created.
            </Callout>
          </div>
        )}
        {status === "proposed" && (
          <div className="fq-stack" style={{ marginTop: 12 }}>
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
              <Button variant="primary" onClick={() => setStatus("confirmed")}>
                Confirm mission
              </Button>
              <Button disabled={why.trim().length === 0} onClick={() => setStatus("declined")}>
                Decline
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Drawer open={activity} title="Mission activity" onClose={() => setActivity(false)}>
        <DefinitionList
          items={[
            { term: "Run", detail: <span className="fq-mono">{workspace.finding.runId}</span> },
            { term: "Agent", detail: "conversion_orchestrator" },
            { term: "Step 1", detail: "Read diagnosis receipt (query q-activation-v1)" },
            { term: "Step 2", detail: "Call tool_0001 • read-only usage summary • ok, 12 rows, 41 ms" },
            { term: "Step 3", detail: "Record brain decision receipt and propose the contract" },
            { term: "Stop reason", detail: "completed (no autonomous send, no nested agent)" }
          ]}
        />
      </Drawer>
    </Screen>
  );
}
