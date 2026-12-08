import { useState } from "react";
import { Badge, Button, Callout, Card } from "@fleqi/ui";
import type { FactRow } from "@fleqi/workspace/contract";
import { Screen } from "../components/screen";
import { useCommands, useWorkspace } from "../data/workspace";

function statusTone(status: FactRow["status"]) {
  if (status === "confirmed") return "ok" as const;
  if (status === "rejected") return "danger" as const;
  return "warn" as const;
}

/**
 * SC-03 Knowledge / Check 1 (BT-2). Confirm what Fleqi believes before any
 * diagnosis: fact → source excerpt → trust → mapping, with Confirm/Edit/Reject
 * and "Freeze baseline and run diagnosis" only when every fact is decided and
 * at least one is confirmed (the server enforces the same rule).
 */
export function KnowledgeScreen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();
  const facts = workspace.facts;
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const frozen = workspace.workspace.baselineFrozen;
  const canFreeze = workspace.capabilities.canFreezeBaseline;
  const decided = facts.every((fact) => fact.status !== "proposed");

  const saveEdit = async (id: string) => {
    const ok = await run({ type: "editFact", id, statement: draft });
    if (ok) setEditing(null);
  };

  return (
    <Screen title="Knowledge" lede="Confirm what Fleqi believes before the diagnosis runs.">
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
              {fact.status !== "proposed" && (
                <span className="fq-small">
                  {fact.status === "confirmed" ? "Confirmed" : "Rejected"} by Priya (sample) at{" "}
                  <time dateTime={fact.updatedAt}>{fact.updatedAt}</time>
                </span>
              )}
              {fact.receiptId && <span className="fq-small fq-mono">receipt {fact.receiptId.slice(0, 13)}…</span>}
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
                  <Button
                    variant="primary"
                    disabled={pending !== null || draft.trim().length < 10}
                    onClick={() => void saveEdit(fact.id)}
                  >
                    {pending === "editFact" ? "Saving…" : "Save edit"}
                  </Button>
                  <Button onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <div className="fq-row">
                <Button
                  variant="primary"
                  disabled={pending !== null || fact.status === "confirmed"}
                  onClick={() => void run({ type: "decideFact", id: fact.id, decision: "confirmed" })}
                >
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
                <Button
                  disabled={pending !== null || fact.status === "rejected"}
                  onClick={() => void run({ type: "decideFact", id: fact.id, decision: "rejected" })}
                >
                  Reject
                </Button>
              </div>
            )}
          </div>
        </Card>
      ))}

      <Card title="Baseline">
        {!canFreeze && !frozen && (
          <Callout tone="warn">
            {decided
              ? "At least one fact must be confirmed before the baseline can be frozen."
              : "Every fact must be confirmed or rejected before the baseline can be frozen."}
          </Callout>
        )}
        {frozen && (
          <Callout tone="ok">
            Baseline frozen at {workspace.workspace.baselineFrozenAt} with{" "}
            {facts.filter((fact) => fact.status === "confirmed").length} confirmed fact(s).{" "}
            <a href="#/findings">Open the diagnosis</a>.
          </Callout>
        )}
        {error && (
          <div style={{ marginTop: 12 }}>
            <Callout tone="danger">{error.message}</Callout>
          </div>
        )}
        <div className="fq-row" style={{ marginTop: 12 }}>
          <Button
            variant="primary"
            disabled={!canFreeze || pending !== null}
            onClick={() => void run({ type: "freezeBaseline" })}
          >
            {pending === "freezeBaseline" ? "Freezing…" : "Freeze baseline and run diagnosis"}
          </Button>
        </div>
      </Card>
    </Screen>
  );
}
