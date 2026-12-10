import { useState } from "react";
import { Badge, Button, Callout, Card, DataTable, DefinitionList, Drawer } from "@fleqi/ui";
import type { PolicyRow } from "@fleqi/workspace/contract";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";

/**
 * SC-09 Settings (BT-4/7). Ask mode with plan, presence and worker state, and a
 * read-only policy panel. No selectable Autopilot control is ever rendered.
 */
export function SettingsScreen() {
  const workspace = useWorkspace();
  const settings = workspace.settings;
  const [receipt, setReceipt] = useState<PolicyRow | null>(null);

  return (
    <Screen
      title="Settings"
      lede="Current plan and trigger source are explicit. Safety policy is read-only here."
      actions={<Badge tone="info">Ask mode</Badge>}
    >
      <Card title="Run mode" subtitle="Ask mode: every external action needs an authorised person.">
        <DefinitionList
          items={[
            { term: "Plan", detail: settings.plan },
            { term: "Last presence", detail: settings.lastPresence },
            { term: "Worker event", detail: settings.workerEvent },
            { term: "Safety receipt", detail: <span className="fq-mono">{settings.safetyReceipt}</span> }
          ]}
        />
        <div style={{ marginTop: 12 }}>
          <Callout>
            Autonomy cannot be raised from this screen. Raising it needs the Owner, a fresh sign-in and notice
            to approvers; always-ask items never auto-send.
          </Callout>
        </div>
      </Card>

      <Card title="Policy (read-only)" subtitle="Each row links to its configuration receipt.">
        <DataTable caption="Read-only safety policy rows">
          <thead>
            <tr>
              <th scope="col">Policy</th>
              <th scope="col">Value</th>
              <th scope="col">Receipt</th>
            </tr>
          </thead>
          <tbody>
            {settings.policy.map((row) => (
              <tr key={row.receipt}>
                <td>{row.name}</td>
                <td>{row.value}</td>
                <td>
                  <Button variant="link" onClick={() => setReceipt(row)}>
                    Open receipt
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </Card>

      <Drawer open={receipt !== null} title="Configuration receipt" onClose={() => setReceipt(null)}>
        {receipt && (
          <div className="fq-stack">
            {workspace.simulated && <Badge tone="sim">Simulated</Badge>}
            <DefinitionList
              items={[
                { term: "Receipt", detail: <span className="fq-mono">{receipt.receipt}</span> },
                { term: "Policy", detail: receipt.name },
                { term: "Value", detail: receipt.value },
                { term: "Source", detail: "Sample configuration receipt (fixture SD-02-kestrel-v1)." }
              ]}
            />
          </div>
        )}
      </Drawer>
    </Screen>
  );
}
