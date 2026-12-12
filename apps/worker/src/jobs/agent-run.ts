import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  AGENT_OWN_STORE,
  AGENT_TOOL_GRANTS,
  AgentNameSchema,
  MissionIdSchema,
  RunTokenClaimsSchema,
  type AgentName,
  type PromptRef
} from "@fleqi/domain";
import { AGENT_DEFINITIONS, PROMPTS, type PromptId } from "@fleqi/prompts";
import { SpendGuard, createAnthropicAdapter, createRegistry, type LLMPort } from "@fleqi/llm";
import { createSqliteToolStore, createToolGateway } from "@fleqi/tool-gateway";
import { runAgent, promptResolver, type RunOutcome } from "../agents/index.js";
import type { JobHandlerMap } from "@fleqi/workspace";
import {
  createContextSource,
  createLocalRunKeys,
  createPolicyGate,
  createRunLedger,
  createUsageSink,
  mintRunToken,
  runClosed
} from "./agent-ports.js";

/**
 * Product entry point for a real agent run (P-6.3b-ii).
 *
 * The Workflow Engine seam is this module: it mints the run token, builds the
 * gateway over the workspace tool store, and hands the runtime its live ports.
 * Nothing here starts a run from inside an agent (INV-13); a run starts because
 * an operator enqueued an `agent_run` job through the API.
 *
 *   FLEQI_LLM_KEY_FILE  model key file (default ~/.fleqi/llm-key.txt)
 *   ANTHROPIC_API_KEY   alternative on hosts without a home directory
 */

export const AgentRunPayloadSchema = z
  .object({
    agent: AgentNameSchema,
    promptId: z.string().min(3).max(120),
    inputs: z.record(z.string(), z.unknown()),
    missionId: MissionIdSchema.optional()
  })
  .strict();
export type AgentRunPayload = z.infer<typeof AgentRunPayloadSchema>;

export interface AgentRunner {
  run(payload: AgentRunPayload & { workspaceId: string }): Promise<RunOutcome>;
}

export function createAgentRunner(options: {
  db: DatabaseSync;
  env?: NodeJS.ProcessEnv;
  llm?: LLMPort;
  spendGuard?: SpendGuard;
}): AgentRunner {
  const { db } = options;
  const env = options.env ?? process.env;
  const guard = options.spendGuard ?? new SpendGuard({ env });
  const llm = options.llm ?? createAnthropicAdapter({ spendGuard: guard, env });

  return {
    async run(payload) {
      const definition = AGENT_DEFINITIONS[payload.agent];
      const prompt = PROMPTS.require(payload.promptId as PromptId);
      const grants = AGENT_TOOL_GRANTS[payload.agent];
      const keys = createLocalRunKeys();
      const runId = randomUUID();
      const claims = RunTokenClaimsSchema.parse({
        iss: "fleqi-workflow-engine",
        sub: runId,
        aud: "tool-gateway",
        workspace_id: payload.workspaceId,
        agent: payload.agent,
        tool_allowlist: [...grants.reads, ...grants.writes],
        write_scopes: [AGENT_OWN_STORE[payload.agent]],
        ...(payload.missionId === undefined ? {} : { mission_id: payload.missionId }),
        exp: Math.floor(Date.now() / 1000) + 60 * 60,
        jti: randomUUID(),
        kid: keys.kid
      });
      // mintRunToken re-signs the same claims; the parsed object only pins the shape.
      const token = mintRunToken(claims, keys);
      const gateway = createToolGateway({
        keys: { [keys.kid]: keys.publicKey },
        now: () => new Date(),
        isRunClosed: (id) => runClosed(db, id),
        executor: createSqliteToolStore(db)
      });
      const mode = db.prepare("SELECT mode FROM workspace WHERE id = ?").get(payload.workspaceId) as
        | { mode: string }
        | undefined;
      return runAgent(
        {
          definition,
          promptRef: PROMPTS.ref(prompt) as PromptRef,
          trigger: { kind: "human_confirmation", ref: "operator:agent-run" },
          token,
          inputs: payload.inputs,
          mode: "realtime",
          simulated: mode?.mode === "sample"
        },
        {
          llm,
          registry: createRegistry(),
          gateway,
          ledger: createRunLedger(db),
          policy: createPolicyGate(db, guard),
          usage: createUsageSink(db),
          context: createContextSource(db),
          clock: {
            now: () => new Date(),
            sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
          },
          ids: { uuid: () => randomUUID() },
          prompts: promptResolver(),
          buildId: "fleqi-worker",
          live: true
        }
      );
    }
  };
}

/**
 * The `agent_run` queue handler. One job = one agent run; the outcome is
 * written to the decision log either way, and only a transient failure is
 * retried (a policy or budget stop is terminal for this job).
 */
export function agentHandlers(env: NodeJS.ProcessEnv = process.env): JobHandlerMap {
  const runners = new Map<DatabaseSync, AgentRunner>();
  return {
    async agent_run(db, job, now) {
      let parsed: AgentRunPayload;
      try {
        parsed = AgentRunPayloadSchema.parse(JSON.parse(job.payload));
      } catch (error) {
        return { error: `Invalid agent_run payload: ${error instanceof Error ? error.message : String(error)}`, terminal: true };
      }
      const prompt = PROMPTS.get(parsed.promptId as PromptId);
      if (prompt === undefined) {
        return { error: `Prompt ${parsed.promptId} is not registered.`, terminal: true };
      }
      if (prompt.owner !== parsed.agent) {
        return { error: `Prompt ${parsed.promptId} belongs to ${prompt.owner}, not ${parsed.agent}.`, terminal: true };
      }
      let runner = runners.get(db);
      if (runner === undefined) {
        runner = createAgentRunner({ db, env });
        runners.set(db, runner);
      }
      const outcome = await runner.run({ workspaceId: job.workspace_id, ...parsed });
      db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
        now,
        "runner:agent_run",
        outcome.status === "completed" ? "agent.completed" : "agent.stopped",
        `${outcome.agent} ${outcome.prompt_ref} run ${outcome.run_id}: ${outcome.status} (${outcome.stop_reason})` +
          (outcome.error ? `; ${outcome.error.what_failed}` : "")
      );
      if (outcome.status === "completed") {
        return { note: `${outcome.agent} ${outcome.prompt_ref} completed as ${outcome.run_id}.` };
      }
      const retryable = outcome.error?.retryable === true || outcome.stop_reason === "transient_exhausted";
      return {
        error: `${outcome.agent} ${outcome.prompt_ref} stopped: ${outcome.stop_reason}${outcome.error ? ` (${outcome.error.what_failed})` : ""}.`,
        terminal: !retryable
      };
    }
  };
}
