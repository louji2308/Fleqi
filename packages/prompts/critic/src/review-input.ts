import { z } from "zod";
import {
  LeadTierSchema,
  TOOL_SPECS,
  type ContractResult,
  type ToolOutput,
  type ValidationIssue
} from "@fleqi/domain";
import { fail, ok, zodIssues } from "./errors.js";

/**
 * `critic.review` stage 2 input (agent-build-plan §10.6; ARCH §6.7).
 *
 * The Critic sees the current draft, its claim ledger, the evidence card and
 * the rulebook version, plus the review round and account tier it needs to
 * apply the rulebook. Nothing else: no writer reasoning, earlier drafts,
 * confidence, prompt text, raw provider payload or holdout identity.
 */

/**
 * Keys refused at any depth (agent-build-plan §10.6). Copied, not imported:
 * this package depends only on @fleqi/domain and zod. Equality with
 * `PROHIBITED_REVIEW_KEYS` in @fleqi/policy is checked by QA.
 */
export const CRITIC_PROHIBITED_INPUT_KEYS = [
  "writer_reasoning",
  "draft_history",
  "model_confidence",
  "chain_of_thought",
  "prompt_text",
  "raw_provider_payload",
  "holdout_identity"
] as const;

const DraftSchema = TOOL_SPECS.get_draft.output as z.ZodType<ToolOutput<"get_draft">>;
const ClaimLedgerSchema = TOOL_SPECS.get_claim_ledger.output as z.ZodType<ToolOutput<"get_claim_ledger">>;
const EvidenceCardSchema = TOOL_SPECS.get_evidence_card.output as z.ZodType<ToolOutput<"get_evidence_card">>;

export const CriticReviewInputSchema = z
  .object({
    draft: DraftSchema,
    claim_ledger: ClaimLedgerSchema,
    evidence_card: EvidenceCardSchema,
    rulebook_version: z.string().min(1).max(120),
    review_round: z.number().int().min(1).max(3),
    account_tier: LeadTierSchema
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.draft.review_round !== input.review_round) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["review_round"],
        message: "review_round must equal the draft's review_round"
      });
    }
  });
export type CriticReviewInput = z.infer<typeof CriticReviewInputSchema>;

/** Lowercase with separators removed, so `writerReasoning` and `Writer-Reasoning` match too. */
function normaliseKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const PROHIBITED_NORMALISED = new Map<string, string>(
  CRITIC_PROHIBITED_INPUT_KEYS.map((key) => [normaliseKey(key), key])
);

function findProhibitedKeys(root: unknown): ValidationIssue[] {
  const found: ValidationIssue[] = [];
  const seen = new WeakSet<object>();
  const walk = (node: unknown, path: string[]): void => {
    if (node === null || typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach((child, index) => walk(child, [...path, String(index)]));
      return;
    }
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const childPath = [...path, key];
      const match = PROHIBITED_NORMALISED.get(normaliseKey(key));
      if (match !== undefined) {
        found.push({
          path: childPath.join("."),
          message: `prohibited key (${match}): writer reasoning, earlier drafts and similar context must never reach the Critic`
        });
      }
      walk(child, childPath);
    }
  };
  walk(root, []);
  return found;
}

const REFERENCE = "critic.review/input";

/**
 * Inspect untrusted Critic input: a recursive scan for prohibited keys first
 * (`E_POLICY_BLOCK`, so the failure names the isolation breach), then the
 * strict schema (`E_VALIDATION`).
 */
export function inspectCriticInputShape(input: unknown): ContractResult<CriticReviewInput> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return fail(
      "E_VALIDATION",
      "critic input must be an object",
      "the Critic reads a known, closed set of fields",
      REFERENCE,
      [{ path: "<root>", message: "expected a critic review input object" }]
    );
  }
  const prohibited = findProhibitedKeys(input);
  if (prohibited.length > 0) {
    return fail(
      "E_POLICY_BLOCK",
      `critic input carries prohibited keys: ${prohibited.map((issue) => issue.path).join(", ")}`.slice(0, 500),
      "writer/reviewer isolation: the Critic sees only the current draft, claim ledger, evidence card and rulebook",
      REFERENCE,
      prohibited
    );
  }
  const parsed = CriticReviewInputSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "E_VALIDATION",
      "critic input does not match the critic.review input contract",
      "the Critic reads a known, closed set of fields",
      REFERENCE,
      zodIssues(parsed.error)
    );
  }
  return ok(parsed.data);
}
