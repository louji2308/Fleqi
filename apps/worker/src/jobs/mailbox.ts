import type { DatabaseSync } from "node:sqlite";
import {
  accountAliases,
  ingestReplies,
  readMailboxCursor,
  writeMailboxCursor,
  type JobHandlerMap
} from "@fleqi/workspace";
import { loadMailboxConfig, pollMailbox } from "@fleqi/connectors-core";

/**
 * Inbound reply measurement over IMAP (P-6.5b).
 *
 * The handler lives with the worker because the mailbox credential is runtime
 * configuration, not workspace state. Everything it learns goes through the
 * shared `ingestReplies` path, so a webhook and a poll produce identical rows.
 *
 *   FLEQI_IMAP_CONFIG  path to the JSON config (default ~/.fleqi/imap.json)
 *   FLEQI_IMAP_HOST / _PORT / _USER / _PASSWORD / _MAILBOX / _TLS
 */

function latestWindowStart(db: DatabaseSync, workspaceId: string): string | null {
  const row = db
    .prepare("SELECT window_start FROM mission WHERE workspace_id = ? ORDER BY window_start DESC LIMIT 1")
    .get(workspaceId) as { window_start: string } | undefined;
  return row?.window_start ?? null;
}

/** Never look back more than 30 days, even if the mission is older. */
function searchSince(db: DatabaseSync, workspaceId: string, now: string): Date {
  const floor = Date.parse(now) - 30 * 86_400_000;
  const start = latestWindowStart(db, workspaceId);
  const startMs = start ? Date.parse(start) : Number.NaN;
  return new Date(Number.isNaN(startMs) ? floor : Math.max(floor, Math.min(startMs, Date.parse(now))));
}

export function mailboxHandlers(env: NodeJS.ProcessEnv = process.env): JobHandlerMap {
  return {
    async measurement_poll(db, job, now) {
      const loaded = loadMailboxConfig(env);
      if (!loaded.ok) return { error: loaded.error, terminal: true };
      const config = loaded.config;
      const aliases = accountAliases(db, job.workspace_id);
      if (aliases.length === 0) {
        return { note: "No accounts to match yet; the mailbox was not searched." };
      }
      const cursor = readMailboxCursor(db, job.workspace_id, config.mailbox);
      const poll = await pollMailbox(config, {
        accounts: aliases,
        since: searchSince(db, job.workspace_id, now),
        lastUid: cursor.lastUid,
        uidValidity: cursor.uidValidity,
        now: new Date(now)
      });
      const intake = ingestReplies(db, {
        workspaceId: job.workspace_id,
        replies: poll.replies,
        now,
        source: "imap"
      });
      writeMailboxCursor(db, {
        workspaceId: job.workspace_id,
        mailbox: config.mailbox,
        uidValidity: poll.uidValidity,
        lastUid: poll.lastUid,
        now
      });
      return {
        note: `${config.mailbox}: ${poll.scanned} matched messages, ${poll.replies.length} replies; ${intake.accepted} accepted, ${intake.duplicates} duplicates, ${intake.unmatched} unmatched, ${intake.invalid} invalid.`
      };
    }
  };
}

/** The configured mailbox name, for the scheduler. */
export function configuredMailbox(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const loaded = loadMailboxConfig(env);
  return loaded.ok ? loaded.config.mailbox : undefined;
}
