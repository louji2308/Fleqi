import type { VerdictSubmission } from "@fleqi/domain";
import { MAX_REVIEW_ROUNDS, type DraftReviewState } from "@fleqi/critic-prompts";
import type { RunOutcome } from "./runtime/runAgent.js";

/**
 * Critic revise loop (agent-build-plan 10.6; ARCH 9.1 SM-03). A Revise sends the
 * draft back to the Messenger free line with the latest verdict, then a fresh
 * Critic review runs on the rewrite. The loop stops at the first verdict that
 * is not a revise. The Critic handler already stores a third revise as block,
 * so the writer is never called after round three. A failed rewrite sends the
 * draft to a person.
 */
export interface ReviseLoopPorts {
  /** One `critic.review` run on the draft as it stands at this round. */
  review(round: number): Promise<RunOutcome>;
  /** One `messenger.free_line` run that answers the verdict of this round. */
  rewrite(verdict: VerdictSubmission, round: number): Promise<RunOutcome>;
}

export interface ReviseLoopRound {
  round: number;
  review: RunOutcome;
  rewrite?: RunOutcome;
}

export interface ReviseLoopResult {
  state: DraftReviewState;
  rounds: ReviseLoopRound[];
}

export async function runReviseLoop(ports: ReviseLoopPorts): Promise<ReviseLoopResult> {
  const rounds: ReviseLoopRound[] = [];
  for (let round = 1; ; round += 1) {
    const review = await ports.review(round);
    const entry: ReviseLoopRound = { round, review };
    rounds.push(entry);
    if (review.review_state !== "revise") return { state: review.review_state ?? "to_person", rounds };
    if (round >= MAX_REVIEW_ROUNDS) return { state: "blocked", rounds };
    const verdict = review.output as VerdictSubmission | undefined;
    if (verdict === undefined) return { state: "to_person", rounds };
    const rewrite = await ports.rewrite(verdict, round);
    entry.rewrite = rewrite;
    if (rewrite.status !== "completed") return { state: "to_person", rounds };
  }
}
