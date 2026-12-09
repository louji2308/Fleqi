import type { DatabaseSync } from "node:sqlite";
import { ingestBundle } from "./ingest.js";
import { normalizeRows, parseCsv } from "./parse.js";
import {
  ConnectorError,
  type ImportBundle,
  type IngestSummary,
  type SourceKind,
  type UsageRecord
} from "./types.js";

/**
 * Entry points for the supported input shapes.
 *
 *   - `importRows`  CSV text or JSON rows for CRM, usage or billing
 *   - `ingestEvents` the product-events webhook body
 *
 * Provider-specific pulls (Stripe, HubSpot, PostHog) are adapters that produce
 * the same canonical records and call `ingestBundle`; none of them changes the
 * writer, the dedupe rule or the provenance hash.
 */

export function parseJsonRows(content: string): Array<Record<string, unknown>> {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new ConnectorError("E_VALIDATION", "The JSON payload could not be parsed.");
  }
  const rows = Array.isArray(value)
    ? value
    : typeof value === "object" && value !== null
      ? ((value as { rows?: unknown; data?: unknown }).rows ??
        (value as { rows?: unknown; data?: unknown }).data)
      : undefined;
  if (!Array.isArray(rows)) {
    throw new ConnectorError("E_VALIDATION", "JSON must be an array of rows (or { rows: [...] }).");
  }
  return rows.map((row, index) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      throw new ConnectorError("E_VALIDATION", `JSON row ${index + 1} is not an object.`, [index + 1]);
    }
    return row as Record<string, unknown>;
  });
}

export function importRows(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    kind: SourceKind;
    label: string;
    provider?: string;
    format: "csv" | "json";
    content: string;
    now: string;
  }
): IngestSummary {
  const parsed = input.format === "csv" ? parseCsv(input.content) : parseJsonRows(input.content);
  const normalized = normalizeRows(input.kind, parsed);
  const bundle: ImportBundle = {
    kind: input.kind,
    label: input.label,
    provider: input.provider ?? `${input.format}-import`,
    ...normalized
  };
  return ingestBundle(db, { workspaceId: input.workspaceId, bundle, now: input.now });
}

const EVENT_KINDS: Record<string, UsageRecord["kind"]> = {
  signup: "signup",
  signed_up: "signup",
  dashboard_open: "dashboard_open",
  first_project_dashboard: "dashboard_open",
  activation: "dashboard_open",
  activated: "dashboard_open",
  project_created: "project_created",
  first_project: "project_created",
  paid: "paid",
  invoice_paid: "paid",
  payment: "paid",
  email_sent: "email_sent",
  email_replied: "email_replied",
  reply: "email_replied"
};

export type ProductEvent = {
  externalId: string;
  account: string;
  kind: string;
  occurredAt: string;
};

/** Normalise and ingest one batch from the product-events endpoint. */
export function ingestEvents(
  db: DatabaseSync,
  input: { workspaceId: string; events: ProductEvent[]; now: string; label?: string }
): IngestSummary {
  const rows: Array<Record<string, unknown>> = input.events.map((event) => ({
    event_id: event.externalId,
    account: event.account,
    kind: event.kind,
    occurred_at: event.occurredAt
  }));
  const normalized = normalizeRows("usage", rows);
  return ingestBundle(db, {
    workspaceId: input.workspaceId,
    now: input.now,
    bundle: {
      kind: "usage",
      label: input.label ?? "Product events",
      provider: "product-events",
      ...normalized
    }
  });
}

export { EVENT_KINDS };
