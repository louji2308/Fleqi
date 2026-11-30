import { containsUnslottedDigit, type ContractResult, type ToolOutput } from "@fleqi/domain";
import { fail, ok } from "./errors.js";
import type { CriticReviewOutput } from "./output.js";

/**
 * Review text: the one string that `critic.review` offsets index (v1.0.0).
 *
 * `VerdictSubmissionSchema.offending_span` is `{ start, end }` with no field,
 * so the Critic needs a single, deterministic text to point into. It is the
 * model-written outbound copy in fixed order, subject, free line, body,
 * joined by a blank line. The footer is rendered and checked by code
 * (compliance is code only) and is not part of it. Offsets are JavaScript
 * string indices (UTF-16 code units), end exclusive, so
 * `text.slice(start, end)` is the offending span.
 */
export const REVIEW_TEXT_FIELDS = ["subject", "free_line", "body"] as const;
export type ReviewTextField = (typeof REVIEW_TEXT_FIELDS)[number];
export const REVIEW_TEXT_SEPARATOR = "\n\n";

export type ReviewDraft = Pick<ToolOutput<"get_draft">, ReviewTextField>;

export interface ReviewSegment {
  field: ReviewTextField;
  start: number;
  end: number;
}

export interface ReviewText {
  text: string;
  segments: ReviewSegment[];
}

export function buildReviewText(draft: ReviewDraft): ReviewText {
  const segments: ReviewSegment[] = [];
  let text = "";
  REVIEW_TEXT_FIELDS.forEach((field, index) => {
    if (index > 0) text += REVIEW_TEXT_SEPARATOR;
    const start = text.length;
    text += draft[field];
    segments.push({ field, start, end: text.length });
  });
  return { text, segments };
}

/** `[start, end, word]`: a maximal run of non-whitespace and its offsets in the review text. */
export type ReviewWord = readonly [number, number, string];

export function reviewWords(text: string): ReviewWord[] {
  return Array.from(text.matchAll(/\S+/gu), (match) => [match.index, match.index + match[0].length, match[0]] as const);
}

/** A review-text span located in its draft field, with field-relative offsets. */
export interface LocatedSpan {
  field: ReviewTextField;
  start: number;
  end: number;
  text: string;
}

const REFERENCE = "critic.review/span";
const PROTECTED = "a finding counts only when its span is real text of the draft under review";

/**
 * Map a review-text span to its field. Fails when the span runs past the
 * text, crosses a segment boundary or covers only whitespace.
 */
export function locateSpan(draft: ReviewDraft, span: { start: number; end: number }): ContractResult<LocatedSpan> {
  const review = buildReviewText(draft);
  if (!Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end <= span.start) {
    return fail("E_SCHEMA_VIOLATION", "offending span is not a forward range", PROTECTED, REFERENCE, [
      { path: "offending_span", message: "start must be a non-negative integer below end" }
    ]);
  }
  if (span.end > review.text.length) {
    return fail("E_SCHEMA_VIOLATION", "offending span runs past the end of the review text", PROTECTED, REFERENCE, [
      { path: "offending_span.end", message: `must be at most the review text length ${review.text.length}` }
    ]);
  }
  const segment = review.segments.find((candidate) => span.start >= candidate.start && span.end <= candidate.end);
  if (segment === undefined) {
    return fail("E_SCHEMA_VIOLATION", "offending span is not inside one draft field", PROTECTED, REFERENCE, [
      { path: "offending_span", message: "must lie inside the subject, free_line or body segment" }
    ]);
  }
  const text = review.text.slice(span.start, span.end);
  if (text.trim().length === 0) {
    return fail("E_SCHEMA_VIOLATION", "offending span covers only whitespace", PROTECTED, REFERENCE, [
      { path: "offending_span", message: "must cover at least one word" }
    ]);
  }
  return ok({ field: segment.field, start: span.start - segment.start, end: span.end - segment.start, text });
}

/** Convert a field-relative span (the code stage's form) to review-text offsets. */
export function toReviewTextSpan(
  draft: ReviewDraft,
  field: ReviewTextField,
  span: { start: number; end: number }
): { start: number; end: number } | null {
  const segment = buildReviewText(draft).segments.find((candidate) => candidate.field === field);
  if (segment === undefined || span.start < 0 || span.end <= span.start || segment.start + span.end > segment.end) return null;
  return { start: segment.start + span.start, end: segment.start + span.end };
}

/**
 * Check a schema-valid model verdict against the draft it reviews: the span
 * must slice real text inside one field, and the reason (model text) carries
 * no digit outside a `{{n:...}}` slot (INV-11). Failure is
 * `E_SCHEMA_VIOLATION`, so the runtime makes its one repair attempt.
 */
export function validateVerdictAgainstDraft(
  verdict: CriticReviewOutput,
  draft: ReviewDraft
): ContractResult<CriticReviewOutput> {
  if (containsUnslottedDigit(verdict.reason)) {
    return fail("E_SCHEMA_VIOLATION", "verdict reason contains a digit outside a slot", PROTECTED, REFERENCE, [
      { path: "reason", message: "model text carries no digits; name a number by its slot id" }
    ]);
  }
  if (verdict.offending_span === null) return ok(verdict);
  const located = locateSpan(draft, verdict.offending_span);
  if (!located.ok) return located;
  return ok(verdict);
}
