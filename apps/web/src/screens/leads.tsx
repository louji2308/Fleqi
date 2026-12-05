import { useState } from "react";
import { Badge, Button, Callout, Card, DataTable, DefinitionList, Drawer } from "@fleqi/ui";
import { Sim } from "../components/sim";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";
import { formatNumber } from "../lib/format";

/**
 * SC-06 Leads (BT-5). The immutable assignment receipt precedes any draft;
 * only treatment leads are listed, and the holdout is checked in aggregate.
 */
export function LeadsScreen() {
  const workspace = useWorkspace();
  const assignment = workspace.assignment;
  const [holdoutOpen, setHoldoutOpen] = useState(false);

  return (
    <Screen
      title="Leads"
      lede="The split already exists before any draft. Only eligible treatment accounts reach the writer."
      actions={<Badge tone="ok">Experiment assigned</Badge>}
    >
      <Card
        title="Assignment"
        subtitle={`Allocated ${assignment.allocatedAt} • immutable receipt ${assignment.receiptId}`}
      >
        <DataTable caption="Assigned totals by arm">
          <thead>
            <tr>
              <th scope="col">Arm</th>
              <th scope="col">Assigned</th>
            </tr>
          </thead>
          <tbody>
            {assignment.arms.map((arm) => (
              <tr key={arm.arm}>
                <td>{arm.arm}</td>
                <td>
                  <Sim>{formatNumber(arm.assigned)}</Sim>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        <p className="fq-small">
          Every randomly assigned account stays in its original arm, even if its email is cancelled. Repeated
          execution reads this same split.
        </p>
      </Card>

      <Card title="Treatment lead" subtitle="Holdout identities are never listed here.">
        <DefinitionList
          items={[
            { term: "Alias", detail: assignment.treatmentLead.alias },
            { term: "Tier", detail: assignment.treatmentLead.tier },
            { term: "Reason", detail: assignment.treatmentLead.reason }
          ]}
        />
        <div className="fq-row" style={{ marginTop: 12 }}>
          <Button onClick={() => setHoldoutOpen(true)}>Check untouched holdout</Button>
          <a className="fq-btn" href="#/approvals">
            Open drafts and approvals
          </a>
        </div>
      </Card>

      <Drawer open={holdoutOpen} title="Holdout check (aggregate only)" onClose={() => setHoldoutOpen(false)}>
        <div className="fq-stack">
          <DefinitionList
            items={[
              { term: "Messages", detail: formatNumber(assignment.holdoutCheck.messages) },
              { term: "Tasks", detail: formatNumber(assignment.holdoutCheck.tasks) }
            ]}
          />
          <Callout>{assignment.holdoutCheck.note}</Callout>
          <p className="fq-small">
            No drill-through, search, export or task path returns a holdout identity; the single logged owner
            lookup is not part of this sample.
          </p>
        </div>
      </Drawer>
    </Screen>
  );
}
