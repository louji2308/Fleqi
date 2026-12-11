import { connect, type TLSSocket } from "node:tls";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ReplyRecord, ReplyKind } from "@fleqi/workspace";

/**
 * Inbound reply measurement over IMAP (P-6.5b).
 *
 * The poller is deliberately narrow:
 *  - it searches only for senders that already exist as accounts, so the
 *    founder's unrelated personal mail is never fetched;
 *  - it uses BODY.PEEK, so messages are not marked as read;
 *  - it keeps a UID high-water mark per workspace mailbox, so a second poll
 *    fetches only newer mail;
 *  - it returns rows for the shared `ingestReplies` path, which applies
 *    idempotency, touch linkage and suppression.
 *
 * No dependency is added: this is the small part of IMAP we need, implemented
 * over node:tls. The protocol helpers are exported so they can be tested
 * without a network connection.
 */

export type MailboxConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  mailbox: string;
  tls: boolean;
};

export type MailboxConfigResult =
  | { ok: true; config: MailboxConfig }
  | { ok: false; error: string };

type JsonValue = Record<string, unknown>;

/** Read the mailbox config from FLEQI_IMAP_* or a JSON file outside the repo. */
export function loadMailboxConfig(env: NodeJS.ProcessEnv = process.env): MailboxConfigResult {
  const direct = {
    host: env["FLEQI_IMAP_HOST"],
    port: env["FLEQI_IMAP_PORT"],
    user: env["FLEQI_IMAP_USER"],
    password: env["FLEQI_IMAP_PASSWORD"],
    mailbox: env["FLEQI_IMAP_MAILBOX"]
  };
  if (direct.host && direct.user && direct.password) {
    return validate({
      host: direct.host,
      port: Number(direct.port ?? 993),
      user: direct.user,
      password: direct.password,
      mailbox: direct.mailbox ?? "INBOX",
      tls: env["FLEQI_IMAP_TLS"] !== "0"
    });
  }
  const path = env["FLEQI_IMAP_CONFIG"] ?? join(homedir(), ".fleqi", "imap.json");
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8")) as JsonValue;
  } catch {
    return { ok: false, error: `No mailbox configuration (set FLEQI_IMAP_CONFIG or create ${path}).` };
  }
  return validate({
    host: typeof parsed["host"] === "string" ? parsed["host"] : "",
    port: Number(parsed["port"] ?? 993),
    user: typeof parsed["user"] === "string" ? parsed["user"] : "",
    password: typeof parsed["password"] === "string" ? parsed["password"] : "",
    mailbox: typeof parsed["mailbox"] === "string" ? parsed["mailbox"] : "INBOX",
    tls: parsed["tls"] !== false
  });
}

function validate(config: MailboxConfig): MailboxConfigResult {
  if (!config.host || !config.user || !config.password) {
    return { ok: false, error: "Mailbox configuration needs host, user and password." };
  }
  if (!Number.isFinite(config.port) || config.port <= 0) {
    return { ok: false, error: "Mailbox port must be a positive number." };
  }
  return { ok: true, config };
}

// ---------------------------------------------------------------------------
// Protocol helpers (pure, tested without a socket)
// ---------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatImapDate(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${day}-${MONTHS[date.getUTCMonth()]}-${date.getUTCFullYear()}`;
}

export function quoteImap(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Parse one header block into lower-cased name → unfolded value. */
export function parseHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  let current = "";
  for (const line of raw.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && current) {
      headers[current] = `${headers[current]} ${line.trim()}`;
      continue;
    }
    const match = line.match(/^([!-9;-~]+):\s*(.*)$/);
    if (match) {
      current = match[1]!.toLowerCase();
      headers[current] = match[2]!.trim();
    }
  }
  return headers;
}

/** RFC 2047 encoded words (`=?UTF-8?B?...?=`). */
export function decodeHeaderWords(value: string): string {
  return value.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_all, charset: string, encoding: string, text: string) => {
    const bytes =
      encoding.toUpperCase() === "B"
        ? Buffer.from(text, "base64")
        : Buffer.from(
            text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m, hex: string) =>
              String.fromCharCode(parseInt(hex, 16))
            ),
            "latin1"
          );
    const name = charset.split("*")[0]!.toLowerCase();
    if (name === "utf-8" || name === "utf8" || name === "us-ascii") return bytes.toString("utf8");
    if (name === "iso-8859-1" || name === "latin1") return bytes.toString("latin1");
    return bytes.toString("utf8");
  });
}

