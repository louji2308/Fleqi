import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  CONTRACT_VERSION,
  RunTokenClaimsSchema,
  type AgentRun,
  type ContractResult,
  type LlmCall,
  type RunResult,
  type RunStep,
  type RunTokenClaims,
  type VerdictRecord
} from "@fleqi/domain";
import { createRegistry, type SpendGuard } from "@fleqi/llm";
import { canonicalJson } from "@fleqi/llm";
import {
  appendAgentStep,
  closeAgentRun,
  isAgentRunClosed,
  openAgentRun,
  readPolicy,
  readWorkspaceRow,
  recordLlmCall,
  recordVerdict,
  type StoreResult
} from "@fleqi/workspace";
import { err, fail, ok } from "../agents/runtime/errors.js";
import type {
  ContextSourcePort,
  OpenRunArgs,
  PolicyGatePort,
  PreflightRequest,
  RunLedgerPort,
  RunStepDetail,
  RunToken,
  UsageSink
} from "../agents/ports/index.js";

/**
 * Live adapters for the agent runtime ports, backed by the product store.
 *
 * Only the ports that the workspace can answer are implemented here:
 *   - RunLedgerPort and UsageSink over the append-only run ledger
 *   - PolicyGatePort over workspace existence, the shared spend guard and the
 *     model registry
 *   - ContextSourcePort over policy and mission rows
 *
 * The tool executor and the agent-owned stores (findings, offers, library)
 * are a separate adapter; until it exists a real agent run stops at assemble
 * with a typed error instead of inventing data.
 */

function toContract<T>(result: StoreResult<T>, reference: string): ContractResult<T> {
  if (result.ok) return ok(result.value);
  const mapped = result.code === "E_VALIDATION" ? "E_VALIDATION" : result.code === "E_RUN_CLOSED" ? "E_RUN_CLOSED" : "E_STATE_CONFLICT";
  return fail(err(mapped, result.message, "nothing was written", reference));
}

export function createRunLedger(db: DatabaseSync): RunLedgerPort {
  return {
    async openRun(args: OpenRunArgs): Promise<ContractResult<AgentRun>> {
      const run: AgentRun = {
        contract_version: CONTRACT_VERSION,
        run_id: args.run_id,
        workspace_id: args.workspace_id,
        ...(args.mission_id === undefined ? {} : { mission_id: args.mission_id }),
        agent: args.agent,
        trigger: args.trigger,
        status: "open",
        jti: args.jti,
        build_id: args.build_id,
        started_at: args.started_at
      };
      return toContract(openAgentRun(db, run), args.run_id);
    },
    async appendStep(step: RunStep, detail?: RunStepDetail): Promise<ContractResult<RunStep>> {
      return toContract(
        appendAgentStep(db, step, detail === undefined ? undefined : (detail as Record<string, unknown>)),
        step.run_id
      );
    },
    async closeRun(args: {
      run_id: string;
      stop_reason: RunResult["stop_reason"];
      closed_at: string;
    }): Promise<ContractResult<RunResult>> {
      return toContract(closeAgentRun(db, args), args.run_id);
    }
  };
}

export function createUsageSink(db: DatabaseSync): UsageSink {
  return {
    async recordLlmCall(call: LlmCall): Promise<ContractResult<LlmCall>> {
      return toContract(recordLlmCall(db, call), call.run_id);
    },
    async recordVerdict(record: VerdictRecord, meta: { run_id: string }): Promise<ContractResult<VerdictRecord>> {
      return toContract(recordVerdict(db, record, meta.run_id), meta.run_id);
    }
  };
}

export function createPolicyGate(db: DatabaseSync, guard: SpendGuard): PolicyGatePort {
  return {
    async preflight(request: PreflightRequest): Promise<ContractResult<{ cleared: true }>> {
      const workspace = readWorkspaceRow(db, request.workspace_id);
      if (!workspace) {
        return fail(
          err("E_PLAN_ENTITLEMENT", "No workspace entitlement exists for this id", "no run was opened", request.workspace_id)
        );
      }
      const spend = await guard.cumulativeUsd();
      if (!spend.ok) return fail(spend.error);
      if (spend.value >= guard.ceilingUsd) {
        return fail(
          err("E_AI_BUDGET_EXHAUSTED", "The AI budget is exhausted", "no run was opened", request.workspace_id)
        );
      }
      if (request.agent === "critic") {
        try {
          createRegistry().resolve("critic");
        } catch {
          return fail(
            err("E_CRITIC_UNAVAILABLE", "The reviewer alias is not served", "no run was opened", request.workspace_id)
          );
        }
      }
      return ok({ cleared: true as const });
    }
  };
}

