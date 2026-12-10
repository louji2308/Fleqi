import { useState } from "react";
import { Badge, Button, Callout, Card, ConfirmSheet, DefinitionList, EmptyState } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useCommands, useWorkspace } from "../data/workspace";

/**
 * SC-08 Approvals / Check 3 (BT-7). Signed-in exact-content review, the
 * binding confirm sheet, Queued → Undo → Revoked, a second separately
 * authorised intent and the provider receipt. Acceptance and inbox delivery
 * stay separate claims.
 *
 * Every button here calls the server; the rendered state is the state the
 * store reports after the command.
 */
export function Check3Screen() {
  const workspace = useWorkspace();
  const { run, pending, error } = useCommands();
  const approval = workspace.approvals[0];
  const [hashShown, setHashShown] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  if (!approval) {
    return (
      <Screen title="Approve the exact email" lede="Signed-in review of the exact email.">
        <Card title="No approval is queued">
          <EmptyState
            title="There is nothing to approve"
            hint="Confirm the mission first. A queued draft produces an approval bound to its exact text."
          />
        </Card>
      </Screen>
    );
  }

  const state = approval.state;
  const canApprove = state === "queued" && workspace.capabilities.canApprove;
  const canUndo = state === "queued" && workspace.capabilities.canUndo;
  const canSecond = state === "revoked" && workspace.capabilities.canSecondIntent;

  const stateBadge =
    state === "approved"
      ? { tone: "ok" as const, label: "Approved" }
      : state === "sent"
        ? { tone: "info" as const, label: workspace.simulated ? "Sent (simulated)" : "Sent" }
        : state === "revoked"
          ? { tone: "danger" as const, label: "Revoked" }
          : state === "expired"
            ? { tone: "danger" as const, label: "Expired" }
            : { tone: "warn" as const, label: "Queued" };

  return (
    <Screen
      title="Approve the exact email"
      lede="Signed-in review with a second factor. This page shows the exact email and binds the approval to it."
      actions={<Badge tone="info">Founder • aal2 verified</Badge>}
    >
      <Card title="Exact email under review" subtitle={`Sender: ${approval.sender}`}>
        <DefinitionList
          items={[
            { term: "Recipient alias", detail: approval.recipientAlias },
            { term: "Subject", detail: approval.subject },
            { term: "Send window", detail: approval.sendWindow },
            { term: "Footer", detail: approval.footer }
          ]}
        />
        <div className="fq-doc" style={{ marginTop: 16 }}>
          <p className="fq-doc__meta">MIME-rendered body / exact text from approval record</p>
          <p className="fq-doc__body">{approval.body}</p>
        </div>
        <div className="fq-row">
          <Button onClick={() => setHashShown((shown) => !shown)}>
            {hashShown ? "Hide full binding hash" : "Show full binding hash"}
          </Button>
          {hashShown && <span className="fq-mono">{approval.bindingHash}</span>}
        </div>
        <p className="fq-small">
          The hash binds the canonical MIME (without the Date header), the recipients and the offer terms.
          Any edit creates a new render, re-runs the Critic and invalidates this approval.
        </p>
      </Card>

      <Card title="First intent" actions={<Badge tone={stateBadge.tone}>{stateBadge.label}</Badge>}>
        {canApprove ? (
          <div className="fq-stack">
            <Callout>
              Queued for {approval.recipientAlias}. Nothing has been picked up yet, so it can still be undone.
            </Callout>
            <div className="fq-row">
              <Button variant="primary" disabled={pending !== null} onClick={() => setSheetOpen(true)}>
                Confirm this exact email
              </Button>
            </div>
          </div>
        ) : state === "approved" ? (
          <div className="fq-stack">
            <Callout tone="ok">
              Approved and bound to the exact email. The sender will only use this intent inside the send window
              and the per-contact caps.
            </Callout>
            {workspace.simulated ? (
              <a className="fq-btn fq-btn--primary" href="#/results">
                Run the window
              </a>
            ) : (
              <div className="fq-row">
                <Button
                  variant="primary"
                  disabled={pending !== null}
                  onClick={() => void run({ type: "sendApproval", id: approval.id })}
                >
                  {pending === "sendApproval" ? "Delivering…" : "Deliver this exact email"}
                </Button>
                <span className="fq-small">
                  Dry run unless the deployment sets the live send gate; a dry run archives the exact MIME and
                  marks nothing as sent.
                </span>
              </div>
            )}
          </div>
        ) : state === "sent" ? (
          <Callout tone="neutral">
            {workspace.simulated
              ? "Sent to the treatment arm only. The message is simulated; provider acceptance is not an inbox receipt."
              : "Sent to the treatment arm only. Provider acceptance is not an inbox receipt."}
          </Callout>
        ) : state === "revoked" ? (
          <div className="fq-stack">
            <Callout tone="danger">
              Revoked • nothing sent. Intent {approval.undoReceipt?.intentId ?? "—"} was cancelled before pickup
              at {approval.undoReceipt?.at ?? "—"}.
            </Callout>
          </div>
        ) : (
          <Callout tone="danger">
            The approval window expired at {approval.expiresAt}. Review the email again to create a fresh
            approval.
          </Callout>
        )}
      </Card>

      {canUndo && (
        <Card title="Undo">
          <p>Undo is available until the sender picks the intent up. Revoking does not send anything.</p>
          <Button
            variant="danger"
            disabled={pending !== null}
            onClick={() => void run({ type: "undo", id: approval.id })}
          >
            {pending === "undo" ? "Revoking…" : "Undo this queued intent"}
          </Button>
        </Card>
      )}

      <Card
        title="Second intent (separately reviewed)"
        actions={
          <Badge tone={approval.secondIntent ? "ok" : state === "revoked" ? "warn" : "neutral"}>
            {approval.secondIntent ? "Provider accepted" : state === "revoked" ? "Awaiting review" : "Not available"}
          </Badge>
        }
      >
        {approval.secondIntent ? (
          <div className="fq-stack">
            <DefinitionList
              items={[
                { term: "Intent", detail: approval.secondIntent.intentId },
                { term: "State", detail: approval.secondIntent.state },
                { term: "Provider status", detail: approval.secondIntent.providerReceipt.status },
                {
                  term: "Provider message ID",
                  detail: <span className="fq-mono">{approval.secondIntent.providerReceipt.providerMessageId}</span>
                },
                { term: "Delivery", detail: "Delivery unconfirmed: a provider acceptance is not an inbox receipt." }
              ]}
            />
            <Callout tone="warn">
              Provider accepted is not delivery. The test-inbox receipt is separate evidence and is not claimed
              here.
            </Callout>
          </div>
        ) : canSecond ? (
          <div className="fq-stack">
            <p>
              A cancellation must never look like a send. This second intent went through its own review before
              it could be queued.
            </p>
            <Button
              variant="primary"
              disabled={pending !== null}
              onClick={() => void run({ type: "secondIntent", id: approval.id })}
            >
              {pending === "secondIntent" ? "Authorising…" : "Authorise the second intact intent"}
            </Button>
          </div>
        ) : (
          <p className="fq-small">
            A second intent becomes available only after the first queued intent is undone. It is a separate
            review, never a reuse of the first approval.
          </p>
        )}
      </Card>

      {error && (
        <Callout tone="danger">
          {error.message}
          {error.detail && Object.keys(error.detail).length > 0 && (
            <div className="fq-small fq-mono">{JSON.stringify(error.detail)}</div>
          )}
        </Callout>
      )}

      <ConfirmSheet
        open={sheetOpen}
        title="Confirm this exact email"
        confirmLabel="Confirm send"
        destructive
        confirmDisabled={pending !== null}
        onConfirm={() => {
          setSheetOpen(false);
          void run({ type: "approve", id: approval.id });
        }}
        onCancel={() => setSheetOpen(false)}
      >
        <DefinitionList
          items={[
            { term: "Recipient", detail: approval.recipientAlias },
            { term: "Expires", detail: approval.expiresAt },
            { term: "Binding hash", detail: <span className="fq-mono">{approval.bindingHash}</span> }
          ]}
        />
        <p>This approval covers the exact text and recipient shown. It is bound per ARCH §10.</p>
      </ConfirmSheet>
    </Screen>
  );
}
