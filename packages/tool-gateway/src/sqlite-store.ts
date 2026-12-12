import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { CONTRACT_VERSION, type ContractResult } from "@fleqi/domain";
import type { ToolExecutionContext, ToolExecutor } from "./gateway.js";

/**
 * Product tool executor: answers the agents' tools from the workspace store.
 *
 * The gateway (authorisation: token, grants, scopes, strict I/O, idempotency)
 * runs first; this class only executes an already-authorised call. Every
 * statement is scoped by `claims.workspace_id`, never by tool input, and every
 * write lands in the agent-owned store the gateway has checked against
 * AGENT_OWN_STORE.
 *
 * `run_saved_query` never runs a query against the product database: it builds
 * a throwaway in-memory database holding only this workspace's rows, runs the
 * stored SQL there with `PRAGMA query_only`, and discards it. A query cannot
 * read another workspace or write anything, whatever SQL the analyst proposed.
 */

const ok = <T>(value: T): ContractResult<T> => ({ ok: true, contract_version: CONTRACT_VERSION, value });
const bad = (code: "E_VALIDATION" | "E_STATE_CONFLICT" | "E_SCOPE_DENIED", what: string, protectedText: string): ContractResult<never> => ({
  ok: false,
  contract_version: CONTRACT_VERSION,
  error: {
    code,
    what_failed: what.slice(0, 500),
    retryable: false,
    what_was_protected: protectedText.slice(0, 500),
    action: "none",
    reference_id: "tool.store"
  }
});

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Deterministic RFC 4122 UUID from a seed (source documents and chunks have stable ids). */
export function stableUuid(seed: string): string {
  const hex = sha256(seed);
  const variant = ((Number.parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const plainId = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "item";

const page = <T>(rows: T[], offset: number, limit: number) => ({
  items: rows.slice(offset, offset + limit),
  total: rows.length,
  next_cursor: offset + limit < rows.length ? String(offset + limit) : null
});

const cursorOffset = (cursor: string | undefined): number => {
  const value = Number(cursor ?? "0");
  return Number.isInteger(value) && value >= 0 ? value : 0;
};

const json = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** Tables a saved query may see. Every workspace-owned one is copied filtered. */
const QUERY_TABLES = [
  "workspace",
  "source",
  "account",
  "usage_event",
  "invoice",
  "mission",
  "assignment",
  "task",
  "draft",
  "approval",
  "touch",
  "reply",
  "agent_finding",
  "agent_evidence_card",
  "agent_saved_query",
  "agent_data_issue",
  "agent_value_number",
  "agent_library_entry",
  "agent_mission_card",
  "policy_config",
  "play_catalog",
  "offer_catalog"
] as const;

export function createSqliteToolStore(db: DatabaseSync): ToolExecutor {
  const now = () => new Date().toISOString();
  const one = <T>(sql: string, ...args: unknown[]): T | undefined =>
    db.prepare(sql).get(...(args as never[])) as T | undefined;
  const all = <T>(sql: string, ...args: unknown[]): T[] =>
    db.prepare(sql).all(...(args as never[])) as T[];
  const policy = (key: string, fallback: string): string =>
    one<{ value: string }>("SELECT value FROM policy_config WHERE key = ?", key)?.value ?? fallback;
  const mode = (workspaceId: string): string =>
    one<{ mode: string }>("SELECT mode FROM workspace WHERE id = ?", workspaceId)?.mode ?? "live";

  /* ---------------------------------------------------------------- brain */
  function searchSources(workspaceId: string, input: { query: string; limit?: number; cursor?: string }) {
    const items: Array<{
      source_document_id: string;
      chunk_id: string;
      excerpt: string;
      is_third_party: boolean;
      simulated: boolean;
    }> = [];
    const simulated = mode(workspaceId) === "sample";
    const doc = (kind: string) => stableUuid(`source/${workspaceId}/${kind}`);
    const chunk = (kind: string, id: string) => stableUuid(`chunk/${workspaceId}/${kind}/${id}`);

    for (const row of all<{ id: string; alias: string; seats: number; signed_up_at: string; activated_at: string | null; cohort: string }>(
      "SELECT id, alias, seats, signed_up_at, activated_at, cohort FROM account WHERE workspace_id = ? ORDER BY alias",
      workspaceId
    )) {
      items.push({
        source_document_id: doc("crm"),
        chunk_id: chunk("crm", row.id),
        excerpt: `Account ${row.alias}: ${row.seats} seat(s), signed up ${row.signed_up_at}, activated ${row.activated_at ?? "never"}, cohort ${row.cohort}.`,
        is_third_party: false,
        simulated
      });
    }
    for (const row of all<{ id: string; alias: string; kind: string; occurred_at: string }>(
      "SELECT e.id, a.alias, e.kind, e.occurred_at FROM usage_event e JOIN account a ON a.id = e.account_id WHERE e.workspace_id = ? ORDER BY e.occurred_at",
      workspaceId
    )) {
      items.push({
        source_document_id: doc("usage"),
        chunk_id: chunk("usage", row.id),
        excerpt: `Usage event ${row.kind} for ${row.alias} at ${row.occurred_at}.`,
        is_third_party: false,
        simulated
      });
    }
    for (const row of all<{ id: string; alias: string; amount_cents: number; period: string; issued_at: string }>(
      "SELECT i.id, a.alias, i.amount_cents, i.period, i.issued_at FROM invoice i JOIN account a ON a.id = i.account_id WHERE i.workspace_id = ? ORDER BY i.issued_at",
      workspaceId
    )) {
      items.push({
        source_document_id: doc("billing"),
        chunk_id: chunk("billing", row.id),
        excerpt: `Invoice for ${row.alias}: ${(row.amount_cents / 100).toFixed(2)} per ${row.period}, issued ${row.issued_at}.`,
        is_third_party: false,
        simulated
      });
    }
    for (const row of all<{ id: string; alias: string; kind: string; occurred_at: string; body: string | null }>(
      "SELECT r.id, a.alias, r.kind, r.occurred_at, r.body FROM reply r JOIN account a ON a.id = r.account_id WHERE r.workspace_id = ? ORDER BY r.occurred_at",
      workspaceId
    )) {
      items.push({
        source_document_id: doc("reply"),
        chunk_id: chunk("reply", row.id),
        excerpt: `Reply (${row.kind}) from ${row.alias} at ${row.occurred_at}: ${(row.body ?? "").slice(0, 300)}`,
        // Inbound mail is written by the outside world.
        is_third_party: true,
        simulated
      });
    }

    const tokens = input.query.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
    const matched = tokens.length === 0
      ? items
      : items.filter((item) => tokens.some((token) => item.excerpt.toLowerCase().includes(token)));
    const offset = cursorOffset(input.cursor);
    const result = page(matched, offset, input.limit ?? 20);
    return ok(result);
  }

  function proposeFact(workspaceId: string, input: Record<string, unknown>) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO agent_brain_fact (id, workspace_id, section, kind, statement, citations_json,
         trust_source_document_id, from_third_party_text, simulated, state, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'inferred', ?)`
    ).run(
      id,
      workspaceId,
      String(input.section),
      String(input.kind),
      String(input.statement),
      JSON.stringify(input.citations),
      (input.trust_source_document_id as string | undefined) ?? null,
      input.from_third_party_text === true ? 1 : 0,
      input.simulated === true ? 1 : 0,
      now()
    );
    return ok({ fact_id: id, fact_version_id: id, state: "inferred" as const });
  }

  function requestConfirmation(workspaceId: string, input: Record<string, unknown>) {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO agent_confirmation_request (id, workspace_id, fact_ids_json, reason, state, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
    ).run(id, workspaceId, JSON.stringify(input.fact_version_ids), String(input.reason), now());
    return ok({ confirmation_request_id: id });
  }

  function addProofItem(workspaceId: string, input: Record<string, unknown>) {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO agent_proof_item (id, workspace_id, source_document_id, permission_ref, segment_tags_json, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, workspaceId, String(input.source_document_id), String(input.permission_ref), JSON.stringify(input.segment_tags), String(input.summary), now());
    return ok({ proof_item_id: id });
  }

  function tagText(workspaceId: string, input: { chunk_id: string; tags: Array<{ objection_key: string; label: string }> }) {
    let count = 0;
    for (const tag of input.tags) {
      db.prepare(
        "INSERT INTO agent_text_tag (id, workspace_id, chunk_id, objection_key, label, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(randomUUID(), workspaceId, input.chunk_id, tag.objection_key, tag.label, now());
      count += 1;
    }
    return ok({ tag_count: count });
  }

  function commitVersion(workspaceId: string, input: { builder_run_ids: string[]; inputs_hash: string }) {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO agent_brain_version (id, workspace_id, builder_run_ids_json, inputs_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(id, workspaceId, JSON.stringify(input.builder_run_ids), input.inputs_hash, now());
    return ok({ brain_version_id: id });
  }

  /* ----------------------------------------------------------- diagnostics */
  function runSavedQuery(workspaceId: string, input: { query_id: string; params?: Record<string, string | number | boolean> }) {
    const saved = one<{ sql: string; state: string }>(
      "SELECT sql, state FROM agent_saved_query WHERE query_id = ? AND workspace_id = ?",
      input.query_id,
      workspaceId
    );
    if (!saved) {
      return bad("E_STATE_CONFLICT", "No saved query with that id exists in this workspace", "no query ran");
    }
    let result: { columns: Array<{ name: string; type: string }>; rows: Array<Record<string, unknown>> };
    try {
      result = runIsolated(db, workspaceId, saved.sql, input.params ?? {});
    } catch (error) {
      return bad("E_VALIDATION", `The saved query failed: ${error instanceof Error ? error.message : String(error)}`, "nothing was written");
    }
    const sourceAsOf =
      one<{ as_of: string | null }>("SELECT MAX(as_of) AS as_of FROM source WHERE workspace_id = ?", workspaceId)?.as_of ??
      one<{ as_of: string }>("SELECT as_of FROM workspace WHERE id = ?", workspaceId)?.as_of ??
      now();
    const totalRows = result.rows.length;
    return ok({
      query_id: input.query_id,
      manifest_hash: sha256(JSON.stringify({ query_id: input.query_id, sql: saved.sql, columns: result.columns })),
      metric_contract_version: policy("metric.version", "1.0.0"),
      source_as_of: sourceAsOf,
      columns: result.columns,
      rows: result.rows.slice(0, 500),
      total_rows: totalRows,
      result_hash: sha256(JSON.stringify(result.rows)),
      simulated: mode(workspaceId) === "sample"
    });
  }

  function proposeQuery(workspaceId: string, input: { diagnostic_id: string; title: string; rationale: string; sql: string; params_schema: Record<string, unknown> }) {
    const queryId = sha256(input.sql);
    const existing = one<{ proposal_id: string }>(
      "SELECT proposal_id FROM agent_saved_query WHERE query_id = ? AND workspace_id = ?",
      queryId,
      workspaceId
    );
    if (existing) return ok({ query_proposal_id: existing.proposal_id, state: "proposed" as const });
    const proposalId = randomUUID();
    db.prepare(
      `INSERT INTO agent_saved_query (query_id, proposal_id, workspace_id, diagnostic_id, title, rationale, sql,
         params_schema_json, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?)`
    ).run(queryId, proposalId, workspaceId, input.diagnostic_id, input.title, input.rationale, input.sql, JSON.stringify(input.params_schema), now());
    return ok({ query_proposal_id: proposalId, state: "proposed" as const });
  }

  function writeFinding(workspaceId: string, input: { diagnostic_id: string; query_id: string; explanation: string; slots: unknown[]; simulated: boolean }) {
    const id = randomUUID();
    const rank = (one<{ rank: number }>("SELECT MAX(rank) AS rank FROM agent_finding WHERE workspace_id = ?", workspaceId)?.rank ?? 0) + 1;
    const activated = one<{ n: number }>(
      "SELECT COUNT(*) AS n FROM account WHERE workspace_id = ? AND activated_at IS NOT NULL",
      workspaceId
    )?.n ?? 0;
    const paying = one<{ n: number }>(
      "SELECT COUNT(DISTINCT account_id) AS n FROM invoice WHERE workspace_id = ?",
      workspaceId
    )?.n ?? 0;
    const conversionState = paying > 0 ? "activated_not_paying" : activated > 0 ? "activated_not_paying" : "new";
    const segment = one<{ cohort: string }>(
      "SELECT cohort FROM account WHERE workspace_id = ? ORDER BY signed_up_at DESC LIMIT 1",
      workspaceId
    )?.cohort;
    const title = input.explanation.split(/[.!?]\s/)[0]!.slice(0, 200);
    db.prepare(
      `INSERT INTO agent_finding (id, workspace_id, diagnostic_id, query_id, explanation, slots_json, simulated,
         rank, segment_id, conversion_state, title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      workspaceId,
      input.diagnostic_id,
      input.query_id,
      input.explanation,
      JSON.stringify(input.slots),
      input.simulated ? 1 : 0,
      rank,
      plainId(segment ?? "all-accounts"),
      conversionState,
      title.length > 0 ? title : input.explanation.slice(0, 200),
      now()
    );
    return ok({ finding_id: id });
  }

  function writeEvidenceCard(workspaceId: string, input: { finding_id: string; query_id: string; stalled_step: string; slots: unknown[] }) {
    const finding = one<{ id: string }>("SELECT id FROM agent_finding WHERE id = ? AND workspace_id = ?", input.finding_id, workspaceId);
    if (!finding) return bad("E_STATE_CONFLICT", "The finding does not exist in this workspace", "no evidence card was written");
    const id = randomUUID();
    db.prepare(
      "INSERT INTO agent_evidence_card (id, workspace_id, finding_id, query_id, stalled_step, slots_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, workspaceId, input.finding_id, input.query_id, input.stalled_step, JSON.stringify(input.slots), now());
    return ok({ evidence_card_id: id });
  }

  function writeValueNumbers(workspaceId: string, input: { query_id: string; values: Array<{ name: string; slot: unknown }> }) {
    for (const value of input.values) {
      db.prepare(
        "INSERT INTO agent_value_number (id, workspace_id, query_id, name, slot_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(randomUUID(), workspaceId, input.query_id, value.name, JSON.stringify(value.slot), now());
    }
    return ok({ count: input.values.length });
  }

  function raiseDataIssue(workspaceId: string, input: { kind: string; detail: string; query_id?: string }) {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO agent_data_issue (id, workspace_id, kind, detail, query_id, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(id, workspaceId, input.kind, input.detail, input.query_id ?? null, now());
    return ok({ data_issue_id: id });
  }

  /* --------------------------------------------------------------- missions */
  function getRankedFindings(workspaceId: string, input: { limit?: number; cursor?: string }) {
    const rows = all<{ id: string; diagnostic_id: string; rank: number; title: string; conversion_state: string; segment_id: string; simulated: number }>(
      "SELECT id, diagnostic_id, rank, title, conversion_state, segment_id, simulated FROM agent_finding WHERE workspace_id = ? ORDER BY rank",
      workspaceId
    ).map((row) => ({
      finding_id: row.id,
      diagnostic_id: row.diagnostic_id,
      rank: row.rank,
      title: row.title,
      conversion_state: row.conversion_state,
      segment_id: row.segment_id,
      simulated: row.simulated === 1
    }));
    return ok(page(rows, cursorOffset(input.cursor), input.limit ?? 20));
  }

  function getMeasurability(workspaceId: string, input: { finding_id: string }) {
    const finding = one<{ id: string }>("SELECT id FROM agent_finding WHERE id = ? AND workspace_id = ?", input.finding_id, workspaceId);
    if (!finding) return bad("E_STATE_CONFLICT", "The finding does not exist in this workspace", "no measurability was returned");
    const eligible = one<{ n: number }>("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?", workspaceId)?.n ?? 0;
    const activated = one<{ n: number }>("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ? AND activated_at IS NOT NULL", workspaceId)?.n ?? 0;
    const p0 = eligible === 0 ? 0 : activated / eligible;
    // 80 % power, two-sided 5 %: about 7.85 * p(1-p) / n as an absolute lift.
    const provable = eligible === 0 ? 0 : Math.round(((2.8 * Math.sqrt(2 * Math.max(p0 * (1 - p0), 0.01))) / Math.sqrt(eligible)) * 1000) / 10;
    const runs = Math.max(1, Math.ceil(provable === 0 ? 4 : Math.min(20, 0.1 / Math.max(provable / 100, 0.001))));
    const band = forecastBand(input.finding_id, p0, eligible);
    return ok({
      finding_id: input.finding_id,
      eligible_accounts: eligible,
      baseline_p0: Math.round(p0 * 1000) / 1000,
      provable_lift_points: provable,
      runs_needed: runs,
      forecast_bands: [band]
    });
  }

  function forecastBand(findingId: string, p0: number, eligible: number) {
    const low = Math.max(0, Math.round((p0 * 100) * 10) / 10);
    const high = Math.round((low + Math.max(0.5, (2.8 * Math.sqrt(Math.max(p0 * (1 - p0), 0.01) / Math.max(eligible, 1))) * 100)) * 10) / 10;
    return {
      forecast_band_id: `${findingId.slice(0, 8).toLowerCase().replace(/[^a-z0-9]/g, "0")}-band`,
      low_points: low,
      high_points: high,
      basis: `${eligible} eligible accounts at baseline ${(p0 * 100).toFixed(1)}%; 80% power, two-sided 5%.`
    };
  }

  function getLibrary(workspaceId: string, input: { play_id?: string; segment_id?: string; limit?: number; cursor?: string }) {
    const rows = all<{ id: string; mission_id: string; play_id: string; segment_id: string; label: string; lesson: string; forecast_hit: number | null }>(
      `SELECT id, mission_id, play_id, segment_id, label, lesson, forecast_hit FROM agent_library_entry
        WHERE workspace_id = ? ${input.play_id ? "AND play_id = ?" : ""} ${input.segment_id ? "AND segment_id = ?" : ""}
        ORDER BY created_at DESC`,
      workspaceId,
      ...[input.play_id, input.segment_id].filter((v): v is string => typeof v === "string")
    ).map((row) => ({
      library_entry_id: row.id,
      mission_id: row.mission_id,
      play_id: row.play_id,
      label: row.label,
      forecast_hit: row.forecast_hit === null ? null : row.forecast_hit === 1,
      lesson: row.lesson
    }));
    return ok(page(rows, cursorOffset(input.cursor), input.limit ?? 20));
  }

  function getOfferMenu() {
    const plays = all<{ play_id: string; name: string; conversion_states_json: string; requires_offer: number }>(
      "SELECT play_id, name, conversion_states_json, requires_offer FROM play_catalog ORDER BY play_id"
    ).map((row) => ({
      play_id: row.play_id,
      name: row.name,
      conversion_states: (json(row.conversion_states_json) as string[] | null) ?? [],
      requires_offer: row.requires_offer === 1
    }));
    const offers = all<{ offer_id: string; kind: string; cap_description: string }>(
      "SELECT offer_id, kind, cap_description FROM offer_catalog ORDER BY offer_id"
    ).map((row) => ({ offer_id: row.offer_id, kind: row.kind, cap_description: row.cap_description }));
    return ok({ plays, offers });
  }

  function missionRows(workspaceId: string, missionId?: string) {
    return all<{ id: string; status: string; segment: string }>(
      `SELECT id, status, segment FROM mission WHERE workspace_id = ? ${missionId ? "AND id = ?" : ""} ORDER BY position`,
      workspaceId,
      ...(missionId ? [missionId] : [])
    );
  }

  function getMissionResult(workspaceId: string, input: { mission_id: string }) {
    const mission = one<{ id: string; status: string; forecast_lift: number }>(
      "SELECT id, status, forecast_lift FROM mission WHERE id = ? AND workspace_id = ?",
      input.mission_id,
      workspaceId
    );
    if (!mission) return bad("E_STATE_CONFLICT", "The mission does not exist in this workspace", "no result was returned");
    const card = one<{ forecast_band_id: string }>(
      "SELECT forecast_band_id FROM agent_mission_card WHERE mission_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 1",
      input.mission_id,
      workspaceId
    );
    const arms = all<{ arm: string; n: number; paid: number }>(
      `SELECT a.arm, COUNT(*) AS n, SUM(CASE WHEN i.account_id IS NULL THEN 0 ELSE 1 END) AS paid
         FROM assignment a LEFT JOIN (SELECT DISTINCT account_id FROM invoice) i ON i.account_id = a.account_id
        WHERE a.mission_id = ? GROUP BY a.arm`,
      input.mission_id
    );
    const rate = (arm: string) => {
      const row = arms.find((a) => a.arm === arm);
      return row && row.n > 0 ? row.paid / row.n : null;
    };
    const treatment = rate("treatment");
    const control = rate("control");
    const closed = mission.status === "closed";
    const liftPoints = treatment !== null && control !== null ? (treatment - control) * 100 : null;
    const band = card ? forecastBand(card.forecast_band_id, 0, 1) : null;
    const label = !closed || liftPoints === null
      ? "pending"
      : liftPoints > 1
        ? "attributed"
        : liftPoints > 0
          ? "directional"
          : liftPoints < -1
            ? "negative"
            : "inconclusive";
    const hit = closed && liftPoints !== null && band !== null
      ? liftPoints >= band.low_points && liftPoints <= band.high_points
      : null;
    return ok({
      mission_id: input.mission_id,
      label,
      stage: closed ? "final" : mission.status === "running" ? "provisional" : "open",
      forecast_band_id: card?.forecast_band_id ?? null,
      forecast_hit: hit
    });
  }

  function getMissionStatus(workspaceId: string, input: { mission_id?: string }) {
    const rows = missionRows(workspaceId, input.mission_id).map((mission) => {
      const card = one<{ play_id: string }>(
        "SELECT play_id FROM agent_mission_card WHERE mission_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 1",
        mission.id,
        workspaceId
      );
      return {
        mission_id: mission.id,
        type: "execute" as const,
        status: mission.status,
        play_id: card?.play_id ?? "activation-nudge"
      };
    });
    return ok({ missions: rows });
  }

  function getLedgerTotals(workspaceId: string, input: { mission_id: string }) {
    const mission = one<{ id: string }>("SELECT id FROM mission WHERE id = ? AND workspace_id = ?", input.mission_id, workspaceId);
    if (!mission) return bad("E_STATE_CONFLICT", "The mission does not exist in this workspace", "no totals were returned");
    const count = (sql: string): number => one<{ n: number }>(sql, input.mission_id, workspaceId)?.n ?? 0;
    return ok({
      mission_id: input.mission_id,
      planned: count("SELECT COUNT(*) AS n FROM task WHERE mission_id = ? AND workspace_id = ?"),
      active: count("SELECT COUNT(*) AS n FROM touch WHERE mission_id = ? AND workspace_id = ?"),
      waiting: count("SELECT COUNT(*) AS n FROM approval WHERE mission_id = ? AND workspace_id = ? AND state IN ('queued','approved')"),
      handed_off: count("SELECT COUNT(*) AS n FROM approval WHERE mission_id = ? AND workspace_id = ? AND state = 'revoked'"),
      closed: count(
        "SELECT COUNT(DISTINCT t.id) AS n FROM touch t JOIN reply r ON r.touch_id = t.id WHERE t.mission_id = ? AND t.workspace_id = ?"
      )
    });
  }

  function getVerdictTotals(workspaceId: string, input: { mission_id: string }) {
    const rows = all<{ decision: string; verdict_json: string }>(
      `SELECT v.decision, v.verdict_json FROM agent_verdict v
         JOIN draft d ON d.id = v.draft_id
        WHERE d.mission_id = ? AND d.workspace_id = ?`,
      input.mission_id,
      workspaceId
    );
    const byRule: Record<string, number> = {};
    for (const row of rows) {
      const rule = (json(row.verdict_json) as { rule?: string } | null)?.rule;
      if (typeof rule === "string") byRule[rule] = (byRule[rule] ?? 0) + 1;
    }
    return ok({
      passed: rows.filter((r) => r.decision === "pass").length,
      revised: rows.filter((r) => r.decision === "revise").length,
      blocked: rows.filter((r) => r.decision === "block").length,
      by_rule: byRule
    });
  }

  function createMissionCard(workspaceId: string, input: Record<string, unknown>) {
    const finding = one<{ id: string }>("SELECT id FROM agent_finding WHERE id = ? AND workspace_id = ?", String(input.finding_id), workspaceId);
    if (!finding) return bad("E_VALIDATION", "The finding does not exist in this workspace", "no mission was created");
    const missionId = randomUUID();
    const cardId = randomUUID();
    const at = now();
    const position = (one<{ p: number }>("SELECT MAX(position) AS p FROM mission WHERE workspace_id = ?", workspaceId)?.p ?? 0) + 1;
    const windowStart = policy("finding.window_start", at);
    const windowEnd = policy("finding.window_end", at);
    const holdout = Number(policy("holdout.default_share", "0.1"));
    const eligible = one<{ n: number }>("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?", workspaceId)?.n ?? 0;
    const activated = one<{ n: number }>("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ? AND activated_at IS NOT NULL", workspaceId)?.n ?? 0;
    const p0 = eligible === 0 ? 0 : activated / eligible;
    const band = forecastBand(cardId, p0, eligible);
    const forecastLift = Math.round(((band.low_points + band.high_points) / 2) * 10) / 10;
    const detectable = Math.round(((2.8 * Math.sqrt(2 * Math.max(p0 * (1 - p0), 0.01))) / Math.sqrt(Math.max(eligible, 1))) * 1000) / 10;
    const plan = input.plan as Record<string, unknown>;
    const skipReason = (input.skip_reason as string | null) ?? null;
    db.prepare(
      `INSERT INTO mission (id, workspace_id, position, status, goal, trigger_code, tool, tool_args, tool_result, reason,
         segment, segment_rule, metric, window_label, window_start, window_end, forecast_lift, detectable_lift,
         comparison, holdout_share, decline_reason, created_at, confirmed_at, declined_at, closed_at)
       VALUES (?, ?, ?, 'proposed', ?, 'orchestrator', 'create_mission_card', ?, '', ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, NULL)`
    ).run(
      missionId,
      workspaceId,
      position,
      String(input.hypothesis),
      JSON.stringify({ play_id: input.play_id, offer_id: input.offer_id ?? null, finding_id: input.finding_id }),
      String((input.grounds as { judgement: string }).judgement),
      String(input.segment_id),
      String(input.metric_id),
      `${windowStart} to ${windowEnd}`,
      windowStart,
      windowEnd,
      forecastLift,
      detectable,
      skipReason ?? "Measured against the holdout; provisional until the window closes.",
      holdout,
      at
    );
    db.prepare(
      `INSERT INTO agent_mission_card (id, workspace_id, mission_id, finding_id, hypothesis, conversion_state, play_id,
         offer_id, metric_id, segment_id, forecast_band_id, plan_json, skip_reason, grounds_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?)`
    ).run(
      cardId,
      workspaceId,
      missionId,
      String(input.finding_id),
      String(input.hypothesis),
      String(input.conversion_state),
      String(input.play_id),
      (input.offer_id as string | null) ?? null,
      String(input.metric_id),
      String(input.segment_id),
      String(input.forecast_band_id),
      JSON.stringify(plan),
      skipReason,
      JSON.stringify(input.grounds),
      at
    );
    return ok({ mission_card_id: cardId, mission_id: missionId, status: "proposed" as const });
  }

  function writeLibraryEntry(workspaceId: string, input: { mission_id: string; lesson: string; play_id: string; segment_id: string }) {
    const mission = one<{ id: string }>("SELECT id FROM mission WHERE id = ? AND workspace_id = ?", input.mission_id, workspaceId);
    if (!mission) return bad("E_VALIDATION", "The mission does not exist in this workspace", "no library entry was written");
    const id = randomUUID();
    db.prepare(
      `INSERT INTO agent_library_entry (id, workspace_id, mission_id, play_id, segment_id, label, lesson, forecast_hit, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, workspaceId, input.mission_id, input.play_id, input.segment_id, plainId(input.play_id).slice(0, 60), input.lesson, null, now());
    return ok({ library_entry_id: id });
  }

  function flagMission(workspaceId: string, input: { mission_id?: string; reason: string; detail: string }) {
    const id = randomUUID();
    if (input.mission_id) {
      const mission = one<{ id: string }>("SELECT id FROM mission WHERE id = ? AND workspace_id = ?", input.mission_id, workspaceId);
      if (!mission) return bad("E_VALIDATION", "The mission does not exist in this workspace", "no flag was written");
    }
    db.prepare(
      "INSERT INTO agent_mission_flag (id, workspace_id, mission_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(id, workspaceId, input.mission_id ?? null, input.reason, input.detail, now());
    return ok({ flag_id: id });
  }

  /* ---------------------------------------------------------------- execute */
  return {
    async execute(context: ToolExecutionContext): Promise<ContractResult<unknown>> {
      const workspaceId = context.claims.workspace_id;
      const input = context.input as Record<string, unknown>;
      switch (context.tool) {
        case "search_sources":
          return searchSources(workspaceId, input as { query: string; limit?: number; cursor?: string });
        case "propose_fact":
          return proposeFact(workspaceId, input);
        case "request_confirmation":
          return requestConfirmation(workspaceId, input);
        case "add_proof_item":
          return addProofItem(workspaceId, input);
        case "tag_text":
          return tagText(workspaceId, input as { chunk_id: string; tags: Array<{ objection_key: string; label: string }> });
        case "commit_version":
          return commitVersion(workspaceId, input as { builder_run_ids: string[]; inputs_hash: string });
        case "run_saved_query":
          return runSavedQuery(workspaceId, input as { query_id: string; params?: Record<string, string | number | boolean> });
        case "propose_query":
          return proposeQuery(workspaceId, input as { diagnostic_id: string; title: string; rationale: string; sql: string; params_schema: Record<string, unknown> });
        case "write_finding":
          return writeFinding(workspaceId, input as { diagnostic_id: string; query_id: string; explanation: string; slots: unknown[]; simulated: boolean });
        case "write_evidence_card":
          return writeEvidenceCard(workspaceId, input as { finding_id: string; query_id: string; stalled_step: string; slots: unknown[] });
        case "write_value_numbers":
          return writeValueNumbers(workspaceId, input as { query_id: string; values: Array<{ name: string; slot: unknown }> });
        case "raise_data_issue":
          return raiseDataIssue(workspaceId, input as { kind: string; detail: string; query_id?: string });
        case "get_ranked_findings":
          return getRankedFindings(workspaceId, input as { limit?: number; cursor?: string });
        case "get_measurability":
          return getMeasurability(workspaceId, input as { finding_id: string });
        case "get_library":
          return getLibrary(workspaceId, input as { play_id?: string; segment_id?: string; limit?: number; cursor?: string });
        case "get_offer_menu":
          return getOfferMenu();
        case "get_mission_result":
          return getMissionResult(workspaceId, input as { mission_id: string });
        case "get_mission_status":
          return getMissionStatus(workspaceId, input as { mission_id?: string });
        case "get_ledger_totals":
          return getLedgerTotals(workspaceId, input as { mission_id: string });
        case "get_verdict_totals":
          return getVerdictTotals(workspaceId, input as { mission_id: string });
        case "create_mission_card":
          return createMissionCard(workspaceId, input);
        case "write_library_entry":
          return writeLibraryEntry(workspaceId, input as { mission_id: string; lesson: string; play_id: string; segment_id: string });
        case "flag_mission":
          return flagMission(workspaceId, input as { mission_id?: string; reason: string; detail: string });
        default:
          return bad(
            "E_SCOPE_DENIED",
            `${context.tool} is not served by the product tool store yet`,
            "no unhandled tool ran"
          );
      }
    }
  };
}

/**
 * Run stored SQL against a throwaway database containing only this workspace's
 * rows. Read-only by pragma, with an authorizer that refuses anything but
 * SELECT/READ/FUNCTION/RECURSIVE so ATTACH or PRAGMA cannot escape.
 */
export function runIsolated(
  db: DatabaseSync,
  workspaceId: string,
  sql: string,
  params: Record<string, string | number | boolean>
): { columns: Array<{ name: string; type: string }>; rows: Array<Record<string, unknown>> } {
  const trimmed = sql.trim().replace(/;\s*$/, "");
  if (trimmed.includes(";")) throw new Error("only one statement is allowed");
  if (!/^(select|with)\b/i.test(trimmed)) throw new Error("only SELECT queries are allowed");

  const sandbox = new DatabaseSync(":memory:");
  try {
    for (const table of QUERY_TABLES) {
      const definition = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table) as { sql?: string } | undefined;
      if (!definition?.sql) continue;
      sandbox.exec(definition.sql);
      const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
      const scoped = columns.includes("workspace_id");
      const rows = scoped
        ? db.prepare(`SELECT * FROM ${table} WHERE workspace_id = ?`).all(workspaceId)
        : db.prepare(`SELECT * FROM ${table}`).all();
      if (rows.length === 0) continue;
      const placeholders = columns.map(() => "?").join(", ");
      const insert = sandbox.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`);
      for (const row of rows as Array<Record<string, unknown>>) insert.run(...(columns.map((c) => row[c]) as never[]));
    }

    sandbox.exec("PRAGMA query_only = ON;");
    const guarded = sandbox as unknown as {
      setAuthorizer(callback: (code: number) => number): void;
    };
    guarded.setAuthorizer((code) => {
      // SQLITE_SELECT 21, SQLITE_READ 20, SQLITE_FUNCTION 31, SQLITE_RECURSIVE 33
      return code === 21 || code === 20 || code === 31 || code === 33 ? 0 : 1;
    });

    const statement = sandbox.prepare(trimmed) as unknown as {
      all(params?: Record<string, string | number | boolean>): Array<Record<string, unknown>>;
      columns?(): Array<{ name: string; type: string | null }>;
    };
    const usedParams: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(params)) {
      if (new RegExp(`[:@$]${key}\\b`).test(trimmed)) usedParams[key] = value;
    }
    const rawRows = statement.all(usedParams);

    let columns: Array<{ name: string; type: string }> = [];
    if (typeof statement.columns === "function") {
      columns = statement.columns().map((column) => ({ name: column.name, type: column.type ?? "any" }));
    } else if (rawRows[0]) {
      columns = Object.entries(rawRows[0]).map(([name, value]) => ({ name, type: typeof value }));
    }
    return { columns, rows: rawRows };
  } finally {
    sandbox.close();
  }
}