export function createContextSource(db: DatabaseSync): ContextSourcePort {
  return {
    async read(token, request) {
      const claims = token.claims;
      const workspace = readWorkspaceRow(db, claims.workspace_id);
      if (!workspace) {
        return fail(
          err("E_STATE_CONFLICT", "Unknown workspace", "no context was returned", claims.sub)
        );
      }
      switch (request.name) {
        case "metric_contract":
        case "confirmed_metric_contract": {
          const data = {
            metric_version: readPolicy(db, "metric.version"),
            window_start: readPolicy(db, "finding.window_start"),
            window_end: readPolicy(db, "finding.window_end"),
            activation_event: "first_project_dashboard_at",
            paid_event: "invoice exists",
            holdout_share: Number(readPolicy(db, "holdout.default_share"))
          };
          return ok({ text: JSON.stringify(data), data });
        }
        case "mission_card":
        case "confirmed_card": {
          const mission = db
            .prepare(
              `SELECT id, status, goal, segment, segment_rule, metric, window_start, window_end, forecast_lift,
                 detectable_lift, holdout_share, reason
               FROM mission WHERE workspace_id = ? ORDER BY position DESC LIMIT 1`
            )
            .get(claims.workspace_id) as Record<string, unknown> | undefined;
          if (!mission) {
            return fail(
              err("E_STATE_CONFLICT", "No mission card exists", "no context was returned", claims.sub)
            );
          }
          return ok({
            text: JSON.stringify(mission),
            data: mission,
            ids: { mission_ids: [String(mission.id)] }
          });
        }
        case "section_current_version": {
          const section = request.refs["section"] ?? "facts";
          const facts = db
            .prepare(
              `SELECT statement, state FROM agent_brain_fact
                WHERE workspace_id = ? AND section = ? AND state IN ('inferred','confirmed')
                ORDER BY created_at`
            )
            .all(String(claims.workspace_id), section) as Array<{ statement: string; state: string }>;
          const text =
            facts.length === 0
              ? `No confirmed facts yet for this section (${section}).`
              : facts.map((fact) => `- [${fact.state}] ${fact.statement}`).join("\n");
          return ok({ text, data: { section, facts } });
        }
        default:
          return fail(
            err("E_STATE_CONFLICT", `Unknown context source ${request.name}`, "no context was returned", claims.sub)
          );
      }
    }
  };
}

export type LocalRunKeys = { kid: string; publicKey: KeyObject; privateKey: KeyObject };

/** Ephemeral Ed25519 keys for a local single-process deployment. */
export function createLocalRunKeys(kid = "local-1"): LocalRunKeys {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { kid, publicKey, privateKey };
}

/**
 * Mint a run token for the local gateway.
 *
 * The wire format is the gateway's (`kid.body.signature`, base64url, canonical
 * JSON body). It is duplicated here rather than importing @fleqi/tool-gateway,
 * because the gateway already depends on this package for its port types; an
 * interop test in the gateway suite verifies both sides agree.
 */
export function mintRunToken(
  claims: Omit<RunTokenClaims, "iss" | "aud" | "exp" | "kid"> & { exp?: number },
  keys: LocalRunKeys
): RunToken {
  const full = RunTokenClaimsSchema.parse({
    iss: "fleqi-workflow-engine",
    aud: "tool-gateway",
    kid: keys.kid,
    exp: claims.exp ?? Math.floor(Date.now() / 1000) + 60 * 60,
    ...claims
  });
  const body = Buffer.from(canonicalJson(full)).toString("base64url");
  const signature = sign(null, Buffer.from(`${full.kid}.${body}`, "utf8"), keys.privateKey).toString("base64url");
  return { value: `${full.kid}.${body}.${signature}`, claims: full };
}

/** Exposed for the gateway: closed runs cannot accept tool calls. */
export function runClosed(db: DatabaseSync, runId: string): boolean {
  return isAgentRunClosed(db, runId);
}
