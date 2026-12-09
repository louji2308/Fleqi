import type { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { sha256Hex, uuidFromHex } from "./hash.js";
import { createEmptyWorkspace } from "./seed.js";
import type { WorkspaceError } from "./contract.js";

/**
 * Real accounts, sessions and workspace membership.
 *
 * Passwords are stored as scrypt hashes with a per-user random salt. Session
 * tokens are random and only their SHA-256 hash is stored, so a database read
 * cannot mint a live cookie. A session names exactly one user and one
 * workspace; every API route resolves the workspace from that session, never
 * from a request body.
 *
 * This is the identity foundation for P-6.1. Invitations and additional
 * workspaces are not implemented yet: the first account becomes the owner of
 * the existing workspace and later sign-ups are refused until invitations
 * exist. That limit is stated by the error, not hidden.
 */

export const SESSION_COOKIE = "fq_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const SCRYPT = { N: 16_384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AuthUser = { id: string; email: string; name: string };
export type SessionContext = {
  user: AuthUser;
  workspaceId: string;
  expiresAt: string;
  createdAt: string;
};

export type AuthResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: WorkspaceError };

function fail(
  code: WorkspaceError["code"],
  message: string,
  detail?: WorkspaceError["detail"]
): AuthResult<never> {
  return { ok: false, error: { code, message, ...(detail ? { detail } : {}) } };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem
  });
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("hex"),
    hash.toString("hex")
  ].join("$");
}

export function verifyPassword(stored: string, password: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltHex, hashHex] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function firstWorkspaceId(db: DatabaseSync): string | undefined {
  const row = db.prepare("SELECT id FROM workspace ORDER BY created_at LIMIT 1").get() as
    | { id: string }
    | undefined;
  return row?.id;
}

export function countUsers(db: DatabaseSync): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM app_user").get() as { n: number };
  return row.n;
}

function readUserByEmail(
  db: DatabaseSync,
  email: string
): { id: string; email: string; name: string; password_hash: string } | undefined {
  return db
    .prepare("SELECT id, email, name, password_hash FROM app_user WHERE email = ?")
    .get(normalizeEmail(email)) as
    | { id: string; email: string; name: string; password_hash: string }
    | undefined;
}

function workspaceForUser(db: DatabaseSync, userId: string): string | undefined {
  const row = db
    .prepare("SELECT workspace_id FROM workspace_membership WHERE user_id = ? ORDER BY created_at LIMIT 1")
    .get(userId) as { workspace_id: string } | undefined;
  return row?.workspace_id;
}

/**
 * Create the first owner account and its workspace.
 *
 * The workspace starts empty (`mode = live`, `fixture_id = none`): real data
 * arrives from a connected source, and the Kestrel sample is loaded only by an
 * explicit labelled action. Refuses once any account exists because invitations
 * are a separate, unbuilt flow; this is stated, not hidden.
 */
