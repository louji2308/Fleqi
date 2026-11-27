import { z } from "zod";
import {
  EnvironmentIdentitySchema,
  EvidenceModeSchema,
  IsoDateTimeSchema,
  Sha256Schema,
  type ContractResult
} from "@fleqi/domain";
import { parseContract } from "./parse.js";

/**
 * Pinned run record (TD-1-08, LN-05).
 *
 * Source: implementation-plan "Objective exits and gates" (fixture hash,
 * revision, clock, environment, mode) and workflow-and-ui-demo SD-04 (mode
 * labels). A run is only reproducible if the fixture, build revision, clock and
 * mode travel with its result.
 */

export const RunPinSchema = z
  .object({
    fixture_id: z.string().min(1).max(120),
    fixture_sha256: Sha256Schema,
    build_revision: z.string().regex(/^[0-9a-f]{7,40}$/, "expected a git revision"),
    mode: EvidenceModeSchema,
    clock_as_of: IsoDateTimeSchema,
    environment: EnvironmentIdentitySchema
  })
  .strict();

export type RunPin = z.infer<typeof RunPinSchema>;

export interface RunRecord<T> {
  pin: RunPin;
  scenario: string;
  outcome: T;
  started_at: string;
  ended_at: string;
}

/**
 * Execute a scenario under a pinned fixture/revision/mode/clock. The clock is
 * injected, so the same pin yields the same record boundaries.
 */
export function runPinned<T>(
  pinInput: unknown,
  scenario: string,
  execute: (pin: RunPin) => T
): ContractResult<RunRecord<T>> {
  const parsed = parseContract(RunPinSchema, pinInput, "run-pin");
  if (!parsed.ok) {
    return parsed;
  }

  const outcome = execute(parsed.value);
  return {
    ok: true,
    contract_version: parsed.contract_version,
    value: {
      pin: parsed.value,
      scenario,
      outcome,
      started_at: parsed.value.clock_as_of,
      ended_at: parsed.value.clock_as_of
    }
  };
}
