/**
 * Canonical records every connector produces.
 *
 * A connector never writes SQL itself: it normalises a provider payload into
 * these records and `ingest.ts` applies them idempotently, hashing the exact
 * normalised bundle as the provenance record. That keeps one writer and one
 * dedupe rule for CSV, JSON, product events and future Stripe/HubSpot pulls.
 */

export type SourceKind = "crm" | "usage" | "billing";

export type AccountRecord = {
  externalId: string;
  email: string;
  seats: number;
  signedUpAt: string;
  activatedAt?: string | null;
};

export type UsageRecord = {
  externalId: string;
  /** Account external id or email; resolved against the account table. */
  account: string;
  kind: "signup" | "dashboard_open" | "project_created" | "paid" | "email_sent" | "email_replied";
  occurredAt: string;
};

export type InvoiceRecord = {
  externalId: string;
  account: string;
  amountCents: number;
  period: string;
  issuedAt: string;
};

export type ImportBundle = {
  kind: SourceKind;
  label: string;
  provider: string;
  accounts?: AccountRecord[];
  usage?: UsageRecord[];
  invoices?: InvoiceRecord[];
};

export type IngestSummary = {
  sourceId: string;
  kind: SourceKind;
  label: string;
  provider: string;
  rows: number;
  inserted: number;
  updated: number;
  duplicates: number;
  unmatched: number;
  matchRate: number;
  contentSha256: string;
  asOf: string;
};

export class ConnectorError extends Error {
  readonly code: "E_VALIDATION" | "E_STATE";
  readonly rows: number[];

  constructor(code: "E_VALIDATION" | "E_STATE", message: string, rows: number[] = []) {
    super(message);
    this.name = "ConnectorError";
    this.code = code;
    this.rows = rows;
  }
}
