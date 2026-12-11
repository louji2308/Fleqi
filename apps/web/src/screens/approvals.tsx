import { Badge, Button, Callout, Card, DataTable, DefinitionList, EmptyState } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useCommands, useWorkspace } from "../data/workspace";

function decisionTone(decision: "pass" | "revise" | "block") {
  if (decision === "pass") return "ok" as const;
  if (decision === "block") return "danger" as const;
  return "warn" as const;
}

/**
 * SC-07 Approvals / draft inspection (BT-6). Exact content, claim ledger,
 * current verdict, the presenter-only revision diff and the fresh verdict.
 * "Review exact email" is offered only after a Pass.
 */
export function ApprovalsScreen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();
  const draft = workspace.drafts[0];
  const revision = draft?.revision;
  const passed = revision?.freshVerdict.decision === "pass";

  if (!draft) {
    return (
      <Screen title="Draft review" lede="A revised render returns for independent review.">
        <Card title="No draft yet">
          <EmptyState
            title="The writer has not produced a draft"
            hint="Confirm the mission first. The writer only runs against the treatment arm of a confirmed mission."
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen
      title="Draft review"
      lede="A revised render returns for independent review. No standalone Critic desk exists."
      actions={<Badge tone={passed ? "ok" : "warn"}>{passed ? "Passed" : "Revise"}</Badge>}
    >
      <div className="fq-grid-2">
        <Card
          title="Draft to treatment recipient"
          subtitle={`Recipient alias ${draft.recipientAlias} • treatment arm only • receipt ${draft.receiptId}`}
        >
          <div className="fq-doc">
            <p className="fq-doc__meta">Subject</p>
            <p className="fq-doc__subject">{draft.subject}</p>
            <p className="fq-doc__body">{draft.body}</p>
            <p className="fq-doc__footer">Footer / {draft.footer}</p>
          </div>
        </Card>

        <Card title="Claim ledger" subtitle="Every claim in the draft resolves to its evidence and query.">
          <DataTable caption="Claims with their evidence and query IDs">
            <thead>
              <tr>
                <th scope="col">Claim</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {draft.claimLedger.map((row) => (
                <tr key={row.claim}>
                  <td>{row.claim}</td>
                  <td>
                    {row.evidence} {workspace.simulated && <Badge tone="sim">Simulated</Badge>}
                    <div className="fq-mono">{row.queryId}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </Card>
      </div>

      <Card
        title="Current verdict"
        actions={<Badge tone={decisionTone(draft.verdict.decision)}>{draft.verdict.decision}</Badge>}
      >
        <DefinitionList
          items={[
            { term: "Rule", detail: <span className="fq-mono">{draft.verdict.rule ?? "—"}</span> },
            { term: "Offending phrase", detail: draft.verdict.offending ? `“${draft.verdict.offending}”` : "—" },
            { term: "Source excerpt", detail: draft.verdict.excerpt },
            { term: "Reviewed at", detail: draft.verdict.reviewedAt },
            {
              term: "Independence",
              detail:
                "Independent Critic • separate prompt and restricted evidence access. Writer reasoning and earlier drafts are unavailable to the reviewer."
            }
          ]}
        />
        {!workspace.simulated && draft.verdict.decision !== "pass" && workspace.approvals.length === 0 ? (
          <div className="fq-row" style={{ marginTop: 12 }}>
            <Button
              variant="primary"
              disabled={pending !== null}
              onClick={() => void run({ type: "reviewDraft", id: draft.id })}
            >
              {pending === "reviewDraft" ? "Reviewing…" : "Run the Critic"}
            </Button>
            <span className="fq-small">One independent model call; a Pass queues the approval.</span>
          </div>
        ) : null}
        {!workspace.simulated && draft.verdict.decision === "pass" && workspace.approvals.length > 0 ? (
          <div className="fq-row" style={{ marginTop: 12 }}>
            <a className="fq-btn fq-btn--primary" href="#/check3">
              Review exact email
            </a>
          </div>
        ) : null}
        {error ? <Callout tone="danger">{error.message}</Callout> : null}
      </Card>

      {revision && (
        <Card title="Revision diff (presenter view)" subtitle="Visible in the demo view only; the reviewer saw the current draft alone.">
          <div className="fq-stack">
            <div className="fq-callout fq-callout--danger">
              <strong>−</strong> {revision.before}
            </div>
            <div className="fq-callout fq-callout--ok">
              <strong>+</strong> {revision.after}
            </div>
          </div>
        </Card>
      )}

      {revision && (
        <Card
          title="Fresh verdict on corrected text"
          actions={<Badge tone={decisionTone(revision.freshVerdict.decision)}>{revision.freshVerdict.decision}</Badge>}
        >
          <DefinitionList
            items={[
              { term: "Rule", detail: <span className="fq-mono">{revision.freshVerdict.rule ?? "—"}</span> },
              { term: "Source excerpt", detail: revision.freshVerdict.excerpt },
              { term: "Reviewed at", detail: revision.freshVerdict.reviewedAt }
            ]}
          />
          <div className="fq-row" style={{ marginTop: 12 }}>
            {passed ? (
              <a className="fq-btn fq-btn--primary" href="#/check3">
                Review exact email
              </a>
            ) : (
              <Callout tone="warn">
                The exact email cannot be reviewed until the fresh verdict is a Pass. A repeated Revise at the
                bound shows “Blocked • revision limit reached”.
              </Callout>
            )}
          </div>
        </Card>
      )}
    </Screen>
  );
}
