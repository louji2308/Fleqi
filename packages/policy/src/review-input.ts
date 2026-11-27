import { z } from "zod";
import { CONTRACT_VERSION, type ContractError, type ContractResult } from "@fleqi/domain";
import {
  APPROVED_REVIEW_FIELDS,
  computeBindingHash,
  type ApprovedReviewPayload
} from "./binding.js";

/**
 * Restricted reviewer input (TD-1-07, LN-06).
 *
 * Source: workflow-and-ui-demo DS-07 ("The stronger reviewer uses a separate
 * prompt and can read only the current draft and permitted evidence") and
 * ARCH §9 (writer and reviewer isolation). The reviewer receives the current
 * draft and permitted evidence. It must never receive the writer's reasoning,
 * earlier drafts, model confidence or raw provider payload.
 *
 * This module enforces the input boundary structurally. It does not author or
 * describe a Critic prompt; prompt authoring is Track A.
 */

/** Keys that must never reach the reviewer. */
export const PROHIBITED_REVIEW_KEYS = [
  "writer_reasoning",
  "draft_history",
  "model_confidence",
  "chain_of_thought",
  "prompt_text",
  "raw_provider_payload",
  "holdout_identity"
] as const;

export type ProhibitedReviewKey = (typeof PROHIBITED_REVIEW_KEYS)[number];

const nonEmpty = z.string().min(1).max(20000);

/** Strict approved-field payload. Unknown keys are rejected by `.strict()`. */
export const ApprovedReviewPayloadSchema = z
  .object({
    draft_id: z.string().min(1).max(200),
    mission_id: z.string().min(1).max(200),
    recipient_alias: z.string().min(1).max(200),
    subject: z.string().min(1).max(300),
    body: nonEmpty,
    footer: z.string().min(1).max(2000),
    claim_refs: z.array(z.string().min(1).max(200)).min(1),
    evidence_refs: z.array(z.string().min(1).max(200)),
    policy_ref: z.string().min(1).max(200)
  })
  .strict();

/** A reviewer payload plus the hash of the approved fields. */
export const ReviewerBoundPayloadSchema = ApprovedReviewPayloadSchema.extend({
  binding_hash: z.string().regex(/^[a-f0-9]{64}$/, "expected a lowercase hex sha256 digest")
}).strict();

export type ReviewerBoundPayload = z.infer<typeof ReviewerBoundPayloadSchema>;

function prohibitedError(keys: readonly string[]): ContractError {
  return {
    code: "E_POLICY_BLOCK",
    what_failed: `reviewer input carries prohibited keys: ${keys.join(", ")}`,
    retryable: false,
    what_was_protected: "writer/reviewer isolation: the reviewer sees only the current draft and permitted evidence",
    action: "none",
    reference_id: "reviewer-input",
    issues: keys.map((key) => ({
      path: key,
      message: "remove this key; writer reasoning and draft history must never reach the reviewer"
    }))
  };
}

function validationError(issues: readonly { path: string; message: string }[]): ContractError {
  return {
    code: "E_VALIDATION",
    what_failed: "reviewer input does not match the approved review payload",
    retryable: false,
    what_was_protected: "a reviewer sees a known, closed set of approved fields",
    action: "none",
    reference_id: "reviewer-input",
    issues: [...issues]
  };
}

/**
 * Inspect untrusted reviewer input. Prohibited keys are rejected before schema
 * parsing so the failure names the isolation breach, not a generic parse error.
 */
export function inspectReviewerInput(input: unknown): ContractResult<ApprovedReviewPayload> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return {
      ok: false,
      contract_version: CONTRACT_VERSION,
      error: validationError([{ path: "<root>", message: "expected a reviewer payload object" }])
    };
  }

  const keys = Object.keys(input as Record<string, unknown>);
  const prohibited = keys.filter((key) =>
    (PROHIBITED_REVIEW_KEYS as readonly string[]).includes(key)
  );
  if (prohibited.length > 0) {
    return { ok: false, contract_version: CONTRACT_VERSION, error: prohibitedError(prohibited) };
  }

  const parsed = ApprovedReviewPayloadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      contract_version: CONTRACT_VERSION,
      error: validationError(
        parsed.error.issues.map((issue) => ({
          path: issue.path.join(".") || "<root>",
          message: issue.message
        }))
      )
    };
  }

  return { ok: true, contract_version: CONTRACT_VERSION, value: parsed.data };
}

/** Build the reviewer-bound payload: approved fields plus their binding hash. */
export function reviewerBoundPayload(payload: ApprovedReviewPayload): ReviewerBoundPayload {
  return { ...payload, binding_hash: computeBindingHash(payload) };
}

/** The exact field names the reviewer may see, for UI and test assertions. */
export const REVIEWER_VISIBLE_FIELDS: readonly string[] = APPROVED_REVIEW_FIELDS;
