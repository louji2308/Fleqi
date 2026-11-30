import { describe, expect, it } from "vitest";
import { parseCriticOutput, type CriticReviewOutput } from "../src/output.js";
import {
  REVIEW_TEXT_SEPARATOR,
  buildReviewText,
  locateSpan,
  reviewWords,
  toReviewTextSpan,
  validateVerdictAgainstDraft
} from "../src/review-text.js";
import { RULEBOOK_V1, validateVerdictAgainstRulebook } from "../src/rulebook.js";

const draft = {
  subject: "Your connect inbox step",
  free_line: "Your team paused at the connect inbox step.",
  body: "Your team paused at the connect inbox step. Setup takes one screen."
};

const verdict = (span: { start: number; end: number } | null, extra: Partial<CriticReviewOutput> = {}): CriticReviewOutput => {
  const parsed = parseCriticOutput({
    draft_id: "0190b2c3-d4e5-7f60-8a1b-000000000099",
    review_round: 1,
    decision: span === null ? "pass" : "revise",
    rule_id: span === null ? null : "truth.claim_misstates_fact",
    offending_span: span,
    reason: "The span overstates its cited fact.",
    ...extra
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
};

describe("buildReviewText", () => {
  it("joins subject, free_line and body with a blank line and records each segment", () => {
    const review = buildReviewText(draft);
    expect(review.text).toBe([draft.subject, draft.free_line, draft.body].join(REVIEW_TEXT_SEPARATOR));
    for (const segment of review.segments) {
      expect(review.text.slice(segment.start, segment.end)).toBe(draft[segment.field]);
    }
    expect(review.segments.map((segment) => segment.field)).toEqual(["subject", "free_line", "body"]);
  });

  it("keeps an empty field as a zero-length segment", () => {
    const review = buildReviewText({ ...draft, body: "" });
    const body = review.segments[2]!;
    expect(body.end - body.start).toBe(0);
    expect(body.end).toBe(review.text.length);
  });
});

describe("reviewWords", () => {
  it("lists every non-whitespace run with offsets that slice it exactly, including emoji and slots", () => {
    const text = "Hi \u{1F600} team,\n\n{{n:connect_stall_pct}} paused";
    const words = reviewWords(text);
    expect(words.map((word) => word[2])).toEqual(["Hi", "\u{1F600}", "team,", "{{n:connect_stall_pct}}", "paused"]);
    for (const [start, end, word] of words) expect(text.slice(start, end)).toBe(word);
  });
});

describe("locateSpan", () => {
  const review = buildReviewText(draft);
  const bodyStart = review.segments[2]!.start;

  it("maps a review-text span to its field with field-relative offsets", () => {
    const at = draft.body.indexOf("Setup takes one screen.");
    const located = locateSpan(draft, { start: bodyStart + at, end: bodyStart + at + "Setup takes one screen.".length });
    expect(located.ok).toBe(true);
    if (!located.ok) return;
    expect(located.value).toEqual({ field: "body", start: at, end: at + 23, text: "Setup takes one screen." });
  });

  it.each([
    ["past the end", { start: 0, end: review.text.length + 1 }],
    ["across the subject and free_line", { start: 0, end: review.segments[1]!.start + 4 }],
    ["only the separator", { start: review.segments[0]!.end, end: review.segments[1]!.start }],
    ["empty", { start: 3, end: 3 }],
    ["non-integer", { start: 0.5, end: 4 }]
  ])("rejects a span %s with E_SCHEMA_VIOLATION", (_name, span) => {
    const located = locateSpan(draft, span);
    expect(located.ok).toBe(false);
    if (located.ok) return;
    expect(located.error.code).toBe("E_SCHEMA_VIOLATION");
  });

  it("converts a field-relative code-stage span to review-text offsets and back", () => {
    const span = toReviewTextSpan(draft, "body", { start: 0, end: 4 });
    expect(span).toEqual({ start: bodyStart, end: bodyStart + 4 });
    expect(toReviewTextSpan(draft, "body", { start: 0, end: draft.body.length + 1 })).toBeNull();
    const back = locateSpan(draft, span!);
    expect(back.ok && back.value).toMatchObject({ field: "body", start: 0, end: 4, text: "Your" });
  });
});

describe("validateVerdictAgainstDraft", () => {
  it("accepts a pass and a span that slices one field", () => {
    expect(validateVerdictAgainstDraft(verdict(null), draft).ok).toBe(true);
    expect(validateVerdictAgainstDraft(verdict({ start: 0, end: 4 }), draft).ok).toBe(true);
  });

  it("rejects a digit in the reason but allows a slot token", () => {
    const digit = validateVerdictAgainstDraft(verdict({ start: 0, end: 4 }, { reason: "Claim 2 is wrong." }), draft);
    expect(digit.ok).toBe(false);
    const slot = validateVerdictAgainstDraft(verdict({ start: 0, end: 4 }, { reason: "The slot {{n:stall_pct_7d}} is misdescribed." }), draft);
    expect(slot.ok).toBe(true);
  });

  it("runs inside validateVerdictAgainstRulebook when the draft is given, and is skipped otherwise", () => {
    const bad = verdict({ start: 0, end: buildReviewText(draft).text.length + 5 });
    expect(validateVerdictAgainstRulebook(bad, RULEBOOK_V1).ok).toBe(true);
    const checked = validateVerdictAgainstRulebook(bad, RULEBOOK_V1, { draft });
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.error.code).toBe("E_SCHEMA_VIOLATION");
  });
});
