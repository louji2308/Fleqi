import { CONTRACT_VERSION, type ContractResult, type ValidationIssue } from "@fleqi/domain";
import { PROHIBITED_REVIEW_KEYS } from "./review-input.js";

/**
 * Recursive prohibited-key scan for Critic input (TD-1-16; agent-build-plan
 * §10.6 stage 2 input, §11 INV-15 "deep input scan").
 *
 * `inspectReviewerInput` checks only top-level keys of the approved review
 * payload and stays unchanged. This scan walks every object and array, and
 * matches keys case- and separator-insensitively, so `writerReasoning`,
 * `Writer-Reasoning` and `writer reasoning` all count as `writer_reasoning`.
 */

function normaliseKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const PROHIBITED_NORMALISED = new Map<string, string>(
  PROHIBITED_REVIEW_KEYS.map((key) => [normaliseKey(key), key])
);

export function findProhibitedKeysDeep(root: unknown): ValidationIssue[] {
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

const REFERENCE = "critic-input-deep";

export function inspectCriticInputDeep<T>(input: T): ContractResult<T> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return {
      ok: false,
      contract_version: CONTRACT_VERSION,
      error: {
        code: "E_VALIDATION",
        what_failed: "critic input must be an object",
        retryable: false,
        what_was_protected: "the Critic reads a known, closed set of fields",
        action: "none",
        reference_id: REFERENCE,
        issues: [{ path: "<root>", message: "expected a critic input object" }]
      }
    };
  }
  const prohibited = findProhibitedKeysDeep(input);
  if (prohibited.length > 0) {
    return {
      ok: false,
      contract_version: CONTRACT_VERSION,
      error: {
        code: "E_POLICY_BLOCK",
        what_failed: `critic input carries prohibited keys: ${prohibited.map((issue) => issue.path).join(", ")}`.slice(0, 500),
        retryable: false,
        what_was_protected: "writer/reviewer isolation: the Critic sees only the current draft and permitted evidence",
        action: "none",
        reference_id: REFERENCE,
        issues: prohibited
      }
    };
  }
  return { ok: true, contract_version: CONTRACT_VERSION, value: input };
}