export function createAccount(
  db: DatabaseSync,
  input: { email: string; name: string; password: string; now?: string; workspaceName?: string }
): AuthResult<AuthUser & { workspaceId: string }> {
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  const now = input.now ?? new Date().toISOString();

  if (!EMAIL.test(email)) return fail("E_VALIDATION", "Enter a valid email address.");
  if (name.length < 2) return fail("E_VALIDATION", "Enter your name.");
  if (input.password.length < 10) {
    return fail("E_VALIDATION", "Use at least 10 characters for the password.");
  }
  if (readUserByEmail(db, email)) return fail("E_CONFLICT", "An account with that email already exists.");

  if (countUsers(db) > 0) {
    return fail("E_FORBIDDEN", "Sign-up is closed: invitations are not implemented yet.", {
      hint: "Ask the workspace owner to add you when invitations ship."
    });
  }

  const userId = uuidFromHex(sha256Hex(`fleqi/user/${email}`));
  const workspaceId = uuidFromHex(sha256Hex(`fleqi/workspace/${userId}`));
  const membershipId = uuidFromHex(sha256Hex(`fleqi/membership/${userId}/${workspaceId}`));
  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO app_user (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(userId, email, name, hashPassword(input.password), now);
    createEmptyWorkspace(db, {
      workspaceId,
      name: input.workspaceName?.trim() || `${name}'s workspace`,
      founder: name,
      now
    });
    db.prepare(
      "INSERT INTO workspace_membership (id, user_id, workspace_id, role, created_at) VALUES (?, ?, ?, 'owner', ?)"
    ).run(membershipId, userId, workspaceId, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { ok: true, value: { id: userId, email, name, workspaceId } };
}

function mintSession(db: DatabaseSync, userId: string, workspaceId: string, now: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(new Date(now).getTime() + SESSION_TTL_MS).toISOString();
  db.prepare(
    `INSERT INTO session (id, token_hash, user_id, workspace_id, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    uuidFromHex(sha256Hex(`fleqi/session/${token}`)),
    sha256Hex(token),
    userId,
    workspaceId,
    now,
    expiresAt,
    now
  );
  return { token, expiresAt };
}

export function signIn(
  db: DatabaseSync,
  input: { email: string; password: string; now?: string }
): AuthResult<SessionContext & { token: string }> {
  const now = input.now ?? new Date().toISOString();
  const user = readUserByEmail(db, input.email);
  if (!user || !verifyPassword(user.password_hash, input.password)) {
    return fail("E_FORBIDDEN", "Email or password is incorrect.");
  }
  const workspaceId = workspaceForUser(db, user.id);
  if (!workspaceId) return fail("E_FORBIDDEN", "This account has no workspace membership.");
  const { token, expiresAt } = mintSession(db, user.id, workspaceId, now);
  return {
    ok: true,
    value: {
      token,
      expiresAt,
      createdAt: now,
      workspaceId,
      user: { id: user.id, email: user.email, name: user.name }
    }
  };
}

/** Resolve a raw cookie token to its live session, refreshing last-seen. */
export function readSession(
  db: DatabaseSync,
  token: string,
  now = new Date().toISOString()
): SessionContext | undefined {
  if (!token) return undefined;
  const row = db
    .prepare(
      `SELECT s.id, s.expires_at, s.created_at, s.workspace_id,
              u.id AS user_id, u.email, u.name
         FROM session s
         JOIN app_user u ON u.id = s.user_id
        WHERE s.token_hash = ?`
    )
    .get(sha256Hex(token)) as
    | {
        id: string;
        expires_at: string;
        created_at: string;
        workspace_id: string;
        user_id: string;
        email: string;
        name: string;
      }
    | undefined;
  if (!row) return undefined;
  if (row.expires_at <= now) {
    db.prepare("DELETE FROM session WHERE id = ?").run(row.id);
    return undefined;
  }
  db.prepare("UPDATE session SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?").run(
    now,
    row.id,
    now
  );
  return {
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    workspaceId: row.workspace_id,
    user: { id: row.user_id, email: row.email, name: row.name }
  };
}

export function revokeSession(db: DatabaseSync, token: string): void {
  if (!token) return;
  db.prepare("DELETE FROM session WHERE token_hash = ?").run(sha256Hex(token));
}

/* ---------- ingest keys (machine credentials for the events endpoint) ---------- */

export type IngestKeyInfo = {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};

/** Create a key and return the secret exactly once; only its hash is stored. */
export function createIngestKey(
  db: DatabaseSync,
  input: { workspaceId: string; label: string; now?: string }
): IngestKeyInfo & { key: string } {
  const now = input.now ?? new Date().toISOString();
  const label = input.label.trim();
  if (label.length < 2) throw new Error("Give the key a label of at least 2 characters.");
  const secret = randomBytes(32).toString("base64url");
  const key = `fqk_${secret}`;
  const id = uuidFromHex(sha256Hex(`fleqi/ingest-key/${key}`));
  const prefix = `fqk_${secret.slice(0, 6)}`;
  db.prepare(
    `INSERT INTO ingest_key (id, workspace_id, label, prefix, token_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, input.workspaceId, label, prefix, sha256Hex(key), now);
  return { id, label, prefix, createdAt: now, lastUsedAt: null, key };
}

export function listIngestKeys(db: DatabaseSync, workspaceId: string): IngestKeyInfo[] {
  const rows = db
    .prepare(
      `SELECT id, label, prefix, created_at, last_used_at FROM ingest_key
        WHERE workspace_id = ? AND revoked_at IS NULL ORDER BY created_at`
    )
    .all(workspaceId) as Array<{
    id: string;
    label: string;
    prefix: string;
    created_at: string;
    last_used_at: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    prefix: row.prefix,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at
  }));
}

export function revokeIngestKey(db: DatabaseSync, workspaceId: string, id: string, now = new Date().toISOString()): boolean {
  const result = db
    .prepare("UPDATE ingest_key SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND revoked_at IS NULL")
    .run(now, id, workspaceId);
  return Number(result.changes) > 0;
}

/** Resolve a bearer key to its workspace, refreshing last-used. */
export function verifyIngestKey(
  db: DatabaseSync,
  key: string,
  now = new Date().toISOString()
): { workspaceId: string; keyId: string } | undefined {
  if (!key.startsWith("fqk_")) return undefined;
  const row = db
    .prepare("SELECT id, workspace_id FROM ingest_key WHERE token_hash = ? AND revoked_at IS NULL")
    .get(sha256Hex(key)) as { id: string; workspace_id: string } | undefined;
  if (!row) return undefined;
  db.prepare("UPDATE ingest_key SET last_used_at = ? WHERE id = ?").run(now, row.id);
  return { workspaceId: row.workspace_id, keyId: row.id };
}
