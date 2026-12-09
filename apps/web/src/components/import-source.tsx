import { useState, type FormEvent } from "react";
import { Button } from "@fleqi/ui";
import type { WorkspaceError } from "@fleqi/workspace/contract";
import type { WorkspaceCommand } from "../data/client";

/**
 * Import real rows into a live workspace.
 *
 * The form posts CSV text or JSON rows for one source kind. Validation happens
 * on the server: bad rows come back named by number and nothing is written.
 * Reused by the Setup screen and the empty-workspace onboarding.
 */
export function ImportSourceForm({
  run,
  pending,
  error
}: {
  run(command: WorkspaceCommand): Promise<boolean>;
  pending: WorkspaceCommand["type"] | null;
  error: WorkspaceError | null;
}) {
  const [kind, setKind] = useState<"crm" | "usage" | "billing">("crm");
  const [label, setLabel] = useState("");
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [content, setContent] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await run({
      type: "importSource",
      kind,
      label: label.trim() || `${kind} import`,
      format,
      content
    });
    if (ok) setContent("");
  };

  return (
    <form className="fq-stack" onSubmit={submit} aria-label="Import source rows">
      <div className="fq-grid-2">
        <label className="fq-field">
          <span className="fq-label">Source kind</span>
          <select
            className="fq-input"
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="crm">CRM accounts</option>
            <option value="usage">Product usage</option>
            <option value="billing">Billing invoices</option>
          </select>
        </label>
        <label className="fq-field">
          <span className="fq-label">Label</span>
          <input
            className="fq-input"
            name="label"
            placeholder={`${kind} import`}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
      </div>
      <label className="fq-field">
        <span className="fq-label">Format</span>
        <select
          className="fq-input"
          name="format"
          value={format}
          onChange={(event) => setFormat(event.target.value as typeof format)}
        >
          <option value="csv">CSV</option>
          <option value="json">JSON</option>
        </select>
      </label>
      <label className="fq-field">
        <span className="fq-label">{format === "csv" ? "CSV text" : "JSON rows"}</span>
        <textarea
          className="fq-input"
          name="content"
          rows={7}
          spellCheck={false}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder={
            kind === "crm"
              ? format === "csv"
                ? "external_id,email,seats,signed_up_at"
                : '[{ "external_id": "cus_1", "email": "ada@acme.test", "seats": 2, "signed_up_at": "2026-11-20T09:00:00Z" }]'
              : kind === "usage"
                ? "event_id,account,kind,occurred_at"
                : "invoice_id,account,amount_cents,period,issued_at"
          }
          required
        />
      </label>
      <div className="fq-row">
        <Button type="submit" variant="primary" disabled={pending !== null || content.trim().length === 0}>
          {pending === "importSource" ? "Importing…" : "Import rows"}
        </Button>
        <span className="fq-form-note">
          Rows are deduplicated by external id; the exact payload is hashed for provenance.
        </span>
      </div>
      {error ? (
        <p className="fq-form-note" role="alert">
          {error.message}
        </p>
      ) : null}
    </form>
  );
}
