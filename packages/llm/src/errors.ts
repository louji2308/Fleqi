import { CONTRACT_VERSION, type ContractError, type ContractResult } from "@fleqi/domain";

export function ok<T>(value: T): ContractResult<T> {
  return { ok: true, contract_version: CONTRACT_VERSION, value };
}

export function fail<T = never>(error: ContractError): ContractResult<T> {
  return {
    ok: false,
    contract_version: CONTRACT_VERSION,
    error: {
      ...error,
      what_failed: clip(error.what_failed),
      what_was_protected: clip(error.what_was_protected),
      reference_id: clip(error.reference_id, 200)
    }
  };
}

function clip(text: string, max = 500): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Replace every occurrence of each secret with a fixed marker. Empty secrets are ignored. */
export function redact(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret !== undefined && secret.length > 0) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}
