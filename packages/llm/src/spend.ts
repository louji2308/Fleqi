import { appendFile, mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { ContractResult, LlmMode, LlmUsage } from "@fleqi/domain";
import { fail, ok } from "./errors.js";

/**
 * Spend guard and append-only spend ledger (agent-build-plan §16.5, §16.6; DL-114).
 *
 * Stops: above $60 projected the result carries `report_to_user`; above $80
 * only `gateCritical` requests continue; above $95 every chargeable call is
 * refused; no call starts if its worst-case estimate would cross the ceiling
 * (default $100, `FLEQI_LLM_SPEND_CEILING_USD`). The ledger sits outside the
 * repository so every worktree shares one total. It holds no secret.
 */
export const REPORT_THRESHOLD_USD = 60;
export const GATE_CRITICAL_ONLY_USD = 80;
export const HARD_STOP_USD = 95;
export const DEFAULT_CEILING_USD = 100;

export const SPEND_LEDGER_ENV = "FLEQI_SPEND_LEDGER";
export const SPEND_CEILING_ENV = "FLEQI_LLM_SPEND_CEILING_USD";

export function defaultLedgerPath(): string {
  return join(homedir(), ".fleqi", "spend-ledger.jsonl");
}

export type SpendFlag = "report_to_user" | "gate_critical_only";

export type LedgerKind = "call" | "batch_hold" | "batch_release";

export interface LedgerEntry {
  kind: LedgerKind;
  runId: string;
  promptRef: string;
  alias: string;
  modelId: string;
  mode: LlmMode;
  requestId: string;
  usage?: LlmUsage;
  costUsd: number;
  batchId?: string;
}

export interface LedgerLine extends LedgerEntry {
  ts: string;
  cumulativeUsd: number;
}

export interface Authorization {
  reservationId: string;
  estimateUsd: number;
  cumulativeUsd: number;
  projectedUsd: number;
  flags: SpendFlag[];
}

export interface SpendGuardOptions {
  ledgerPath?: string;
  ceilingUsd?: number;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

function round(usd: number): number {
  return Math.round(usd * 1e8) / 1e8;
}

const PROTECTED = "no model call was started; the shared spend ledger is unchanged";

export class SpendGuard {
  readonly ledgerPath: string;
  readonly ceilingUsd: number;
  private readonly configError: string | undefined;
  private readonly now: () => Date;
  private readonly pending = new Map<string, number>();
  private chain: Promise<unknown> = Promise.resolve();

  constructor(options: SpendGuardOptions = {}) {
    const env = options.env ?? process.env;
    this.ledgerPath = options.ledgerPath ?? env[SPEND_LEDGER_ENV] ?? defaultLedgerPath();
    this.now = options.now ?? (() => new Date());
    const rawCeiling = options.ceilingUsd ?? (env[SPEND_CEILING_ENV] !== undefined ? Number(env[SPEND_CEILING_ENV]) : DEFAULT_CEILING_USD);
    if (!Number.isFinite(rawCeiling) || rawCeiling <= 0) {
      this.configError = `${SPEND_CEILING_ENV} is not a positive number`;
      this.ceilingUsd = 0;
    } else {
      this.configError = undefined;
      this.ceilingUsd = rawCeiling;
    }
  }

  /** Serialise ledger reads and writes within this process. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async readLedgerTotal(): Promise<ContractResult<number>> {
    let text: string;
    try {
      text = await readFile(this.ledgerPath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return ok(0);
      return this.refuse("spend ledger could not be read", "ledger");
    }
    let total = 0;
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]?.trim();
      if (line === undefined || line.length === 0) continue;
      let cost: unknown;
      try {
        cost = (JSON.parse(line) as { costUsd?: unknown }).costUsd;
      } catch {
        return this.refuse(`spend ledger line ${index + 1} is not valid JSON`, "ledger");
      }
      if (typeof cost !== "number" || !Number.isFinite(cost)) {
        return this.refuse(`spend ledger line ${index + 1} has no numeric costUsd`, "ledger");
      }
      total += cost;
    }
    return ok(round(total));
  }

  private refuse<T>(what: string, reference: string): ContractResult<T> {
    return fail({
      code: "E_BUDGET_EXCEEDED",
      what_failed: what,
      retryable: false,
      what_was_protected: PROTECTED,
      action: "none",
      reference_id: `spend:${reference}`
    });
  }

  /** Ledger total plus in-flight reservations of this process. */
  async cumulativeUsd(): Promise<ContractResult<number>> {
    return this.exclusive(() => this.readLedgerTotal());
  }

  /**
   * Reserve `estimateUsd` (worst case) before a call. The reservation counts
   * toward the total until `release` is called after the actual cost is appended.
   */
  async authorize(args: { estimateUsd: number; gateCritical?: boolean; reference: string }): Promise<ContractResult<Authorization>> {
    return this.exclusive(async () => {
      if (this.configError !== undefined) return this.refuse(this.configError, args.reference);
      if (!Number.isFinite(args.estimateUsd) || args.estimateUsd < 0) {
        return this.refuse("cost estimate is not a non-negative number", args.reference);
      }
      const ledger = await this.readLedgerTotal();
      if (!ledger.ok) return ledger;
      let inFlight = 0;
      for (const value of this.pending.values()) inFlight += value;
      const cumulativeUsd = round(ledger.value + inFlight);
      const projectedUsd = round(cumulativeUsd + args.estimateUsd);
      const money = (n: number) => `$${n.toFixed(4)}`;
      if (projectedUsd > this.ceilingUsd) {
        return this.refuse(`estimate ${money(args.estimateUsd)} would cross the spend ceiling ${money(this.ceilingUsd)} (cumulative ${money(cumulativeUsd)})`, args.reference);
      }
      if (projectedUsd > HARD_STOP_USD) {
        return this.refuse(`estimate ${money(args.estimateUsd)} would cross the ${money(HARD_STOP_USD)} hard stop (cumulative ${money(cumulativeUsd)})`, args.reference);
      }
      if (projectedUsd > GATE_CRITICAL_ONLY_USD && args.gateCritical !== true) {
        return this.refuse(`above ${money(GATE_CRITICAL_ONLY_USD)} only gate-critical runs continue (projected ${money(projectedUsd)})`, args.reference);
      }
      const flags: SpendFlag[] = [];
      if (projectedUsd > REPORT_THRESHOLD_USD) flags.push("report_to_user");
      if (projectedUsd > GATE_CRITICAL_ONLY_USD) flags.push("gate_critical_only");
      const reservationId = randomUUID();
      this.pending.set(reservationId, args.estimateUsd);
      return ok({ reservationId, estimateUsd: args.estimateUsd, cumulativeUsd, projectedUsd, flags });
    });
  }

  /**
   * The batch hold still counted in the ledger. `settled` is true once a
   * `batch_release` line exists, so results are never charged twice.
   */
  async batchHoldOutstanding(batchId: string): Promise<
    ContractResult<{ outstandingUsd: number; settled: boolean; runId: string; promptRef: string; alias: string; modelId: string }>
  > {
    return this.exclusive(async () => {
      const total = await this.readLedgerTotal();
      if (!total.ok) return total;
      let text = "";
      try {
        text = await readFile(this.ledgerPath, "utf8");
      } catch {
        text = "";
      }
      let outstanding = 0;
      let settled = false;
      let hold: LedgerLine | undefined;
      for (const raw of text.split(/\r?\n/)) {
        if (raw.trim().length === 0) continue;
        const line = JSON.parse(raw) as LedgerLine;
        if (line.batchId !== batchId) continue;
        if (line.kind === "batch_hold") {
          outstanding += line.costUsd;
          hold = line;
        } else if (line.kind === "batch_release") {
          outstanding += line.costUsd;
          settled = true;
        }
      }
      return ok({
        outstandingUsd: round(outstanding),
        settled,
        runId: hold?.runId ?? "unknown",
        promptRef: hold?.promptRef ?? "unknown",
        alias: hold?.alias ?? "unknown",
        modelId: hold?.modelId ?? "unknown"
      });
    });
  }

  release(reservationId: string): void {
    this.pending.delete(reservationId);
  }

  /** Append one line with the running total. Lines are never rewritten. */
  async append(entry: LedgerEntry): Promise<ContractResult<LedgerLine>> {
    return this.exclusive(async () => {
      if (!Number.isFinite(entry.costUsd)) return this.refuse("ledger entry cost is not a number", entry.runId);
      const ledger = await this.readLedgerTotal();
      if (!ledger.ok) return ledger;
      const line: LedgerLine = {
        ts: this.now().toISOString(),
        ...entry,
        costUsd: round(entry.costUsd),
        cumulativeUsd: round(ledger.value + entry.costUsd)
      };
      try {
        await mkdir(dirname(this.ledgerPath), { recursive: true });
        await appendFile(this.ledgerPath, `${JSON.stringify(line)}\n`, "utf8");
      } catch {
        return this.refuse("spend ledger could not be written", entry.runId);
      }
      return ok(line);
    });
  }
}

/** Per-run token budget (agent-build-plan §9): fail closed when used + this call exceeds the limit. */
export function checkRunTokenBudget(
  budget: { limit: number; used: number },
  callTokens: number,
  reference: string
): ContractResult<{ remaining: number }> {
  const after = budget.used + callTokens;
  if (after > budget.limit) {
    return fail({
      code: "E_BUDGET_EXCEEDED",
      what_failed: `run token budget ${budget.limit} would be exceeded (${budget.used} used + ${callTokens} for this call)`,
      retryable: false,
      what_was_protected: "no model call was started; apply the budget ladder or hand to a person",
      action: "none",
      reference_id: reference
    });
  }
  return ok({ remaining: budget.limit - after });
}
