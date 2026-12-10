import type { DatabaseSync } from "node:sqlite";
import { ingestBundle } from "./ingest.js";
import { ConnectorError, type IngestSummary } from "./types.js";

/**
 * Stripe pull: customers and subscriptions become CRM accounts, invoices
 * become billing rows. The key is read by the caller from outside the repo and
 * is never stored, logged or included in an error.
 *
 * Only the first page is pulled in this version; `hasMore` reports whether the
 * account holds more than `limit` objects so the caller never assumes a full
 * sync that did not happen.
 */

type StripeList<T> = { data: T[]; has_more: boolean };
type StripeCustomer = { id: string; email: string | null; created: number; deleted?: boolean };
type StripeSubscription = {
  id: string;
  customer: string;
  status: string;
  items?: { data: Array<{ quantity: number | null }> };
};
type StripeInvoice = {
  id: string;
  customer: string | null;
  amount_paid: number;
  amount_due: number;
  created: number;
  period_start: number | null;
  status: string | null;
};

export type StripePullResult = {
  customers: number;
  invoices: number;
  hasMore: boolean;
  accounts: IngestSummary | null;
  billing: IngestSummary | null;
};

const STRIPE = "https://api.stripe.com";

export async function pullStripe(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    apiKey: string;
    now: string;
    limit?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<StripePullResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 100);

  const get = async <T>(path: string): Promise<StripeList<T>> => {
    let response: Response;
    try {
      response = await doFetch(`${STRIPE}${path}`, {
        headers: { authorization: `Bearer ${input.apiKey}`, accept: "application/json" }
      });
    } catch (error) {
      throw new ConnectorError(
        "E_STATE",
        `Stripe could not be reached: ${error instanceof Error ? error.message : "network error"}`
      );
    }
    if (!response.ok) {
      // The response body from Stripe never contains the key; keep only status.
      throw new ConnectorError("E_STATE", `Stripe refused the pull (HTTP ${response.status}).`);
    }
    return (await response.json()) as StripeList<T>;
  };

  const customersPage = await get<StripeCustomer>(`/v1/customers?limit=${limit}`);
  const subscriptionsPage = await get<StripeSubscription>(`/v1/subscriptions?limit=${limit}&status=all`);
  const invoicesPage = await get<StripeInvoice>(`/v1/invoices?limit=${limit}`);

  const seats = new Map<string, number>();
  for (const subscription of subscriptionsPage.data) {
    if (subscription.status === "canceled") continue;
    const quantity = (subscription.items?.data ?? []).reduce((sum, item) => sum + (item.quantity ?? 1), 0);
    seats.set(subscription.customer, (seats.get(subscription.customer) ?? 0) + Math.max(quantity, 1));
  }

  const customers = customersPage.data.filter((customer) => !customer.deleted);
  const accounts = customers.map((customer) => ({
    externalId: customer.id,
    email: (customer.email ?? `${customer.id}@stripe.invalid`).toLowerCase(),
    seats: seats.get(customer.id) ?? 1,
    signedUpAt: new Date(customer.created * 1000).toISOString(),
    activatedAt: null
  }));

  const known = new Set(customers.map((customer) => customer.id));
  const invoices = invoicesPage.data
    .filter((invoice) => invoice.customer !== null && known.has(invoice.customer))
    .map((invoice) => ({
      externalId: invoice.id,
      account: invoice.customer!,
      amountCents: invoice.amount_paid > 0 ? invoice.amount_paid : invoice.amount_due,
      period: new Date((invoice.period_start ?? invoice.created) * 1000).toISOString().slice(0, 7),
      issuedAt: new Date(invoice.created * 1000).toISOString()
    }));

  const testMode = /_test_/.test(input.apiKey);
  const labelSuffix = testMode ? " (test mode)" : "";

  const accountSummary =
    accounts.length === 0
      ? null
      : ingestBundle(db, {
          workspaceId: input.workspaceId,
          now: input.now,
          bundle: { kind: "crm", label: `Stripe customers${labelSuffix}`, provider: "stripe", accounts }
        });

  const billingSummary =
    invoices.length === 0
      ? null
      : ingestBundle(db, {
          workspaceId: input.workspaceId,
          now: input.now,
          bundle: { kind: "billing", label: `Stripe invoices${labelSuffix}`, provider: "stripe", invoices }
        });

  return {
    customers: customers.length,
    invoices: invoices.length,
    hasMore: customersPage.has_more || subscriptionsPage.has_more || invoicesPage.has_more,
    accounts: accountSummary,
    billing: billingSummary
  };
}
