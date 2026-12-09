import {
  ConnectorError,
  type AccountRecord,
  type ImportBundle,
  type InvoiceRecord,
  type SourceKind,
  type UsageRecord
} from "./types.js";

/**
 * CSV reader and row normaliser.
 *
 * The CSV parser handles quoted fields, escaped quotes, CRLF and a header row.
 * The normaliser accepts a small set of documented column aliases and reports
 * every bad row by number instead of silently dropping it.
 */

export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const header = (rows.shift() ?? []).map((name) => name.trim().toLowerCase());
  if (header.length === 0) throw new ConnectorError("E_VALIDATION", "The CSV file has no header row.");
  return rows
    .filter((cells) => cells.some((cell) => cell.trim().length > 0))
    .map((cells) => Object.fromEntries(header.map((name, index) => [name, (cells[index] ?? "").trim()])));
}

type Row = Record<string, unknown>;

function pick(row: Row, names: string[]): string {
  const lower = new Map(Object.entries(row).map(([key, value]) => [key.trim().toLowerCase(), value]));
  for (const name of names) {
    const value = lower.get(name);
    if (value !== undefined && value !== null && String(value).trim().length > 0) return String(value).trim();
  }
  return "";
}

const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function timestamp(value: string): string | null {
  if (!value || !ISO.test(value)) return null;
  const normalized = value.includes(" ") ? value.replace(" ", "T") : value;
  const ms = Date.parse(normalized.length === 10 ? `${normalized}T00:00:00.000Z` : normalized);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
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

export type NormalizedRows = Pick<ImportBundle, "accounts" | "usage" | "invoices">;

/**
 * Map imported rows to canonical records for a source kind.
 * Every rejected row is named in the thrown error.
 */
export function normalizeRows(kind: SourceKind, rows: Row[]): NormalizedRows {
  const errors: number[] = [];
  const firstError: { message: string } = { message: "" };
  const reject = (index: number, message: string) => {
    errors.push(index + 1);
    if (!firstError.message) firstError.message = message;
  };

  const accounts: AccountRecord[] = [];
  const usage: UsageRecord[] = [];
  const invoices: InvoiceRecord[] = [];

  rows.forEach((row, index) => {
    if (kind === "crm") {
      const externalId = pick(row, ["external_id", "id", "account_id", "customer_id", "org_id"]);
      const email = pick(row, ["email", "contact_email", "owner_email", "work_email"]).toLowerCase();
      const signedUpAt = timestamp(pick(row, ["signed_up_at", "created_at", "signup_at", "signed_up"]));
      const seatsRaw = pick(row, ["seats", "quantity", "seat_count"]);
      const seats = seatsRaw ? Number.parseInt(seatsRaw, 10) : 1;
      if (!externalId && !email) return reject(index, "a CRM row needs an external id or an email");
      if (!signedUpAt) return reject(index, "a CRM row needs a valid signed_up_at / created_at date");
      if (!Number.isFinite(seats) || seats < 1) return reject(index, "seats must be a positive integer");
      const activatedRaw = pick(row, ["activated_at", "activation_at", "first_project_at", "activated"]);
      const activatedAt = activatedRaw ? timestamp(activatedRaw) : null;
      if (activatedRaw && !activatedAt) return reject(index, "activated_at is not a valid date");
      accounts.push({
        externalId: externalId || email,
        email: email || externalId,
        seats,
        signedUpAt,
        activatedAt
      });
      return;
    }

    if (kind === "usage") {
      const externalId = pick(row, ["event_id", "external_id", "id"]);
      const account = pick(row, ["account", "account_id", "customer_id", "email", "external_id"]);
      const kindRaw = pick(row, ["kind", "event", "name", "type"]).toLowerCase();
      const occurredAt = timestamp(pick(row, ["occurred_at", "at", "timestamp", "event_at", "created_at"]));
      const mapped = EVENT_KINDS[kindRaw];
      if (!externalId) return reject(index, "a usage row needs an event_id / external id");
      if (!account) return reject(index, "a usage row needs an account reference");
      if (!mapped) return reject(index, `unknown event kind "${kindRaw}"`);
      if (!occurredAt) return reject(index, "a usage row needs a valid occurred_at date");
      usage.push({ externalId, account, kind: mapped, occurredAt });
      return;
    }

    const externalId = pick(row, ["invoice_id", "external_id", "id"]);
    const account = pick(row, ["account", "account_id", "customer_id", "email", "external_id"]);
    const amountRaw = pick(row, ["amount_cents", "amount", "total_cents"]);
    const amount = Number.parseFloat(amountRaw);
    const issuedAt = timestamp(pick(row, ["issued_at", "created_at", "invoice_date", "paid_at"]));
    const period = pick(row, ["period", "billing_period", "month"]) || (issuedAt ? issuedAt.slice(0, 7) : "");
    if (!externalId) return reject(index, "an invoice row needs an invoice_id / external id");
    if (!account) return reject(index, "an invoice row needs an account reference");
    if (!Number.isFinite(amount) || amount < 0) return reject(index, "amount must be a non-negative number");
    if (!issuedAt) return reject(index, "an invoice row needs a valid issued_at date");
    invoices.push({
      externalId,
      account,
      amountCents: Math.round(amountRaw.includes(".") && amount < 1000 ? amount * 100 : amount),
      period,
      issuedAt
    });
  });

  if (errors.length > 0) {
    throw new ConnectorError(
      "E_VALIDATION",
      `${errors.length} row(s) could not be read: ${firstError.message}`,
      errors.slice(0, 50)
    );
  }
  return {
    ...(kind === "crm" ? { accounts } : {}),
    ...(kind === "usage" ? { usage } : {}),
    ...(kind === "billing" ? { invoices } : {})
  };
}
