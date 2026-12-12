import { DatabaseSync } from "node:sqlite";

/**
 * SQLite schema (real DDL) and idempotent migration runner.
 *
 * One writer per table is enforced by construction: the only writer is the
 * command layer in `commands.ts` under a single connection. Tables carry the
 * writer role in comments so a future multi-process deployment keeps the
 * INV-19 boundary visible.
 *
 * The database is the product store, not a fixture: every seed row is inserted
 * through `seed.ts`, and every displayed number is SELECTed through
 * `queries.ts` (ND-04 / DQD-03).
 */

export type Migration = { version: number; name: string; sql: string };

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial product schema",
    sql: `
      -- writer: workspace_owner (API command layer)
      CREATE TABLE workspace (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        founder TEXT NOT NULL,
        plan TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('sample','live')),
        as_of TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        baseline_frozen_at TEXT,
        fixture_id TEXT NOT NULL,
        rng_seed TEXT NOT NULL,
        fixture_sha256 TEXT NOT NULL,
        database_path TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- writer: connector_ingest
      CREATE TABLE source (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        kind TEXT NOT NULL CHECK (kind IN ('crm','usage','billing')),
        label TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        match_rate REAL NOT NULL,
        as_of TEXT NOT NULL,
        position INTEGER NOT NULL,
        weakest INTEGER NOT NULL DEFAULT 0
      );

      -- writer: connector_ingest
      CREATE TABLE account (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        alias TEXT NOT NULL,
        seats INTEGER NOT NULL CHECK (seats > 0),
        signed_up_at TEXT NOT NULL,
        activated_at TEXT,
        cohort TEXT NOT NULL CHECK (cohort IN ('window','outside')),
        source_as_of TEXT NOT NULL,
        UNIQUE (workspace_id, alias)
      );
      CREATE INDEX idx_account_cohort ON account (workspace_id, cohort);
      CREATE INDEX idx_account_signup ON account (workspace_id, signed_up_at);

      -- writer: connector_ingest
      CREATE TABLE usage_event (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        kind TEXT NOT NULL CHECK (kind IN ('signup','dashboard_open','project_created','paid','email_sent','email_replied')),
        occurred_at TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX idx_event_account_kind ON usage_event (account_id, kind, occurred_at);
      CREATE INDEX idx_event_window ON usage_event (workspace_id, occurred_at);

      -- writer: connector_ingest
      CREATE TABLE invoice (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        amount_cents INTEGER NOT NULL,
        period TEXT NOT NULL,
        issued_at TEXT NOT NULL
      );

      -- writer: brain (fact versioning)
      CREATE TABLE fact (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        position INTEGER NOT NULL,
        statement TEXT NOT NULL,
        source_label TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        trust TEXT NOT NULL CHECK (trust IN ('verified source','inferred','rejected source')),
        mapping_activation TEXT NOT NULL,
        mapping_paid TEXT NOT NULL,
        metric_version TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('proposed','confirmed','rejected')),
        updated_at TEXT NOT NULL
      );

      -- writer: orchestrator
      CREATE TABLE mission (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        position INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('proposed','confirmed','declined','running','closed')),
        goal TEXT NOT NULL,
        trigger_code TEXT NOT NULL,
        tool TEXT NOT NULL,
        tool_args TEXT NOT NULL,
        tool_result TEXT NOT NULL,
        reason TEXT NOT NULL,
        segment TEXT NOT NULL,
        segment_rule TEXT NOT NULL,
        metric TEXT NOT NULL,
        window_label TEXT NOT NULL,
        window_start TEXT NOT NULL,
        window_end TEXT NOT NULL,
        forecast_lift REAL NOT NULL,
        detectable_lift REAL NOT NULL,
        comparison TEXT NOT NULL,
        holdout_share REAL NOT NULL,
        decline_reason TEXT,
        created_at TEXT NOT NULL,
        confirmed_at TEXT,
        declined_at TEXT,
        closed_at TEXT
      );

      -- writer: measurement (split is written once, never reassigned)
      CREATE TABLE assignment (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL REFERENCES mission(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        arm TEXT NOT NULL CHECK (arm IN ('holdout','control','treatment')),
        assigned_at TEXT NOT NULL,
        UNIQUE (mission_id, account_id)
      );
      CREATE INDEX idx_assignment_arm ON assignment (mission_id, arm);

      -- writer: lead_followup
      CREATE TABLE task (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL REFERENCES mission(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        kind TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- writer: followup_writer
      CREATE TABLE draft (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL REFERENCES mission(id),
        recipient_alias TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        footer TEXT NOT NULL,
        claim_ledger TEXT NOT NULL,
        verdict_decision TEXT NOT NULL CHECK (verdict_decision IN ('pass','revise','block')),
        verdict_rule TEXT,
        verdict_offending TEXT NOT NULL DEFAULT '',
        verdict_excerpt TEXT NOT NULL DEFAULT '',
        verdict_reviewed_at TEXT NOT NULL,
        revision_json TEXT,
        created_at TEXT NOT NULL
      );

      -- writer: sender (approval record; the sender may only move state forward)
      CREATE TABLE approval (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL REFERENCES mission(id),
        draft_id TEXT NOT NULL REFERENCES draft(id),
        binding_hash TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        reminder_at TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('queued','approved','revoked','sent','expired')),
        approved_at TEXT,
        revoked_at TEXT,
        sent_at TEXT,
        undo_intent_id TEXT,
        second_intent_id TEXT
      );

      -- writer: sender
      CREATE TABLE approval_intent (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        approval_id TEXT NOT NULL REFERENCES approval(id),
        kind TEXT NOT NULL CHECK (kind IN ('initial','undo','second')),
        state TEXT NOT NULL,
        provider_message_id TEXT,
        created_at TEXT NOT NULL
      );

      -- writer: sender
      CREATE TABLE touch (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL REFERENCES mission(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        approval_id TEXT NOT NULL REFERENCES approval(id),
        sent_at TEXT NOT NULL,
        provider_message_id TEXT NOT NULL,
        UNIQUE (approval_id, account_id)
      );
      CREATE INDEX idx_touch_account ON touch (account_id, sent_at);

      -- writer: reply_intake
      CREATE TABLE reply (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        touch_id TEXT REFERENCES touch(id),
        kind TEXT NOT NULL CHECK (kind IN ('positive','neutral','unsubscribe','bounce','complaint')),
        body TEXT,
        occurred_at TEXT NOT NULL
      );

      -- writer: receipt_issuer (append-only hash chain)
      CREATE TABLE receipt (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        kind TEXT NOT NULL,
        query_key TEXT,
        subject_json TEXT NOT NULL,
        receipt_json TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        prev_hash TEXT,
        chain_hash TEXT NOT NULL,
        revision INTEGER NOT NULL,
        issued_at TEXT NOT NULL,
        simulated INTEGER NOT NULL
      );
      CREATE INDEX idx_receipt_chain ON receipt (workspace_id, chain_hash);
      CREATE INDEX idx_receipt_query ON receipt (workspace_id, query_key);

      -- writer: policy_owner
      CREATE TABLE policy_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- writer: workspace_owner
      CREATE TABLE decision_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT NOT NULL
      );
    `
  },
  {
    version: 2,
    name: "accounts, memberships and sessions",
    sql: `
      -- writer: identity
      CREATE TABLE app_user (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- writer: identity (membership grants a user access to a workspace)
      CREATE TABLE workspace_membership (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('owner','member')),
        created_at TEXT NOT NULL,
        UNIQUE (user_id, workspace_id)
      );
      CREATE INDEX idx_membership_workspace ON workspace_membership (workspace_id);

      -- writer: identity (only the SHA-256 hash of the cookie token is stored)
      CREATE TABLE session (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX idx_session_user ON session (user_id);
      CREATE INDEX idx_session_expiry ON session (expires_at);
    `
  },
  {
    version: 3,
    name: "source provenance, external ids and ingest keys",
    sql: `
      -- writer: connector_ingest (provenance for every imported source)
      ALTER TABLE source ADD COLUMN provider TEXT NOT NULL DEFAULT 'sample';
      ALTER TABLE source ADD COLUMN content_sha256 TEXT;
      ALTER TABLE source ADD COLUMN fetched_at TEXT;

      -- writer: connector_ingest (provider identity for idempotent upserts)
      ALTER TABLE account ADD COLUMN external_id TEXT;
      ALTER TABLE usage_event ADD COLUMN external_id TEXT;
      ALTER TABLE invoice ADD COLUMN external_id TEXT;
      CREATE UNIQUE INDEX idx_account_external ON account (workspace_id, external_id) WHERE external_id IS NOT NULL;
      CREATE UNIQUE INDEX idx_event_external ON usage_event (workspace_id, external_id) WHERE external_id IS NOT NULL;
      CREATE UNIQUE INDEX idx_invoice_external ON invoice (workspace_id, external_id) WHERE external_id IS NOT NULL;

      -- writer: identity (only the SHA-256 hash of an ingest key is stored)
      CREATE TABLE ingest_key (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        label TEXT NOT NULL,
        prefix TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        last_used_at TEXT,
        revoked_at TEXT
      );
      CREATE INDEX idx_ingest_key_workspace ON ingest_key (workspace_id);
    `
  },
  {
    version: 4,
    name: "durable job queue",
    sql: `
      -- writer: job_runner (claims with a lease; one row per unit of work)
      CREATE TABLE job (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        kind TEXT NOT NULL CHECK (kind IN
          ('approval_expiry','approval_reminder','mission_window','source_sync','send_retry','measurement_poll')),
        subject TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL CHECK (state IN ('queued','running','done','failed','cancelled')),
        run_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        locked_at TEXT,
        locked_by TEXT,
        last_error TEXT,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_job_due ON job (workspace_id, state, run_at);
      CREATE UNIQUE INDEX idx_job_identity ON job (workspace_id, kind, subject, run_at);
    `
  },
  {
    version: 5,
    name: "archived outbound messages",
    sql: `
      -- writer: sender (the exact MIME is archived before any delivery attempt)
      CREATE TABLE message (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        approval_id TEXT NOT NULL REFERENCES approval(id),
        account_id TEXT NOT NULL REFERENCES account(id),
        to_address TEXT NOT NULL,
        subject TEXT NOT NULL,
        mime TEXT NOT NULL,
        mime_sha256 TEXT NOT NULL,
        provider TEXT NOT NULL,
        provider_message_id TEXT,
        state TEXT NOT NULL CHECK (state IN ('archived','sent','failed')),
        error TEXT,
        created_at TEXT NOT NULL,
        sent_at TEXT
      );
      CREATE INDEX idx_message_workspace ON message (workspace_id, created_at);
      CREATE INDEX idx_message_approval ON message (approval_id);
    `
  },
  {
    version: 6,
    name: "agent run ledger",
    sql: `
      -- writer: agent_runtime (append-only run ledger; the domain contract is stored verbatim)
      CREATE TABLE agent_run (
        run_id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        agent TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open','closed')),
        started_at TEXT NOT NULL,
        closed_at TEXT,
        stop_reason TEXT,
        run_json TEXT NOT NULL
      );
      CREATE INDEX idx_agent_run_workspace ON agent_run (workspace_id, started_at);

      CREATE TABLE agent_run_step (
        run_id TEXT NOT NULL REFERENCES agent_run(run_id),
        step_index INTEGER NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ok','failed','skipped')),
        appended_at TEXT NOT NULL,
        step_json TEXT NOT NULL,
        detail_json TEXT,
        PRIMARY KEY (run_id, step_index)
      );

      CREATE TABLE agent_run_result (
        run_id TEXT PRIMARY KEY REFERENCES agent_run(run_id),
        result_json TEXT NOT NULL
      );

      CREATE TABLE agent_llm_call (
        llm_call_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES agent_run(run_id),
        workspace_id TEXT NOT NULL,
        agent TEXT NOT NULL,
        model_id TEXT NOT NULL,
        cost_usd REAL,
        called_at TEXT NOT NULL,
        call_json TEXT NOT NULL
      );

      CREATE TABLE agent_verdict (
        verdict_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES agent_run(run_id),
        draft_id TEXT NOT NULL,
        decision TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        verdict_json TEXT NOT NULL
      );
    `
  },
  {
    version: 7,
    name: "mailbox poll cursor",
    sql: `
      -- writer: measurement_poller (one row per workspace mailbox; UID high-water mark)
      CREATE TABLE mailbox_cursor (
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mailbox TEXT NOT NULL,
        uid_validity TEXT,
        last_uid INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, mailbox)
      );
    `
  },
  {
    version: 8,
    name: "agent-owned stores",
    sql: `
      -- writer: agent_runtime through the tool gateway (each agent writes only its own store).
      -- Brain store.
      CREATE TABLE agent_brain_fact (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        section TEXT NOT NULL,
        kind TEXT NOT NULL,
        statement TEXT NOT NULL,
        citations_json TEXT NOT NULL,
        trust_source_document_id TEXT,
        from_third_party_text INTEGER NOT NULL,
        simulated INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('inferred','confirmed','rejected','superseded')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_brain_fact_ws ON agent_brain_fact (workspace_id, section, state);

      CREATE TABLE agent_confirmation_request (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        fact_ids_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending','confirmed','rejected')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_proof_item (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        source_document_id TEXT NOT NULL,
        permission_ref TEXT NOT NULL,
        segment_tags_json TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_text_tag (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        chunk_id TEXT NOT NULL,
        objection_key TEXT NOT NULL,
        label TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_brain_version (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        builder_run_ids_json TEXT NOT NULL,
        inputs_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- Diagnostics store (saved queries, findings, evidence).
      CREATE TABLE agent_saved_query (
        query_id TEXT PRIMARY KEY,
        proposal_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        diagnostic_id TEXT NOT NULL,
        title TEXT NOT NULL,
        rationale TEXT NOT NULL,
        sql TEXT NOT NULL,
        params_schema_json TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('proposed','approved')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_finding (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        diagnostic_id TEXT NOT NULL,
        query_id TEXT NOT NULL,
        explanation TEXT NOT NULL,
        slots_json TEXT NOT NULL,
        simulated INTEGER NOT NULL,
        rank INTEGER NOT NULL,
        segment_id TEXT NOT NULL,
        conversion_state TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_agent_finding_ws ON agent_finding (workspace_id, rank);

      CREATE TABLE agent_evidence_card (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        finding_id TEXT NOT NULL REFERENCES agent_finding(id),
        query_id TEXT NOT NULL,
        stalled_step TEXT NOT NULL,
        slots_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_value_number (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        query_id TEXT NOT NULL,
        name TEXT NOT NULL,
        slot_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_data_issue (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        kind TEXT NOT NULL,
        detail TEXT NOT NULL,
        query_id TEXT,
        created_at TEXT NOT NULL
      );

      -- Missions and library store.
      CREATE TABLE agent_library_entry (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL,
        play_id TEXT NOT NULL,
        segment_id TEXT NOT NULL,
        label TEXT NOT NULL,
        lesson TEXT NOT NULL,
        forecast_hit INTEGER,
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_mission_card (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT NOT NULL,
        finding_id TEXT NOT NULL,
        hypothesis TEXT NOT NULL,
        conversion_state TEXT NOT NULL,
        play_id TEXT NOT NULL,
        offer_id TEXT,
        metric_id TEXT NOT NULL,
        segment_id TEXT NOT NULL,
        forecast_band_id TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        skip_reason TEXT,
        grounds_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('proposed','accepted','rejected')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE agent_mission_flag (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        mission_id TEXT,
        reason TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- Platform settings store: the play/offer menu the orchestrator chooses from.
      CREATE TABLE play_catalog (
        play_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        conversion_states_json TEXT NOT NULL,
        requires_offer INTEGER NOT NULL
      );
      CREATE TABLE offer_catalog (
        offer_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        cap_description TEXT NOT NULL
      );
      INSERT INTO play_catalog (play_id, name, conversion_states_json, requires_offer) VALUES
        ('activation-nudge','Activation nudge','["new"]',0),
        ('stall-followup','Stalled setup follow-up','["new","activated_not_paying"]',0),
        ('winback','Win-back','["gone_quiet"]',1);
      INSERT INTO offer_catalog (offer_id, kind, cap_description) VALUES
        ('starter-credit','credit','One starter credit per account, applied once.');
    `
  },
  {
    version: 9,
    name: "agent run job kind",
    sql: `
      -- writer: job_runner. SQLite cannot alter a CHECK, so the queue is rebuilt
      -- with the same columns and indexes plus the agent_run kind.
      CREATE TABLE job_next (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        kind TEXT NOT NULL CHECK (kind IN
          ('approval_expiry','approval_reminder','mission_window','source_sync','send_retry','measurement_poll','agent_run')),
        subject TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL CHECK (state IN ('queued','running','done','failed','cancelled')),
        run_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        locked_at TEXT,
        locked_by TEXT,
        last_error TEXT,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO job_next SELECT * FROM job;
      DROP TABLE job;
      ALTER TABLE job_next RENAME TO job;
      CREATE INDEX idx_job_due ON job (workspace_id, state, run_at);
      CREATE UNIQUE INDEX idx_job_identity ON job (workspace_id, kind, subject, run_at);
    `
  }
];

export function migrate(db: DatabaseSync): number {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migration (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );`);
  const applied = new Set(
    (db.prepare("SELECT version FROM schema_migration").all() as Array<{ version: number }>).map(
      (r) => r.version
    )
  );
  let count = 0;
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migration (version, name, applied_at) VALUES (?, ?, ?)").run(
        migration.version,
        migration.name,
        new Date().toISOString()
      );
      db.exec("COMMIT");
      count += 1;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return count;
}

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  migrate(db);
  return db;
}
