/**
 * Exact MIME construction.
 *
 * The archived message is the message that gets delivered: headers are built
 * once, the body is base64 so no line can be altered by a transport, and every
 * header value is stripped of CR/LF to make header injection impossible.
 */

export type OutboundEmail = {
  from: string;
  to: string;
  subject: string;
  body: string;
  footer?: string;
  date: string;
  messageId: string;
  unsubscribe?: string;
};

const CRLF = "\r\n";

function clean(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeHeader(value: string): string {
  const text = clean(value);
  // Header text is ASCII-safe; encode anything else as a single UTF-8 word.
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function fold(name: string, value: string): string {
  const line = `${name}: ${value}`;
  if (line.length <= 78) return line;
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 78) {
    let cut = rest.lastIndexOf(" ", 78);
    if (cut <= name.length + 2) cut = 78;
    parts.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut).trimStart()}`;
  }
  parts.push(rest);
  return parts.join(CRLF);
}

export function buildMime(email: OutboundEmail): string {
  const bodyText = [email.body.trimEnd(), email.footer?.trim() ?? ""].filter((part) => part.length > 0).join("\n\n");
  const body = Buffer.from(bodyText.replace(/\r?\n/g, CRLF), "utf8")
    .toString("base64")
    .replace(/(.{76})/g, `$1${CRLF}`);

  const headers = [
    fold("From", clean(email.from)),
    fold("To", clean(email.to)),
    fold("Subject", encodeHeader(email.subject)),
    fold("Date", new Date(email.date).toUTCString()),
    fold("Message-ID", clean(email.messageId)),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    ...(email.unsubscribe ? [fold("List-Unsubscribe", `<mailto:${clean(email.unsubscribe)}>`)] : [])
  ];
  return `${headers.join(CRLF)}${CRLF}${CRLF}${body}${CRLF}`;
}
