import { useState } from "react";
import { Badge, Button, Callout, Card, DataTable, DefinitionList, Drawer, EmptyState } from "@fleqi/ui";
import { Sim } from "../components/sim";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";
import { formatNumber, formatPercent } from "../lib/format";

/**
 * SC-06 Leads (BT-5). The immutable assignment receipt precedes any draft;
 * only treatment leads are listed, and the holdout is checked in aggregate.
 */
export function LeadsScreen() {
  const workspace = useWorkspace();
  const assignment = workspace.assignment;
  const [holdoutOpen, setHoldoutOpen] = useState(false);
  const assigned = assignment.arms.length > 0;

  return (
    <Screen
      title={assigned ? "Leads" : "No experiment"}
      lede="The split already exists before any draft. Only eligible treatment accounts reach the writer."
      actions={<Badge tone={assigned ? "ok" : "warn"}>{assigned ? "Experiment assigned" : "Not assigned yet"}</Badge>}
    >
      {!assigned ? (
        <Card title="Assignment pending">
          <EmptyState
            title="No experiment split yet"
            hint="Confirm the mission first. Confirmation creates the immutable holdout / control / treatment split."
          />
          <div className="fq-row" style={{ marginTop: 12 }}>
            <a className="fq-btn fq-btn--primary" href="#/missions">
              Open the mission
            </a>
          </div>
        </Card>
      ) : (
        <>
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
                      {workspace.simulated ? <Sim>{formatNumber(arm.assigned)}</Sim> : formatNumber(arm.assigned)}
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
                  { term: "Holdout share", detail: formatPercent(assignment.holdoutCheck.holdoutShare) },
                  { term: "Holdout assigned", detail: formatNumber(assignment.holdoutCheck.holdoutAssigned) },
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
        </>
      )}

      <Card
        title="Inbound replies"
        subtitle="Read from the connected mailbox or posted by the reply webhook. Unsubscribe, bounce and complaint replies suppress the contact before any send."
      >
        {workspace.inbox.length === 0 ? (
          <EmptyState
            title="No replies measured yet"
            hint="Replies are matched to an account by sender address and stored once, even if the mailbox is polled again."
          />
        ) : (
          <DataTable caption="Most recent inbound replies">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Kind</th>
                <th scope="col">Received</th>
                <th scope="col">Excerpt</th>
              </tr>
            </thead>
            <tbody>
              {workspace.inbox.map((reply) => (
                <tr key={reply.id}>
                  <td>{reply.account}</td>
                  <td>
                    <Badge
                      tone={
                        reply.kind === "positive"
                          ? "ok"
                          : reply.kind === "neutral"
                            ? "neutral"
                            : reply.kind === "unsubscribe"
                              ? "warn"
                              : "danger"
                      }
                    >
                      {reply.kind}
                    </Badge>
                  </td>
                  <td>{reply.occurredAt.slice(0, 16).replace("T", " ")}</td>
                  <td>
                    {reply.excerpt || "—"}
                    {!reply.linkedToTouch && (
                      <span className="fq-small" style={{ display: "block" }}>
                        No touch to attribute this reply to yet.
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>
    </Screen>
  );
}
