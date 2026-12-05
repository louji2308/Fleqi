import { useState } from "react";
import { Badge, Button, Callout, Card, ConfirmSheet, DefinitionList } from "@fleqi/ui";
import { Screen } from "../components/screen";
import { useWorkspace } from "../data/workspace";

/**
 * SC-08 Approvals / Check 3 (BT-7). Signed-in exact-content review, the
 * binding confirm sheet, Queued → Undo → Revoked, a second separately
 * authorised intent and the provider receipt. Acceptance and inbox delivery
 * stay separate claims.
 */
export function Check3Screen() {
  const workspace = useWorkspace();
  const approval = workspace.approvals[0]!;
  const [hashShown, setHashShown] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [firstIntent, setFirstIntent] = useState<"queued" | "revoked">("queued");
  const [secondIntent, setSecondIntent] = useState<"awaiting" | "approved">("awaiting");

  return (
    <Screen
      title="Approvals • Check 3"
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
        <h3 className="fq-h2" style={{ marginTop: 16 }}>
          MIME-rendered body
        </h3>
        <pre
          style={{
            whiteSpace: "pre-wrap",
            background: "var(--fq-surface)",
            border: "1px solid var(--fq-border)",
            borderRadius: 6,
            padding: 12,
            fontSize: 13
          }}
        >
          {approval.body}
        </pre>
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

      <Card title="First intent" actions={<Badge tone={firstIntent === "queued" ? "warn" : "danger"}>{firstIntent === "queued" ? "Queued" : "Revoked"}</Badge>}>
        {firstIntent === "queued" ? (
          <div className="fq-stack">
            <Callout>
              Queued for {approval.recipientAlias}. Nothing has been picked up yet, so it can still be undone.
            </Callout>
            <div className="fq-row">
              <Button variant="primary" onClick={() => setSheetOpen(true)}>
                Confirm this exact email
              </Button>
            </div>
          </div>
        ) : (
          <div className="fq-stack">
            <Callout tone="danger">
              Revoked • nothing sent. Intent {approval.undoReceipt?.intentId} was cancelled before pickup at{" "}
              {approval.undoReceipt?.at}.
            </Callout>
          </div>
        )}
      </Card>

      {firstIntent === "queued" && (
        <Card title="Undo">
          <p>Undo is available until the sender picks the intent up. Revoking does not send anything.</p>
          <Button variant="danger" onClick={() => setFirstIntent("revoked")}>
            Undo this queued intent
          </Button>
        </Card>
      )}

      <Card
        title="Second intent (separately reviewed)"
        actions={<Badge tone={secondIntent === "approved" ? "ok" : "warn"}>{secondIntent === "approved" ? "Provider accepted" : "Awaiting review"}</Badge>}
      >
        {secondIntent === "awaiting" ? (
          <div className="fq-stack">
            <p>
              A cancellation must never look like a send. This second intent went through its own review before
              it could be queued.
            </p>
            <Button variant="primary" onClick={() => setSecondIntent("approved")}>
              Authorise the second intact intent
            </Button>
          </div>
        ) : (
          <div className="fq-stack">
            <DefinitionList
              items={[
                { term: "Intent", detail: approval.secondIntent?.intentId ?? "intent-0002" },
                { term: "State", detail: approval.secondIntent?.state ?? "Queued • approved" },
                { term: "Provider status", detail: approval.secondIntent?.providerReceipt.status ?? "Provider accepted (simulated)" },
                {
                  term: "Provider message ID",
                  detail: <span className="fq-mono">{approval.secondIntent?.providerReceipt.providerMessageId}</span>
                },
                { term: "Delivery", detail: "Delivery unconfirmed: a provider acceptance is not an inbox receipt." }
              ]}
            />
            <Callout tone="warn">
              Provider accepted is not delivery. The test-inbox receipt is separate evidence and is not claimed
              here.
            </Callout>
          </div>
        )}
      </Card>

      <ConfirmSheet
        open={sheetOpen}
        title="Confirm this exact email"
        confirmLabel="Confirm send"
        destructive
        onConfirm={() => {
          setSheetOpen(false);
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