/** The bare address out of a header value like `"Ada" <ada@example.com>`. */
export function parseAddress(value: string): string {
  const angled = value.match(/<([^>]+)>/);
  const raw = (angled ? angled[1]! : value).trim().replace(/^["']|["']$/g, "");
  return raw.toLowerCase();
}

function decodeTransfer(body: Buffer, encoding: string): string {
  const value = encoding.trim().toLowerCase();
  if (value === "base64") {
    return Buffer.from(body.toString("ascii").replace(/\s+/g, ""), "base64").toString("utf8");
  }
  if (value === "quoted-printable") {
    const out: number[] = [];
    for (let index = 0; index < body.length; index += 1) {
      const byte = body[index]!;
      if (byte === 0x3d) {
        const next = body[index + 1];
        const after = body[index + 2];
        if (next === 0x0d && after === 0x0a) {
          index += 2;
          continue;
        }
        const hex = body.subarray(index + 1, index + 3).toString("ascii");
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          out.push(parseInt(hex, 16));
          index += 2;
          continue;
        }
      }
      out.push(byte);
    }
    return Buffer.from(out).toString("utf8");
  }
  return body.toString("utf8");
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/** Best-effort readable text from a MIME body, preferring text/plain parts. */
export function extractText(raw: Buffer, contentType = "text/plain"): string {
  const boundary = contentType.match(/boundary="?([^";]+)"?/i)?.[1];
  if (boundary) {
    const parts = raw.toString("latin1").split(`--${boundary}`);
    let plain = "";
    let html = "";
    for (const part of parts) {
      const split = part.indexOf("\r\n\r\n");
      if (split < 0) continue;
      const headers = parseHeaders(part.slice(0, split));
      if ((headers["content-disposition"] ?? "").toLowerCase().startsWith("attachment")) continue;
      const body = Buffer.from(part.slice(split + 4), "latin1");
      const type = (headers["content-type"] ?? "text/plain").toLowerCase();
      const text = decodeTransfer(body, headers["content-transfer-encoding"] ?? "");
      if (type.includes("text/plain") && !plain) plain = text;
      else if (type.includes("text/html") && !html) html = text;
    }
    if (plain) return cleanBody(plain);
    if (html) return cleanBody(stripHtml(html));
  }
  const type = contentType.toLowerCase();
  if (type.includes("text/html")) return cleanBody(stripHtml(raw.toString("utf8")));
  return cleanBody(raw.toString("utf8"));
}

function cleanBody(text: string): string {
  const withoutQuotes = text
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n");
  return withoutQuotes.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const BOUNCE_SUBJECT = /delivery status|undelivered|returned mail|failure notice|delivery failure/i;
const UNSUBSCRIBE = /unsubscribe|opt[- ]?out|remove me|take me off|stop emailing|stop sending|do not (contact|email)/i;
const POSITIVE =
  /\b(interested|tell me more|sounds good|happy to|book a|demo|let'?s talk|can you send|sign me up|more info|yes[,!.]?)\b/i;

export function classifyReply(input: {
  from: string;
  subject: string;
  headers: Record<string, string>;
  body: string;
}): ReplyKind {
  const from = input.from.toLowerCase();
  const type = (input.headers["content-type"] ?? "").toLowerCase();
  if (type.includes("multipart/report") && /feedback-report|feedback-type/i.test(input.body + type)) {
    return "complaint";
  }
  if (
    /mailer-daemon|postmaster|no-?reply@.*(bounce|mailer)/.test(from) ||
    (type.includes("multipart/report") && type.includes("delivery-status")) ||
    BOUNCE_SUBJECT.test(input.subject)
  ) {
    return "bounce";
  }
  if ((input.headers["auto-submitted"] ?? "no").toLowerCase() !== "no") return "neutral";
  const text = `${input.subject}\n${input.body}`;
  if (UNSUBSCRIBE.test(text)) return "unsubscribe";
  if (POSITIVE.test(text)) return "positive";
  return "neutral";
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

class Reader {
  private buffer: Buffer = Buffer.alloc(0);
  private ended = false;
  private waiters: Array<() => void> = [];

  push(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    this.wake();
  }

  end(): void {
    this.ended = true;
    this.wake();
  }

  private wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter();
  }

  /** Wait for the next chunk. Never returns early on a partial buffer. */
  private async waitForData(): Promise<void> {
    if (this.ended) return;
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  async readLine(): Promise<string> {
    for (;;) {
      const index = this.buffer.indexOf("\r\n");
      if (index >= 0) {
        const line = this.buffer.subarray(0, index).toString("utf8");
        this.buffer = this.buffer.subarray(index + 2);
        return line;
      }
      if (this.ended) throw new Error("The mail server closed the connection.");
      await this.waitForData();
    }
  }

  async readExact(size: number): Promise<Buffer> {
    while (this.buffer.length < size) {
      if (this.ended) throw new Error("The mail server closed the connection mid-message.");
      await this.waitForData();
    }
    const bytes = this.buffer.subarray(0, size);
    this.buffer = this.buffer.subarray(size);
    return Buffer.from(bytes);
  }
}

type CommandResult = {
  status: "OK" | "NO" | "BAD";
  detail: string;
  lines: string[];
  literals: Buffer[];
};

class ImapConnection {
  private readonly socket: TLSSocket;
  private readonly reader = new Reader();
  private tag = 0;

  constructor(
    config: MailboxConfig,
    private readonly timeoutMs = 20_000
  ) {
    this.socket = connect({
      host: config.host,
      port: config.port,
      servername: config.host,
      rejectUnauthorized: true
    });
    this.socket.setTimeout(timeoutMs, () => this.socket.destroy(new Error("Mail server timeout.")));
    this.socket.on("data", (chunk: Buffer) => this.reader.push(chunk));
    this.socket.on("close", () => this.reader.end());
    this.socket.on("error", (error: Error) => this.reader.end());
  }

  static async open(config: MailboxConfig, timeoutMs?: number): Promise<ImapConnection> {
    const connection = new ImapConnection(config, timeoutMs);
    await connection.ready();
    return connection;
  }

  private async ready(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.socket.once("secureConnect", resolve);
      this.socket.once("error", reject);
    });
    const greeting = await this.reader.readLine();
    if (!/^\* (OK|PREAUTH)/i.test(greeting)) throw new Error(`Unexpected IMAP greeting: ${greeting.slice(0, 80)}`);
  }

  async command(text: string): Promise<CommandResult> {
    const tag = `f${++this.tag}`;
    this.socket.write(`${tag} ${text}\r\n`);
    const lines: string[] = [];
    const literals: Buffer[] = [];
    for (;;) {
      const line = await this.reader.readLine();
      lines.push(line);
      const marker = line.match(/\{(\d+)\}$/);
      if (marker) {
        literals.push(await this.reader.readExact(Number(marker[1])));
      }
      const done = line.match(new RegExp(`^${tag} (OK|NO|BAD)(?:\\s+(.*))?$`, "i"));
      if (done) {
        return {
          status: done[1]!.toUpperCase() as CommandResult["status"],
          detail: done[2] ?? "",
          lines,
          literals
        };
      }
    }
  }

  async login(user: string, password: string): Promise<void> {
    const result = await this.command(`LOGIN ${quoteImap(user)} ${quoteImap(password)}`);
    if (result.status !== "OK") throw new Error(`IMAP login refused: ${result.detail}`);
  }

  async select(mailbox: string): Promise<{ uidValidity: string | null; exists: number }> {
    const result = await this.command(`SELECT ${quoteImap(mailbox)}`);
    if (result.status !== "OK") throw new Error(`IMAP SELECT ${mailbox} refused: ${result.detail}`);
    const uidValidity = result.lines.map((line) => line.match(/\[UIDVALIDITY (\d+)\]/i)?.[1]).find(Boolean) ?? null;
    const exists = Number(result.lines.map((line) => line.match(/^\* (\d+) EXISTS/i)?.[1]).find(Boolean) ?? 0);
    return { uidValidity, exists };
  }

  async searchUids(from: string, since: Date): Promise<number[]> {
    const result = await this.command(`UID SEARCH SINCE ${formatImapDate(since)} FROM ${quoteImap(from)}`);
    if (result.status !== "OK") return [];
    const uids = new Set<number>();
    for (const line of result.lines) {
      const search = line.match(/^\* SEARCH(.*)$/i);
      if (!search) continue;
      for (const token of search[1]!.trim().split(/\s+/)) {
        if (/^\d+$/.test(token)) uids.add(Number(token));
      }
    }
    return [...uids];
  }

  async fetch(uids: number[]): Promise<Array<{ uid: number; header: string; body: Buffer }>> {
    if (uids.length === 0) return [];
    const result = await this.command(
      `UID FETCH ${uids.join(",")} (UID BODY.PEEK[HEADER] BODY.PEEK[TEXT]<0.16384>)`
    );
    if (result.status !== "OK") throw new Error(`IMAP FETCH refused: ${result.detail}`);
    // The server may return the requested items in any order, so each literal
    // is attached to the item named on its own line, not by a fixed offset.
    const parts = new Map<number, { header?: string; body?: Buffer }>();
    let current: number | null = null;
    let literalIndex = 0;
    for (const line of result.lines) {
      const uidMatch = line.match(/^\* \d+ FETCH \(UID (\d+)/i);
      if (uidMatch) {
        current = Number(uidMatch[1]);
        if (!parts.has(current)) parts.set(current, {});
      }
      if (!/\{(\d+)\}$/.test(line) || current === null) continue;
      const literal = result.literals[literalIndex++] ?? Buffer.alloc(0);
      const part = parts.get(current)!;
      if (/BODY\[HEADER\]/i.test(line)) part.header = literal.toString("utf8");
      else if (/BODY\[TEXT\]/i.test(line)) part.body = literal;
    }
    return uids
      .filter((uid) => parts.has(uid))
      .map((uid) => ({
        uid,
        header: parts.get(uid)!.header ?? "",
        body: parts.get(uid)!.body ?? Buffer.alloc(0)
      }));
  }

  async logout(): Promise<void> {
    try {
      await this.command("LOGOUT");
    } finally {
      this.socket.end();
    }
  }
}

export type MailboxPoll = {
  scanned: number;
  fetched: number;
  replies: ReplyRecord[];
  uidValidity: string | null;
  lastUid: number;
};

export type PollMailboxOptions = {
  accounts: string[];
  since: Date;
  lastUid?: number;
  uidValidity?: string | null;
  now?: Date;
  maxMessages?: number;
  timeoutMs?: number;
  /** Injected connection factory, so tests can drive a fake server. */
  open?: (config: MailboxConfig) => Promise<ImapConnectionLike>;
};

export type ImapConnectionLike = {
  login(user: string, password: string): Promise<void>;
  select(mailbox: string): Promise<{ uidValidity: string | null; exists: number }>;
  searchUids(from: string, since: Date): Promise<number[]>;
  fetch(uids: number[]): Promise<Array<{ uid: number; header: string; body: Buffer }>>;
  logout(): Promise<void>;
};

export async function pollMailbox(
  config: MailboxConfig,
  options: PollMailboxOptions
): Promise<MailboxPoll> {
  const accounts = [...new Set(options.accounts.map((a) => a.trim().toLowerCase()).filter((a) => a.includes("@")))];
  if (accounts.length === 0) {
    return { scanned: 0, fetched: 0, replies: [], uidValidity: options.uidValidity ?? null, lastUid: options.lastUid ?? 0 };
  }
  const now = options.now ?? new Date();
  const open = options.open ?? ((cfg: MailboxConfig) => ImapConnection.open(cfg, options.timeoutMs));
  const connection = await open(config);
  try {
    await connection.login(config.user, config.password);
    const selected = await connection.select(config.mailbox);
    const sameMailbox = !options.uidValidity || !selected.uidValidity || options.uidValidity === selected.uidValidity;
    const lastUid = sameMailbox ? (options.lastUid ?? 0) : 0;

    // Search only for senders we already know. This keeps unrelated personal
    // mail out of the product entirely.
    const uids = new Set<number>();
    for (const account of accounts) {
      for (const uid of await connection.searchUids(account, options.since)) {
        if (uid > lastUid) uids.add(uid);
      }
    }
    const ordered = [...uids].sort((a, b) => a - b).slice(-(options.maxMessages ?? 100));
    const messages = await connection.fetch(ordered);

    const replies: ReplyRecord[] = [];
    for (const message of messages) {
      const headers = parseHeaders(message.header);
      const from = parseAddress(headers["from"] ?? "");
      if (!accounts.includes(from)) continue;
      const subject = decodeHeaderWords(headers["subject"] ?? "");
      const contentType = headers["content-type"] ?? "text/plain";
      const body = extractText(message.body, contentType).slice(0, 4000);
      const date = Date.parse(headers["date"] ?? "");
      const messageId = (headers["message-id"] ?? "").replace(/^<|>$/g, "").trim();
      replies.push({
        externalId: messageId || `imap:${selected.uidValidity ?? "0"}:${message.uid}`,
        account: from,
        kind: classifyReply({ from, subject, headers, body }),
        body: `Subject: ${subject}\n\n${body}`.trim(),
        occurredAt: (Number.isNaN(date) ? now : new Date(date)).toISOString()
      });
    }
    const highest = ordered.length > 0 ? Math.max(...ordered) : lastUid;
    return {
      scanned: ordered.length,
      fetched: messages.length,
      replies,
      uidValidity: selected.uidValidity,
      lastUid: highest
    };
  } finally {
    await connection.logout().catch(() => undefined);
  }
}
