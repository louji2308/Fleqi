import { VerdictSubmissionSchema, type ContractResult, type VerdictSubmission } from "@fleqi/domain";
import { fail, ok, zodIssues } from "./errors.js";

/**
 * `critic.review` model output (v1.0.0).
 *
 * Source: agent-build-plan §10.6 output contract (decision, rulebook rule ID,
 * offending span, short reason; independence fields set by the handler) and
 * ARCH §6.7 (independence fields written by the Gateway handler from the run
 * context, never by the model). The output IS the domain
 * `VerdictSubmissionSchema`; it is reused, not redefined, so the model has no
 * field with which to assert its own independence.
 */
export const CRITIC_REVIEW_PROMPT_ID = "critic.review" as const;
export const CRITIC_REVIEW_OUTPUT_VERSION = "1.0.0" as const;

export const CriticReviewOutputSchema = VerdictSubmissionSchema;
export type CriticReviewOutput = VerdictSubmission;

/** Fields only the Gateway handler writes on the stored verdict (ARCH §6.7). */
export const HANDLER_SET_INDEPENDENCE_FIELDS = [
  "writer_alias",
  "writer_model_id",
  "reviewer_alias",
  "reviewer_model_id",
  "independence_level"
] as const;

/**
 * Parse raw model output. A failure is `E_SCHEMA_VIOLATION` (ARCH §6.10): the
 * caller may make its one repair attempt; it never turns into a Pass.
 */
export function parseCriticOutput(raw: unknown): ContractResult<CriticReviewOutput> {
  const parsed = CriticReviewOutputSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "E_SCHEMA_VIOLATION",
      "critic.review output does not match the verdict submission contract",
      "only a well-formed verdict naming a rule and span can change a draft's state",
      CRITIC_REVIEW_PROMPT_ID,
      zodIssues(parsed.error)
    );
  }
  return ok(parsed.data);
}
