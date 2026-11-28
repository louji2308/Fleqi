import type { z } from "zod";
import type { ContractError, ContractResult, ValidationIssue } from "@fleqi/domain";
import { validateAgentOutput, type WriterOutputs, type WriterPromptId } from "@fleqi/prompts";
import type { ContextSourceResult } from "../ports/index.js";
import { err, fail, ok } from "../runtime/errors.js";
import type { ValidateContext, WriteOutcome } from "./types.js";

/** Writer output validation through `@fleqi/prompts` (schema, digits, allow-lists, cross-field rules). */
export function validateWriter<P extends WriterPromptId>(
  promptId: P,
  raw: unknown,
  ctx: ValidateContext<unknown, unknown>
): ContractResult<WriterOutputs[P]> {
  return validateAgentOutput(promptId, raw, {
    allowedIds: ctx.allowedIds,
    ...(ctx.topRankedFindingId === undefined ? {} : { topRankedFindingId: ctx.topRankedFindingId })
  });
}

/** Add handler rule issues to a validated value as one `E_SCHEMA_VIOLATION` (repairable once). */
export function withIssues<T>(value: ContractResult<T>, issues: ValidationIssue[], referenceId: string): ContractResult<T> {
  if (!value.ok || issues.length === 0) return value;
  return fail(
    err(
      "E_SCHEMA_VIOLATION",
      `Output failed a handler rule at: ${issues.map((i) => i.path).join(", ")}`,
      "No inconsistent output reached a tool input.",
      referenceId,
      issues
    )
  );
}

/**
 * Read a structured assembler context (`schemaRef` of the prompt's context spec):
 * the source's `data`, else its text as JSON, validated before it is rendered.
 * A source that fails the schema stops the run before any model call.
 */
export function structuredContext<T>(
  result: ContextSourceResult,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  name: string,
  referenceId: string
): ContractResult<T> {
  let raw: unknown = result.data;
  if (raw === undefined) {
    try {
      raw = JSON.parse(result.text);
    } catch {
      raw = undefined;
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      err(
        "E_VALIDATION",
        `context ${name} does not match its schema`,
        "no model call was made",
        referenceId,
        parsed.error.issues.map((issue) => ({ path: issue.path.join(".") || "<root>", message: issue.message }))
      )
    );
  }
  return ok(parsed.data);
}

export const failed = (error: ContractError): WriteOutcome => ({ kind: "failed", error });

export function missing(what: string, referenceId: string): ContractError {
  return err("E_STATE_CONFLICT", `${what} was not returned by the gateway`, "no model call was made", referenceId);
}
