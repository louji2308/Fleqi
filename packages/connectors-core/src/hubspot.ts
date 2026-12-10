import type { DatabaseSync } from "node:sqlite";
import { ingestBundle } from "./ingest.js";
import { ConnectorError, type IngestSummary } from "./types.js";

/**
 * HubSpot pull: CRM contacts become canonical account rows.
 *
 * Contacts without an email are skipped and counted, not given an invented
 * address. Seat counts are not known from a contact, so they default to one
 * and the source label says it is a contact pull. The token is read by the
 * caller and never stored or logged.
 */

type HubSpotContact = {
  id: string;
  properties?: { email?: string | null; createdate?: string | null; firstname?: string | null };
};
type HubSpotList = { results: HubSpotContact[]; paging?: { next?: { after?: string } } };

export type HubSpotPullResult = {
  contacts: number;
  skipped: number;
  hasMore: boolean;
  accounts: IngestSummary | null;
};

const HUBSPOT = "https://api.hubapi.com";

export async function pullHubSpot(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    token: string;
    now: string;
    limit?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<HubSpotPullResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 100);
  const url = `${HUBSPOT}/crm/v3/objects/contacts?limit=${limit}&properties=email,createdate,firstname`;

  let response: Response;
  try {
    response = await doFetch(url, {
      headers: { authorization: `Bearer ${input.token}`, accept: "application/json" }
    });
  } catch (error) {
    throw new ConnectorError(
      "E_STATE",
      `HubSpot could not be reached: ${error instanceof Error ? error.message : "network error"}`
    );
  }
  if (!response.ok) {
    throw new ConnectorError("E_STATE", `HubSpot refused the pull (HTTP ${response.status}).`);
  }
  const page = (await response.json()) as HubSpotList;

  let skipped = 0;
  const accounts = [];
  for (const contact of page.results) {
    const email = (contact.properties?.email ?? "").trim().toLowerCase();
    if (!email) {
      skipped += 1;
      continue;
    }
    const created = contact.properties?.createdate;
    const signedUpAt = created && !Number.isNaN(Date.parse(created)) ? new Date(created).toISOString() : input.now;
    accounts.push({
      externalId: contact.id,
      email,
      seats: 1,
      signedUpAt,
      activatedAt: null
    });
  }

  const summary =
    accounts.length === 0
      ? null
      : ingestBundle(db, {
          workspaceId: input.workspaceId,
          now: input.now,
          bundle: { kind: "crm", label: "HubSpot contacts", provider: "hubspot", accounts }
        });

  return {
    contacts: page.results.length,
    skipped,
    hasMore: page.paging?.next !== undefined,
    accounts: summary
  };
}
