/**
 * Review bounds (ARCH §9.1 SM-03; agent-build-plan §10.6 guards).
 *
 * `revise` loops at most twice; a third Revise counts as Block. No verdict
 * sends the draft to a person, never to Pass. Anything this function cannot
 * interpret (unknown decision, round outside 1..3) also goes to a person.
 */
export const MAX_REVISIONS = 2;
export const MAX_REVIEW_ROUNDS = MAX_REVISIONS + 1;

export type DraftReviewState = "passed" | "revise" | "blocked" | "to_person";
export type DraftReviewReason =
  | "pass"
  | "revise_within_bound"
  | "revision_limit_reached"
  | "block"
  | "no_verdict"
  | "invalid_round";

export interface NextReviewState {
  state: DraftReviewState;
  reason: DraftReviewReason;
}

export function nextStateAfterVerdict(round: number, decision: string | null | undefined): NextReviewState {
  if (!Number.isInteger(round) || round < 1 || round > MAX_REVIEW_ROUNDS) {
    return { state: "to_person", reason: "invalid_round" };
  }
  switch (decision) {
    case "pass":
      return { state: "passed", reason: "pass" };
    case "block":
      return { state: "blocked", reason: "block" };
    case "revise":
      return round <= MAX_REVISIONS
        ? { state: "revise", reason: "revise_within_bound" }
        : { state: "blocked", reason: "revision_limit_reached" };
    default:
      return { state: "to_person", reason: "no_verdict" };
  }
}
