import type { DatabaseSync } from "node:sqlite";
import { canonicalJson, readPolicy, sha256Hex, uuidFromHex } from "@fleqi/workspace";
import {
  ConnectorError,
  type ImportBundle,
  type IngestSummary
} from "./types.js";

/**
 * The single ingestion writer.
 *
 * Every connector funnels its normalised bundle here. The exact bundle is
 * hashed for provenance, each record is deduplicated by its external id, and
 * the source row records what actually arrived and how much of it matched an
 * account. Nothing is silently dropped: unmatched rows are counted and the
 * import summary carries the number.
 */

type SourceRow = {
  id: string;
  workspace_id: string;
  kind: string;
  label: string;
  row_count: number;
  match_rate: number;
  as_of: string;
  position: number;
  weakest: number;
};

function one<T>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

function scalar(db: DatabaseSync, sql: string, ...params: Array<string | number>): number {
  const row = db.prepare(sql).get(...params) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

export function ingestBundle(
  db: DatabaseSync,
  input: { workspaceId: string; bundle: ImportBundle; now: string }
): IngestSummary {
  const { workspaceId, bundle, now } = input;
  const workspace = one<{ id: string; mode: string }>(db, "SELECT id, mode FROM workspace WHERE id = ?", workspaceId);
  if (!workspace) throw new ConnectorError("E_STATE", "Workspace not found.");
  if (workspace.mode !== "live") {
    throw new ConnectorError(
      "E_STATE",
      "This workspace holds the labelled sample. Importing real rows would mix sample and real data."
    );
  }

  const contentSha256 = sha256Hex(canonicalJson(bundle));
  const windowStart = readPolicy(db, "finding.window_start");
  const windowEnd = readPolicy(db, "finding.window_end");
  const rows = (bundle.accounts?.length ?? 0) + (bundle.usage?.length ?? 0) + (bundle.invoices?.length ?? 0);
  if (rows === 0) throw new ConnectorError("E_VALIDATION", "The import contains no rows.");

  let inserted = 0;
  let updated = 0;
  let duplicates = 0;
  let unmatched = 0;
  let matched = 0;
  const sourceId = `src-${bundle.kind}-${contentSha256.slice(0, 12)}`;

  db.exec("BEGIN");
  try {
    for (const account of bundle.accounts ?? []) {
      const existing = one<{ id: string; external_id: string | null }>(
        db,
        `SELECT id, external_id FROM account
          WHERE workspace_id = ? AND (external_id = ? OR alias = ? COLLATE NOCASE)
          ORDER BY CASE WHEN external_id = ? THEN 0 ELSE 1 END
          LIMIT 1`,
        workspaceId,
        account.externalId,
        account.email,
        account.externalId
      );
      if (existing) {
        db.prepare(
          `UPDATE account SET
             external_id = COALESCE(external_id, ?),
             seats = ?,
             signed_up_at = ?,
             activated_at = COALESCE(activated_at, ?),
             source_as_of = ?
           WHERE id = ?`
        ).run(account.externalId, account.seats, account.signedUpAt, account.activatedAt ?? null, now, existing.id);
        updated += 1;
        matched += 1;
      } else {
        const cohort =
          account.signedUpAt >= windowStart && account.signedUpAt <= windowEnd ? "window" : "outside";
        db.prepare(
          `INSERT INTO account (id, workspace_id, alias, seats, signed_up_at, activated_at, cohort, source_as_of, external_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          uuidFromHex(sha256Hex(`fleqi/account/${workspaceId}/${account.externalId}`)),
          workspaceId,
          account.email,
          account.seats,
          account.signedUpAt,
          account.activatedAt ?? null,
          cohort,
          now,
          account.externalId
        );
        inserted += 1;
        matched += 1;
      }
    }

    const resolveAccount = (reference: string): { id: string } | undefined =>
      one<{ id: string }>(
        db,
        `SELECT id FROM account
          WHERE workspace_id = ? AND (external_id = ? OR alias = ? COLLATE NOCASE)
          LIMIT 1`,
        workspaceId,
        reference,
        reference
      );

    for (const event of bundle.usage ?? []) {
      const account = resolveAccount(event.account);
      if (!account) {
        unmatched += 1;
        continue;
      }
      const duplicate = one<{ id: string }>(
        db,
        "SELECT id FROM usage_event WHERE workspace_id = ? AND external_id = ?",
        workspaceId,
        event.externalId
      );
      if (duplicate) {
        duplicates += 1;
        continue;
      }
      db.prepare(
        `INSERT INTO usage_event (id, workspace_id, account_id, kind, occurred_at, metadata, external_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidFromHex(sha256Hex(`fleqi/event/${workspaceId}/${event.externalId}`)),
        workspaceId,
        account.id,
        event.kind,
        event.occurredAt,
        JSON.stringify({ provider: bundle.provider }),
        event.externalId
      );
      inserted += 1;
      matched += 1;
    }

    for (const invoice of bundle.invoices ?? []) {
      const account = resolveAccount(invoice.account);
      if (!account) {
        unmatched += 1;
        continue;
      }
      const duplicate = one<{ id: string }>(
        db,
        "SELECT id FROM invoice WHERE workspace_id = ? AND external_id = ?",
        workspaceId,
        invoice.externalId
      );
      if (duplicate) {
        duplicates += 1;
        continue;
      }
      db.prepare(
        `INSERT INTO invoice (id, workspace_id, account_id, amount_cents, period, issued_at, external_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidFromHex(sha256Hex(`fleqi/invoice/${workspaceId}/${invoice.externalId}`)),
        workspaceId,
        account.id,
        invoice.amountCents,
        invoice.period,
        invoice.issuedAt,
        invoice.externalId
      );
      inserted += 1;
      matched += 1;
    }

    const position = scalar(
      db,
      "SELECT COALESCE(MAX(position) + 1, 0) AS n FROM source WHERE workspace_id = ?",
      workspaceId
    );
    const matchRate = rows === 0 ? 0 : matched / rows;
    const existingSource = one<SourceRow>(db, "SELECT * FROM source WHERE id = ?", sourceId);
    if (existingSource) {
      db.prepare(
        `UPDATE source SET row_count = row_count + ?, match_rate = ?, as_of = ?, provider = ?, fetched_at = ?
         WHERE id = ?`
      ).run(rows, matchRate, now, bundle.provider, now, sourceId);
    } else {
      db.prepare(
        `INSERT INTO source (id, workspace_id, kind, label, row_count, match_rate, as_of, position, weakest,
           provider, content_sha256, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      ).run(
        sourceId,
        workspaceId,
        bundle.kind,
        bundle.label,
        rows,
        matchRate,
        now,
        position,
        bundle.provider,
        contentSha256,
        now
      );
    }

    db.prepare("UPDATE source SET weakest = 0 WHERE workspace_id = ?").run(workspaceId);
    db.prepare(
      `UPDATE source SET weakest = 1
        WHERE id = (SELECT id FROM source WHERE workspace_id = ? ORDER BY match_rate ASC, position ASC LIMIT 1)`
    ).run(workspaceId);

    db.prepare("UPDATE workspace SET as_of = ?, revision = revision + 1 WHERE id = ?").run(now, workspaceId);
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      now,
      `connector:${bundle.provider}`,
      "source.ingest",
      `${bundle.kind} from ${bundle.provider}: ${rows} rows, ${inserted} inserted, ${updated} updated, ${duplicates} duplicates, ${unmatched} unmatched, hash ${contentSha256.slice(0, 12)}.`
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return {
    sourceId,
    kind: bundle.kind,
    label: bundle.label,
    provider: bundle.provider,
    rows,
    inserted,
    updated,
    duplicates,
    unmatched,
    matchRate: matched / rows,
    contentSha256,
    asOf: now
  };
}
