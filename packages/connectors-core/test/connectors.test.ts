import { describe, expect, it } from "vitest";
import {
  createEmptyWorkspace,
  openDatabase,
  seedWorkspace,
  WORKSPACE_ID
} from "@fleqi/workspace";
import {
  ConnectorError,
  importRows,
  ingestEvents,
  normalizeRows,
  parseCsv,
  pullHubSpot,
  pullPostHog,
  pullStripe
} from "../src/index.js";

const NOW = "2026-12-09T10:00:00.000Z";
const WS = "11111111-1111-4111-8111-111111111111";

function live() {
  const db = openDatabase(":memory:");
  createEmptyWorkspace(db, { workspaceId: WS, name: "Acme", founder: "Ada", now: NOW });
  return db;
}

const CRM_CSV = `external_id,email,seats,signed_up_at,activated_at
cus_1,ada@acme.test,2,2026-11-20T09:00:00.000Z,2026-11-21T09:00:00.000Z
cus_2,grace@acme.test,1,2026-11-22T09:00:00.000Z,`;

describe("CSV import", () => {
  it("parses quoted fields and ingests CRM rows with provenance", () => {
    const db = live();
    const summary = importRows(db, {
      workspaceId: WS,
      kind: "crm",
      label: "Acme CRM export",
      format: "csv",
      content: CRM_CSV,
      now: NOW
    });
    expect(summary.rows).toBe(2);
    expect(summary.inserted).toBe(2);
    expect(summary.unmatched).toBe(0);
    expect(summary.matchRate).toBe(1);
    expect(summary.contentSha256).toMatch(/^[0-9a-f]{64}$/);

    const accounts = db.prepare("SELECT alias, external_id, seats FROM account ORDER BY alias").all() as Array<{
      alias: string;
      external_id: string;
      seats: number;
    }>;
    expect(accounts).toEqual([
      { alias: "ada@acme.test", external_id: "cus_1", seats: 2 },
      { alias: "grace@acme.test", external_id: "cus_2", seats: 1 }
    ]);

    const source = db.prepare("SELECT provider, content_sha256, row_count FROM source").get() as {
      provider: string;
      content_sha256: string;
      row_count: number;
    };
    expect(source.provider).toBe("csv-import");
    expect(source.content_sha256).toBe(summary.contentSha256);
    expect(source.row_count).toBe(2);
  });

  it("is idempotent: the same rows again update instead of duplicating", () => {
    const db = live();
    const first = importRows(db, {
      workspaceId: WS,
      kind: "crm",
      label: "Acme CRM export",
      format: "csv",
      content: CRM_CSV,
      now: NOW
    });
    const second = importRows(db, {
      workspaceId: WS,
      kind: "crm",
      label: "Acme CRM export",
      format: "csv",
      content: CRM_CSV,
      now: NOW
    });
    expect(second.inserted).toBe(0);
    expect(second.updated).toBe(2);
    expect(second.sourceId).toBe(first.sourceId);
    const count = db.prepare("SELECT COUNT(*) AS n FROM account").get() as { n: number };
    expect(Number(count.n)).toBe(2);
  });

  it("ingests usage and billing against imported accounts and counts unmatched rows", () => {
    const db = live();
    importRows(db, {
      workspaceId: WS,
      kind: "crm",
      label: "Acme CRM export",
      format: "csv",
      content: CRM_CSV,
      now: NOW
    });
    const usage = importRows(db, {
      workspaceId: WS,
      kind: "usage",
      label: "Usage export",
      format: "json",
      content: JSON.stringify([
        { event_id: "evt_1", account: "ada@acme.test", kind: "dashboard_open", occurred_at: "2026-11-21T10:00:00.000Z" },
        { event_id: "evt_2", account: "cus_2", kind: "project_created", occurred_at: "2026-11-23T10:00:00.000Z" },
        { event_id: "evt_3", account: "nobody@acme.test", kind: "signup", occurred_at: "2026-11-24T10:00:00.000Z" }
      ]),
      now: NOW
    });
    expect(usage.inserted).toBe(2);
    expect(usage.unmatched).toBe(1);

    const invoices = importRows(db, {
      workspaceId: WS,
      kind: "billing",
      label: "Invoice export",
      format: "json",
      content: JSON.stringify([
        { invoice_id: "in_1", account: "ada@acme.test", amount_cents: 4900, period: "2026-12", issued_at: "2026-12-01T00:00:00.000Z" }
      ]),
      now: NOW
    });
    expect(invoices.inserted).toBe(1);
    const invoice = db.prepare("SELECT amount_cents, external_id FROM invoice").get() as {
      amount_cents: number;
      external_id: string;
    };
    expect(invoice).toEqual({ amount_cents: 4900, external_id: "in_1" });
  });

  it("refuses to mix real rows into the labelled sample", () => {
    const db = openDatabase(":memory:");
    seedWorkspace(db, { now: NOW });
    expect(() =>
      importRows(db, {
        workspaceId: WORKSPACE_ID,
        kind: "crm",
        label: "Acme CRM export",
        format: "csv",
        content: CRM_CSV,
        now: NOW
      })
    ).toThrow(ConnectorError);
  });

  it("names every rejected row instead of dropping it", () => {
    const db = live();
    try {
      importRows(db, {
        workspaceId: WS,
        kind: "crm",
        label: "Broken export",
        format: "csv",
        content: "email,signed_up_at\nada@acme.test,not-a-date\n,2026-11-01T00:00:00.000Z\n",
        now: NOW
      });
      throw new Error("expected a ConnectorError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConnectorError);
      const connector = error as ConnectorError;
      expect(connector.rows).toEqual([1, 2]);
    }
  });

  it("parses a quoted CSV header and CRLF", () => {
    const rows = parseCsv('"email","seats"\r\n"a@b.test","3"\r\n');
    expect(rows).toEqual([{ email: "a@b.test", seats: "3" }]);
  });

  it("rejects an unknown event kind with the row number", () => {
    expect(() => normalizeRows("usage", [{ event_id: "e", account: "a", kind: "teleported", occurred_at: NOW }])).toThrow(
      /unknown event kind/
    );
  });
});

describe("product events", () => {
  it("ingests a webhook batch and deduplicates by external id", () => {
    const db = live();
    importRows(db, {
      workspaceId: WS,
      kind: "crm",
      label: "Acme CRM export",
      format: "csv",
      content: CRM_CSV,
      now: NOW
    });
    const events = [
      { externalId: "evt_a", account: "ada@acme.test", kind: "dashboard_open", occurredAt: "2026-11-21T10:00:00.000Z" }
    ];
    const first = ingestEvents(db, { workspaceId: WS, events, now: NOW });
    expect(first.inserted).toBe(1);
    const second = ingestEvents(db, { workspaceId: WS, events, now: NOW });
    expect(second.duplicates).toBe(1);
    expect(second.inserted).toBe(0);
  });
});

describe("Stripe pull", () => {
  const key = "rk_test_do_not_leak_me";

  function stripeFetch(pages: Record<string, unknown>): typeof fetch {
    return (async (url: string | URL) => {
      const path = new URL(String(url)).pathname;
      return new Response(JSON.stringify(pages[path] ?? { data: [], has_more: false }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }) as typeof fetch;
  }

  it("maps customers, seats and invoices into canonical records", async () => {
    const db = live();
    const result = await pullStripe(db, {
      workspaceId: WS,
      apiKey: key,
      now: NOW,
      fetchImpl: stripeFetch({
        "/v1/customers": {
          data: [{ id: "cus_1", email: "Ada@Acme.test", created: 1_700_000_000 }],
          has_more: false
        },
        "/v1/subscriptions": {
          data: [{ id: "sub_1", customer: "cus_1", status: "active", items: { data: [{ quantity: 3 }] } }],
          has_more: false
        },
        "/v1/invoices": {
          data: [
            {
              id: "in_1",
              customer: "cus_1",
              amount_paid: 4900,
              amount_due: 4900,
              created: 1_700_000_000,
              period_start: 1_700_000_000,
              status: "paid"
            }
          ],
          has_more: false
        }
      })
    });
    expect(result.customers).toBe(1);
    expect(result.invoices).toBe(1);
    expect(result.accounts?.provider).toBe("stripe");
    expect(result.billing?.provider).toBe("stripe");
    const account = db.prepare("SELECT alias, seats, external_id FROM account").get() as {
      alias: string;
      seats: number;
      external_id: string;
    };
    expect(account).toEqual({ alias: "ada@acme.test", seats: 3, external_id: "cus_1" });
  });

  it("reports an empty pull without writing a source row", async () => {
    const db = live();
    const result = await pullStripe(db, {
      workspaceId: WS,
      apiKey: key,
      now: NOW,
      fetchImpl: stripeFetch({})
    });
    expect(result).toMatchObject({ customers: 0, invoices: 0, hasMore: false, accounts: null, billing: null });
    const sources = db.prepare("SELECT COUNT(*) AS n FROM source").get() as { n: number };
    expect(Number(sources.n)).toBe(0);
  });

  it("never puts the key in an error", async () => {
    const db = live();
    const unauthorized = (async () => new Response("Unauthorized", { status: 401 })) as unknown as typeof fetch;
    try {
      await pullStripe(db, { workspaceId: WS, apiKey: key, now: NOW, fetchImpl: unauthorized });
      throw new Error("expected a ConnectorError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConnectorError);
      expect((error as Error).message).not.toContain(key);
      expect((error as Error).message).toMatch(/401/);
    }
  });
});

describe("HubSpot pull", () => {
  const token = "pat-do-not-leak-me";

  const contactFetch = (page: unknown): typeof fetch =>
    (async () =>
      new Response(JSON.stringify(page), {
        status: 200,
        headers: { "content-type": "application/json" }
      })) as typeof fetch;

  it("maps contacts to accounts, skips missing emails and reports paging", async () => {
    const db = live();
    const result = await pullHubSpot(db, {
      workspaceId: WS,
      token,
      now: NOW,
      fetchImpl: contactFetch({
        results: [
          { id: "901", properties: { email: "Ada@Acme.test", createdate: "2026-11-01T10:00:00.000Z" } },
          { id: "902", properties: { email: null } }
        ],
        paging: { next: { after: "903" } }
      })
    });
    expect(result).toMatchObject({ contacts: 2, skipped: 1, hasMore: true });
    expect(result.accounts?.provider).toBe("hubspot");
    const account = db.prepare("SELECT alias, external_id FROM account").get() as {
      alias: string;
      external_id: string;
    };
    expect(account).toEqual({ alias: "ada@acme.test", external_id: "901" });
  });

  it("reports an empty pull without writing a source row", async () => {
    const db = live();
    const result = await pullHubSpot(db, {
      workspaceId: WS,
      token,
      now: NOW,
      fetchImpl: contactFetch({ results: [] })
    });
    expect(result).toMatchObject({ contacts: 0, skipped: 0, hasMore: false, accounts: null });
  });

  it("never puts the token in an error", async () => {
    const db = live();
    const unauthorized = (async () => new Response("Unauthorized", { status: 401 })) as unknown as typeof fetch;
    try {
      await pullHubSpot(db, { workspaceId: WS, token, now: NOW, fetchImpl: unauthorized });
      throw new Error("expected a ConnectorError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConnectorError);
      expect((error as Error).message).not.toContain(token);
      expect((error as Error).message).toMatch(/401/);
    }
  });
});

describe("PostHog pull", () => {
  const key = "phx_do_not_leak_me";

  function posthogFetch(routes: Record<string, unknown>): typeof fetch {
    return (async (url: string | URL) => {
      const path = new URL(String(url)).pathname;
      return new Response(JSON.stringify(routes[path] ?? { results: [] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }) as typeof fetch;
  }

  it("resolves the project, maps known events and skips unknown ones", async () => {
    const db = live();
    importRows(db, {
      workspaceId: WS,
      kind: "crm",
      label: "Acme CRM export",
      format: "csv",
      content: CRM_CSV,
      now: NOW
    });
    const result = await pullPostHog(db, {
      workspaceId: WS,
      apiKey: key,
      now: NOW,
      fetchImpl: posthogFetch({
        "/api/projects/": { results: [{ id: 805459, name: "Default project" }] },
        "/api/projects/805459/events/": {
          results: [
            {
              id: "evt-1",
              distinct_id: "ada@acme.test",
              event: "dashboard_open",
              timestamp: "2026-11-21T10:00:00.000Z"
            },
            {
              id: "evt-2",
              distinct_id: "ada@acme.test",
              event: "$pageview",
              timestamp: "2026-11-21T11:00:00.000Z"
            }
          ],
          next: "cursor-2"
        }
      })
    });
    expect(result).toMatchObject({ projectId: "805459", events: 2, skipped: 1, hasMore: true });
    expect(result.usage?.provider).toBe("posthog");
    const event = db.prepare("SELECT external_id, kind FROM usage_event WHERE external_id IS NOT NULL").get() as {
      external_id: string;
      kind: string;
    };
    expect(event).toEqual({ external_id: "evt-1", kind: "dashboard_open" });
  });

  it("reports an empty project without writing a source row", async () => {
    const db = live();
    const result = await pullPostHog(db, {
      workspaceId: WS,
      apiKey: key,
      now: NOW,
      projectId: "805459",
      fetchImpl: posthogFetch({})
    });
    expect(result).toMatchObject({ projectId: "805459", events: 0, skipped: 0, hasMore: false, usage: null });
  });

  it("never puts the key in an error", async () => {
    const db = live();
    const unauthorized = (async () => new Response("Unauthorized", { status: 401 })) as unknown as typeof fetch;
    try {
      await pullPostHog(db, { workspaceId: WS, apiKey: key, now: NOW, fetchImpl: unauthorized });
      throw new Error("expected a ConnectorError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConnectorError);
      expect((error as Error).message).not.toContain(key);
      expect((error as Error).message).toMatch(/401/);
    }
  });
});
