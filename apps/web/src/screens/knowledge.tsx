import { useState } from "react";
import { Badge, Button, Callout, Card } from "@fleqi/ui";
import type { FactRow } from "../data/fixture";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";

function statusTone(status: FactRow["status"]) {
  if (status === "confirmed") return "ok" as const;
  if (status === "rejected") return "danger" as const;
  return "warn" as const;
}

/**
 * SC-03 Knowledge / Check 1 (BT-2). Confirm what Fleqi believes before any
 * diagnosis: fact → source excerpt → trust → mapping, with Confirm/Edit/Reject
 * and "Freeze baseline and run diagnosis" only when the required fact is confirmed.
 */
export function KnowledgeScreen() {
  const workspace = useWorkspace();
  const [facts, setFacts] = useState<FactRow[]>(workspace.facts);
  const [confirmed, setConfirmed] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [frozen, setFrozen] = useState(false);

  const required = facts.find((fact) => fact.id === "fact-activation");
  const canFreeze = required?.status === "confirmed" && !frozen;

  const confirm = (id: string) => {
    setFacts((rows) => rows.map((row) => (row.id === id ? { ...row, status: "confirmed" } : row)));
    setConfirmed((map) => ({ ...map, [id]: new Date().toISOString() }));
  };
  const reject = (id: string) => {
    setFacts((rows) => rows.map((row) => (row.id === id ? { ...row, status: "rejected" } : row)));
  };
  const saveEdit = (id: string) => {
    setFacts((rows) => rows.map((row) => (row.id === id ? { ...row, statement: draft, status: "proposed" } : row)));
    setEditing(null);
  };

  return (
    <Screen title="Knowledge • Check 1" lede="Confirm what Fleqi believes before the diagnosis runs.">
      {facts.map((fact) => (
        <Card
          key={fact.id}
          title={fact.statement}
          subtitle={`Source: ${fact.sourceLabel}`}
          actions={<Badge tone={statusTone(fact.status)}>{fact.status}</Badge>}
        >
          <div className="fq-stack">
            <blockquote
              style={{
                margin: 0,
                padding: "10px 14px",
                borderLeft: "4px solid var(--fq-border-strong)",
                background: "var(--fq-surface)"
              }}
            >
              “{fact.excerpt}”
            </blockquote>
            <div className="fq-row">
              <Badge tone={fact.trust === "verified source" ? "ok" : fact.trust === "rejected source" ? "danger" : "warn"}>
                {fact.trust}
              </Badge>
              {confirmed[fact.id] && (
                <span className="fq-small">
                  Confirmed by Priya (sample) at <time dateTime={confirmed[fact.id]}>{confirmed[fact.id]}</time>
                </span>
              )}
            </div>
            <dl className="fq-dl">
              <dt>Activation field</dt>
              <dd>{fact.mapping.activation}</dd>
              <dt>Paid field</dt>
              <dd>{fact.mapping.paid}</dd>
              <dt>Metric version</dt>
              <dd>{fact.mapping.version}</dd>
            </dl>
            {editing === fact.id ? (
              <div className="fq-stack">
                <label htmlFor={`edit-${fact.id}`} className="fq-small">
                  Edit the confirmed statement (the source excerpt does not change)
                </label>
                <textarea
                  id={`edit-${fact.id}`}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={3}
                  style={{ padding: 8, borderRadius: 6, border: "1px solid var(--fq-border)" }}
                />
                <div className="fq-row">
                  <Button variant="primary" onClick={() => saveEdit(fact.id)}>
                    Save edit
                  </Button>
                  <Button onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <div className="fq-row">
                <Button variant="primary" onClick={() => confirm(fact.id)} disabled={fact.status === "confirmed"}>
                  Confirm
                </Button>
                <Button
                  onClick={() => {
                    setEditing(fact.id);
                    setDraft(fact.statement);
                  }}
                >
                  Edit
                </Button>
                <Button onClick={() => reject(fact.id)} disabled={fact.status === "rejected"}>
                  Reject
                </Button>
              </div>
            )}
          </div>
        </Card>
      ))}

      <Card title="Baseline">
        {!canFreeze && !frozen && (
          <Callout tone="warn">The activation fact must be confirmed before the baseline can be frozen.</Callout>
        )}
        {frozen && (
          <Callout tone="ok">
            Baseline frozen with {facts.filter((fact) => fact.status === "confirmed").length} confirmed fact(s).{" "}
            <a href="#/findings">Open the diagnosis</a>.
          </Callout>
        )}
        <div className="fq-row" style={{ marginTop: 12 }}>
          <Button variant="primary" disabled={!canFreeze} onClick={() => setFrozen(true)}>
            Freeze baseline and run diagnosis
          </Button>
        </div>
      </Card>
    </Screen>
  );
}
