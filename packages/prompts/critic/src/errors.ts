import type { z } from "zod";
import { CONTRACT_VERSION, type ContractError, type ContractResult, type ErrorCode, type ValidationIssue } from "@fleqi/domain";

export function fail<T>(
  code: ErrorCode,
  what_failed: string,
  what_was_protected: string,
  reference_id: string,
  issues?: readonly ValidationIssue[]
): ContractResult<T> {
  const error: ContractError = {
    code,
    what_failed,
    retryable: false,
    what_was_protected,
    action: "none",
    reference_id,
    ...(issues === undefined ? {} : { issues: [...issues] })
  };
  return { ok: false, contract_version: CONTRACT_VERSION, error };
}

export function ok<T>(value: T): ContractResult<T> {
  return { ok: true, contract_version: CONTRACT_VERSION, value };
}

export function zodIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "<root>",
    message: issue.message
  }));
}
