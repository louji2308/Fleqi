import type { DatabaseSync } from "node:sqlite";
import { EVENT_KINDS } from "./connectors.js";
import { ingestBundle } from "./ingest.js";
import { normalizeRows } from "./parse.js";
import { ConnectorError, type IngestSummary } from "./types.js";

/**
 * PostHog pull: product events become canonical usage rows.
 *
 * Unknown event names are skipped and counted; they never block a batch. The
 * project id is resolved from the API when not supplied, and the key is read by
 * the caller and never stored or logged.
 */

type PostHogEvent = {
  id?: string;
  uuid?: string;
  distinct_id: string;
  event: string;
  timestamp: string;
};
type PostHogList<T> = { results: T[]; next?: string | null };
type PostHogProject = { id: number | string; name?: string };

export type PostHogPullResult = {
  projectId: string;
  events: number;
  skipped: number;
  hasMore: boolean;
  usage: IngestSummary | null;
};

export async function pullPostHog(
  db: DatabaseSync,
  input: {
    workspaceId: string;
    apiKey: string;
    now: string;
    host?: string;
    projectId?: string;
    limit?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<PostHogPullResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const host = (input.host ?? "https://us.posthog.com").replace(/\/$/, "");
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 100);

  const get = async <T>(path: string): Promise<PostHogList<T>> => {
    let response: Response;
    try {
      response = await doFetch(`${host}${path}`, {
        headers: { authorization: `Bearer ${input.apiKey}`, accept: "application/json" }
      });
    } catch (error) {
      throw new ConnectorError(
        "E_STATE",
        `PostHog could not be reached: ${error instanceof Error ? error.message : "network error"}`
      );
    }
    if (!response.ok) {
      throw new ConnectorError("E_STATE", `PostHog refused the pull (HTTP ${response.status}).`);
    }
    return (await response.json()) as PostHogList<T>;
  };

  let projectId = input.projectId ?? "";
  if (!projectId) {
    const projects = await get<PostHogProject>("/api/projects/");
    const first = projects.results[0];
    if (!first) throw new ConnectorError("E_STATE", "This PostHog key can see no project.");
    projectId = String(first.id);
  }

  const page = await get<PostHogEvent>(`/api/projects/${encodeURIComponent(projectId)}/events/?limit=${limit}`);

  let skipped = 0;
  const rows: Array<Record<string, unknown>> = [];
  for (const event of page.results) {
    if (EVENT_KINDS[event.event.toLowerCase()] === undefined) {
      skipped += 1;
      continue;
    }
    const account = event.distinct_id?.trim();
    if (!account) {
      skipped += 1;
      continue;
    }
    rows.push({
      event_id: event.id ?? event.uuid ?? `${account}:${event.event}:${event.timestamp}`,
      account,
      kind: event.event,
      occurred_at: event.timestamp
    });
  }

  const normalized = normalizeRows("usage", rows);
  const usage =
    rows.length === 0
      ? null
      : ingestBundle(db, {
          workspaceId: input.workspaceId,
          now: input.now,
          bundle: { kind: "usage", label: "PostHog events", provider: "posthog", ...normalized }
        });

  return {
    projectId,
    events: page.results.length,
    skipped,
    hasMore: page.next !== undefined && page.next !== null,
    usage
  };
}
