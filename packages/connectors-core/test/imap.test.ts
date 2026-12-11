import { describe, expect, it } from "vitest";
import {
  classifyReply,
  decodeHeaderWords,
  extractText,
  formatImapDate,
  parseAddress,
  parseHeaders,
  pollMailbox,
  quoteImap,
  type ImapConnectionLike,
  type MailboxConfig
} from "../src/imap.js";

const CONFIG: MailboxConfig = {
  host: "imap.example.test",
  port: 993,
  user: "founder@example.test",
  password: "secret",
  mailbox: "INBOX",
  tls: true
};

function headerBlock(headers: Record<string, string>): string {
  return `${Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\r\n")}\r\n\r\n`;
}

describe("IMAP protocol helpers", () => {
  it("formats a search date and quotes credentials without breaking them", () => {
    expect(formatImapDate(new Date("2026-12-05T23:00:00Z"))).toBe("05-Dec-2026");
    expect(quoteImap('pa"ss\\word')).toBe('"pa\\"ss\\\\word"');
  });

  it("unfolds headers and decodes encoded words", () => {
    const headers = parseHeaders(
      headerBlock({
        From: '"Ada" <ada@example.test>',
        Subject: "=?UTF-8?B?UmU6IGEgZmlyc3QgcHJvamVjdA==?=",
        "Content-Type": "text/plain;\r\n charset=utf-8",
        "Message-ID": "<abc@mail.test>"
      })
    );
    expect(headers["subject"]).toBe("=?UTF-8?B?UmU6IGEgZmlyc3QgcHJvamVjdA==?=");
    expect(decodeHeaderWords(headers["subject"]!)).toBe("Re: a first project");
    expect(headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(parseAddress(headers["from"]!)).toBe("ada@example.test");
  });

  it("extracts the text part of a multipart message and decodes quoted-printable", () => {
    const raw = Buffer.from(
      [
        "--b1",
        'Content-Type: text/plain; charset="utf-8"',
        "Content-Transfer-Encoding: quoted-printable",
        "",
        "Price is =E2=82=AC49 and the next line",
        "continues with a soft break =",
        "here.",
        "--b1",
        'Content-Type: text/html; charset="utf-8"',
        "",
        "<p>HTML fallback</p>",
        "--b1--",
        ""
      ].join("\r\n"),
      "latin1"
    );
    const text = extractText(raw, 'multipart/alternative; boundary="b1"');
    expect(text).toContain("Price is €49");
    expect(text).toContain("soft break here.");
    expect(text).not.toContain("HTML fallback");
  });

  it("classifies the reply kinds a mailbox actually carries", () => {
    const base = { from: "ada@example.test", subject: "Re: hello", headers: {}, body: "Sounds good" };
    expect(classifyReply(base)).toBe("positive");
    expect(classifyReply({ ...base, subject: "unsubscribe", body: "remove me" })).toBe("unsubscribe");
    expect(
      classifyReply({
        ...base,
        from: "mailer-daemon@googlemail.com",
        subject: "Delivery Status Notification (Failure)",
        body: "Address not found"
      })
    ).toBe("bounce");
    expect(
      classifyReply({
        ...base,
        headers: { "content-type": "multipart/report; report-type=feedback-report" },
        body: "feedback-type: abuse"
      })
    ).toBe("complaint");
    expect(classifyReply({ ...base, headers: { "auto-submitted": "auto-replied" }, body: "Out of office" })).toBe(
      "neutral"
    );
    expect(classifyReply({ ...base, body: "Thanks, noted." })).toBe("neutral");
  });
});

describe("mailbox polling", () => {
  function fake(rows: Array<{ uid: number; header: string; body: string }>) {
    const calls: { accounts: string[]; uids: number[] } = { accounts: [], uids: [] };
    const connection: ImapConnectionLike = {
      async login() {},
      async select() {
        return { uidValidity: "9001", exists: rows.length };
      },
      async searchUids(from) {
        calls.accounts.push(from);
        return rows.map((row) => row.uid);
      },
      async fetch(uids) {
        calls.uids = uids;
        return rows
          .filter((row) => uids.includes(row.uid))
          .map((row) => ({ uid: row.uid, header: row.header, body: Buffer.from(row.body) }));
      },
      async logout() {}
    };
    return { connection, calls };
  }

  it("fetches only senders that are accounts and only uids above the cursor", async () => {
    const rows = [
      {
        uid: 4,
        header: headerBlock({
          From: '"Ada" <ada@example.test>',
          Subject: "Re: a first project",
          Date: "Thu, 11 Dec 2026 10:00:00 +0000",
          "Message-ID": "<old@mail.test>",
          "Content-Type": "text/plain",
          "Auto-Submitted": "no"
        }),
        body: "I am interested, tell me more."
      },
      {
        uid: 6,
        header: headerBlock({
          From: '"Ada" <ada@example.test>',
          Subject: "Re: a first project",
          Date: "Thu, 11 Dec 2026 10:05:00 +0000",
          "Message-ID": "<new@mail.test>",
          "Content-Type": "text/plain",
          "Auto-Submitted": "no"
        }),
        body: "Yes, interested."
      },
      {
        uid: 7,
        header: headerBlock({
          From: '"Stranger" <stranger@other.test>',
          Subject: "Hello",
          Date: "Thu, 11 Dec 2026 10:06:00 +0000",
          "Message-ID": "<stranger@mail.test>",
          "Content-Type": "text/plain"
        }),
        body: "interested"
      }
    ];
    const { connection, calls } = fake(rows);
    const poll = await pollMailbox(CONFIG, {
      accounts: ["ada@example.test"],
      since: new Date("2026-12-01T00:00:00Z"),
      lastUid: 5,
      uidValidity: "9001",
      open: async () => connection
    });
    expect(calls.accounts).toEqual(["ada@example.test"]);
    expect(calls.uids).toEqual([6, 7]);
    expect(poll).toMatchObject({ scanned: 2, fetched: 2, lastUid: 7, uidValidity: "9001" });
    expect(poll.replies).toHaveLength(1);
    expect(poll.replies[0]).toMatchObject({
      externalId: "new@mail.test",
      account: "ada@example.test",
      kind: "positive",
      occurredAt: "2026-12-11T10:05:00.000Z"
    });
    expect(poll.replies[0]!.body).toContain("Subject: Re: a first project");
  });

  it("resets the cursor when the server renumbers the mailbox", async () => {
    const rows = [
      {
        uid: 2,
        header: headerBlock({ From: "ada@example.test", Subject: "Re: x", Date: "Thu, 11 Dec 2026 10:00:00 +0000" }),
        body: "noted"
      }
    ];
    const { connection } = fake(rows);
    const poll = await pollMailbox(CONFIG, {
      accounts: ["ada@example.test"],
      since: new Date("2026-12-01T00:00:00Z"),
      lastUid: 99,
      uidValidity: "1",
      open: async () => connection
    });
    expect(poll.replies).toHaveLength(1);
    expect(poll.uidValidity).toBe("9001");
  });

  it("does no work when the workspace has no accounts", async () => {
    const { connection, calls } = fake([]);
    const poll = await pollMailbox(CONFIG, { accounts: [], since: new Date(), open: async () => connection });
    expect(poll.replies).toEqual([]);
    expect(calls.accounts).toEqual([]);
  });
});
