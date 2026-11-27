import {
  CONTRACT_VERSION,
  FORBIDDEN_TOOL_INPUT_KEYS,
  containsUnslottedDigit,
  type ContractError,
  type ContractResult,
  type ErrorCode,
  type ValidationIssue
} from "@fleqi/domain";
import { WRITER_OUTPUT_SPECS, type WriterOutputs } from "./output-registry.js";
import type { WriterPromptId } from "./prompt-ids.js";
import { REQUIRED_ID_KINDS, type IdKind, type IdRef, type OutputRules, type RuleIssue, type TextField, type ValidationContext } from "./rules.js";

/**
 * Domain validators for writer output (agent-build-plan 8.3): pure functions
 * returning `ContractResult`. They never mutate their input and never throw on
 * model-controlled data.
 */

function failure(
  code: ErrorCode,
  referenceId: string,
  summary: string,
  issues: ValidationIssue[],
  protectedThing: string
): ContractResult<never> {
  const where = issues.map((issue) => issue.path || "<root>").join(", ");
  const error: ContractError = {
    code,
    what_failed: `${summary}${where === "" ? "" : ` at: ${where}`}`.slice(0, 500),
    retryable: false,
    what_was_protected: protectedThing,
    action: "none",
    reference_id: referenceId,
    issues
  };
  return { ok: false, contract_version: CONTRACT_VERSION, error };
}

const ok = <T>(value: T): ContractResult<T> => ({ ok: true, contract_version: CONTRACT_VERSION, value });

/** INV-11, AD-25: no digit in model prose outside a `{{n:slot}}` token. */
export function noUnslottedDigits(
  fields: readonly TextField[],
  referenceId = "no-unslotted-digits"
): ContractResult<readonly TextField[]> {
  const issues: ValidationIssue[] = fields
    .filter((field) => containsUnslottedDigit(field.text))
    .map((field) => ({ path: field.path, message: "a digit appears outside a {{n:slot}} token" }));
  return issues.length === 0
    ? ok(fields)
    : failure(
        "E_SCHEMA_VIOLATION",
        referenceId,
        "Model text contains a digit outside a number slot",
        issues,
        "No model-typed number reached a stored or rendered field."
      );
}

export type IdCandidate = string | { id: string; path?: string };

/** INV-10: every ID the model selected must come from the run's tool results. */
export function idsAllowed(
  ids: readonly IdCandidate[],
  allowlist: readonly string[] | ReadonlySet<string>,
  referenceId = "ids-allowed"
): ContractResult<readonly IdCandidate[]> {
  const allowed = allowlist instanceof Set ? allowlist : new Set(allowlist);
  const issues: ValidationIssue[] = [];
  ids.forEach((candidate, index) => {
    const id = typeof candidate === "string" ? candidate : candidate.id;
    if (!allowed.has(id)) {
      const where = typeof candidate === "string" ? `[${index}]` : (candidate.path ?? `[${index}]`);
      issues.push({ path: where, message: "id was not returned by a tool in this run" });
    }
  });
  return issues.length === 0
    ? ok(ids)
    : failure(
        "E_SCHEMA_VIOLATION",
        referenceId,
        "Output selected an id outside the run allow-list",
        issues,
        "No unlisted id reached a stored field."
      );
}

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(FORBIDDEN_TOOL_INPUT_KEYS);

/** INV-23: no recipient, send or schedule time, tool name or role at any depth of model output. */
export function forbiddenKeys(value: unknown, referenceId = "forbidden-keys"): ContractResult<true> {
  const issues: ValidationIssue[] = [];
  const seen = new Set<object>();
  const walk = (node: unknown, where: string): void => {
    if (typeof node !== "object" || node === null || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, where === "" ? String(index) : `${where}.${index}`));
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      const here = where === "" ? key : `${where}.${key}`;
      if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
        issues.push({ path: here, message: `key ${key} is forbidden in agent output` });
      }
      walk(child, here);
    }
  };
  walk(value, "");
  return issues.length === 0
    ? ok(true)
    : failure(
        "E_POLICY_BLOCK",
        referenceId,
        "Output carries a forbidden key",
        issues,
        "No recipient, time, tool name or role chosen by a model reached a tool."
      );
}

function checkIdRefs(refs: readonly IdRef[], context: ValidationContext, referenceId: string): ValidationIssue[] {
  const byKind = new Map<IdKind, IdRef[]>();
  for (const ref of refs) {
    byKind.set(ref.kind, [...(byKind.get(ref.kind) ?? []), ref]);
  }
  const issues: ValidationIssue[] = [];
  for (const [kind, kindRefs] of byKind) {
    const allowlist = context.allowedIds[kind];
    if (allowlist === undefined) {
      if (REQUIRED_ID_KINDS.has(kind)) {
        for (const ref of kindRefs) {
          issues.push({ path: ref.path, message: `no ${kind} allow-list was supplied; failing closed` });
        }
      }
      continue;
    }
    const result = idsAllowed(
      kindRefs.map((ref) => ({ id: ref.id, path: ref.path })),
      allowlist,
      referenceId
    );
    if (!result.ok) issues.push(...(result.error.issues ?? []));
  }
  return issues;
}

/**
 * Apply, in order: forbidden-key scan on the raw output (`E_POLICY_BLOCK`,
 * first because a strict schema would otherwise report the same key as an
 * unrecognised one), the output schema, then digit, allow-list and cross-field
 * rules (all `E_SCHEMA_VIOLATION`, issues merged into one error).
 * An unregistered prompt ID is a caller error (`E_VALIDATION`).
 */
export function validateAgentOutput<P extends WriterPromptId>(
  promptId: P,
  output: unknown,
  context: ValidationContext
): ContractResult<WriterOutputs[P]> {
  const referenceId = `validate:${promptId}`;
  const spec = WRITER_OUTPUT_SPECS[promptId] as (typeof WRITER_OUTPUT_SPECS)[P] | undefined;
  if (spec === undefined) {
    return failure(
      "E_VALIDATION",
      referenceId,
      `No writer output schema is registered for ${String(promptId)}`,
      [],
      "No output was accepted for an unregistered prompt."
    );
  }

  const keys = forbiddenKeys(output, referenceId);
  if (!keys.ok) return keys;

  const parsed = spec.schema.safeParse(output);
  if (!parsed.success) {
    return failure(
      "E_SCHEMA_VIOLATION",
      referenceId,
      "Output does not match its schema",
      parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      "No unvalidated model output reached a tool input."
    );
  }

  const value = parsed.data as WriterOutputs[P];
  const rules = spec.rules as OutputRules<WriterOutputs[P]>;
  const issues: ValidationIssue[] = [];
  const digits = noUnslottedDigits(rules.textFields(value), referenceId);
  if (!digits.ok) issues.push(...(digits.error.issues ?? []));
  issues.push(...checkIdRefs(rules.idRefs(value), context, referenceId));
  const extra: RuleIssue[] = rules.extra?.(value, context) ?? [];
  issues.push(...extra);

  if (issues.length > 0) {
    return failure(
      "E_SCHEMA_VIOLATION",
      referenceId,
      "Output failed a domain rule",
      issues,
      "No digit, unlisted id or inconsistent field reached a tool input."
    );
  }
  return ok(value);
}
