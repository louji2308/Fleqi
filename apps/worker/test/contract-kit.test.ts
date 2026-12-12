import { generateKeyPairSync } from "node:crypto";
import {
  AGENT_OWN_STORE,
  AGENT_TOOL_GRANTS,
  CONTRACT_VERSION,
  type AgentName,
  type LlmCall,
  type RunId,
  type RunTokenClaims,
  type VerdictRecord
} from "@fleqi/domain";
import { LOCAL_FIXTURE, LocalToolStore, createToolGateway, signRunToken } from "@fleqi/tool-gateway";
import {
  describeContextSourceContract,
  describePolicyGateContract,
  describeRunLedgerContract,
  describeToolGatewayContract,
  describeUsageSinkContract
} from "../src/agents/contract-kit/index.js";
import { err } from "../src/agents/runtime/errors.js";
import {
  InMemoryContextSource,
  InMemoryPolicyGate,
  InMemoryRunLedger,
  InMemoryToolGateway,
  InMemoryUsageSink,
  SequentialIds
} from "../src/agents/testing/index.js";
import type { RunToken } from "../src/agents/ports/index.js";
import { HOLDOUT_LEAD, M1, WS, defaultContext, defaultReads, u } from "./helpers.js";

/** The kit run against the labelled in-memory doubles, so the kit itself is exercised. */

const gatewayHarness = () => {
  const gateway = new InMemoryToolGateway({ reads: defaultReads(), holdoutLeadIds: [HOLDOUT_LEAD] });
  return {
    gateway,
    token: (agent: Parameters<InMemoryToolGateway["mint"]>[0]["agent"], overrides = {}) => gateway.mint({ agent, mission_id: M1, ...overrides }),
    invalidToken: (): RunToken => ({ ...gateway.mint({ agent: "conversion_messenger" }), value: "forged" }),
    closedRunToken: (agent: Parameters<InMemoryToolGateway["mint"]>[0]["agent"]) => {
      const token = gateway.mint({ agent });
      gateway.closeRun(token.claims.sub);
      return token;
    },
    reads: [
      { agent: "lead_followup" as const, tool: "get_lead" as const, input: { mission_id: M1 } },
      { agent: "conversion_orchestrator" as const, tool: "get_ranked_findings" as const, input: {} },
      { agent: "critic" as const, tool: "get_policy" as const, input: {} }
    ],
    write: {
      agent: "conversion_messenger" as const,
      tool: "write_template" as const,
      input: { play_id: "activation-nudge", step_id: "step-1", subject: "Hello", blocks: [{ kind: "free_line" }] }
    },
    holdoutMarkers: [HOLDOUT_LEAD, "holdout-acct"]
  };
};

describeToolGatewayContract("in-memory double (test-only)", gatewayHarness);

/**
 * The same kit against the real gateway over the labelled local store. It lives
 * in the worker because only the deployable depends on both packages (the
 * gateway must not depend on a deployable).
 */
const realGatewayHarness = () => {
  const kid = "local-test-key";
  const now = new Date("2026-11-30T12:00:00.000Z");
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const keys = { [kid]: publicKey.export({ type: "spki", format: "pem" }).toString() };
  const openRun = u(7001) as RunId;
  const closedRun = u(7002) as RunId;
  const mission = u(7003);
  const writer = "conversion_messenger" as const;
  const holdoutMarkers = [LOCAL_FIXTURE.holdout_lead_id, "holdout-acct"] as const;
  const gateway = createToolGateway({
    keys,
    now: () => now,
    isRunClosed: (runId) => runId === closedRun,
    executor: new LocalToolStore(),
    holdoutMarkers
  });
  const token = (
    agent: AgentName,
    override: { tool_allowlist?: string[]; write_scopes?: string[] } = {},
    runId: RunId = openRun
  ): RunToken => {
    const grants = AGENT_TOOL_GRANTS[agent];
    const claims = {
      iss: "fleqi-workflow-engine",
      sub: runId,
      aud: "tool-gateway",
      workspace_id: LOCAL_FIXTURE.workspace_id,
      agent,
      tool_allowlist: override.tool_allowlist ?? [...grants.reads, ...grants.writes],
      write_scopes: override.write_scopes ?? [AGENT_OWN_STORE[agent]],
      mission_id: mission,
      exp: Math.floor(now.getTime() / 1000) + 3600,
      jti: `jti-${agent}-${runId}`,
      kid
    } as RunTokenClaims;
    return signRunToken(claims, privateKey);
  };
  return {
    gateway,
    token,
    invalidToken: (): RunToken => {
      const { privateKey: rogue } = generateKeyPairSync("ed25519");
      return signRunToken(
        {
          iss: "fleqi-workflow-engine",
          sub: openRun,
          aud: "tool-gateway",
          workspace_id: LOCAL_FIXTURE.workspace_id,
          agent: writer,
          tool_allowlist: ["write_template"],
          write_scopes: ["templates_drafts"],
          exp: Math.floor(now.getTime() / 1000) + 3600,
          jti: "jti-invalid",
          kid
        } as RunTokenClaims,
        rogue
      );
    },
    closedRunToken: (agent: AgentName): RunToken => token(agent, {}, closedRun),
    write: {
      agent: writer,
      tool: "write_template" as const,
      input: { play_id: "activation-nudge", step_id: "step-1", subject: "Hello", blocks: [{ kind: "free_line" as const }] }
    },
    reads: [
      { agent: "buyer_brain" as const, tool: "search_sources" as const, input: { query: "onboarding" } },
      { agent: "conversion_orchestrator" as const, tool: "get_ranked_findings" as const, input: {} },
      { agent: "lead_followup" as const, tool: "get_lead" as const, input: { mission_id: mission } },
      { agent: writer, tool: "get_evidence_card" as const, input: { evidence_card_id: LOCAL_FIXTURE.evidence_card_id } },
      { agent: writer, tool: "get_facts" as const, input: {} },
      { agent: writer, tool: "get_template" as const, input: { play_id: "activation-nudge", step_id: "step-1" } }
    ],
    holdoutMarkers
  };
};

describeToolGatewayContract("real gateway over the local store", realGatewayHarness);

let runCounter = 0;
describeRunLedgerContract("in-memory double (test-only)", () => ({
  ledger: new InMemoryRunLedger(),
  newRun: () => {
    runCounter += 1;
    return {
      run_id: u(5000 + runCounter) as RunId,
      workspace_id: WS as never,
      agent: "conversion_analyst" as const,
      trigger: { kind: "event" as const, ref: "kit" },
      jti: `jti-${runCounter}`,
      build_id: "kit",
      started_at: "2026-11-27T12:00:00.000Z"
    };
  }
}));

describeUsageSinkContract("in-memory double (test-only)", () => ({
  sink: new InMemoryUsageSink(),
  validCall: (): LlmCall =>
    ({
      contract_version: CONTRACT_VERSION,
      llm_call_id: u(6001),
      run_id: u(6002),
      workspace_id: WS,
      agent: "critic",
      prompt_ref: "critic.review@0.1.0",
      alias: "critic",
      model_id: "fake:critic",
      effort: "medium",
      mode: "realtime",
      stop_reason: "end_turn",
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      request_id: "fake-1",
      evidence_mode: "simulated",
      started_at: "2026-11-27T12:00:00.000Z",
      ended_at: "2026-11-27T12:00:01.000Z"
    }) as LlmCall,
  validVerdict: (): VerdictRecord =>
    ({
      contract_version: CONTRACT_VERSION,
      verdict_id: u(6003),
      draft_id: u(6004),
      review_round: 1,
      decision: "pass",
      rule_id: null,
      offending_span: null,
      reason: "Clean",
      writer_alias: "small",
      writer_model_id: "fake:small",
      reviewer_alias: "critic",
      reviewer_model_id: "fake:critic",
      independence_level: "tier",
      prompt_ref: "critic.review@0.1.0",
      decided_at: "2026-11-27T12:00:02.000Z"
    }) as VerdictRecord
}));

describePolicyGateContract("in-memory double (test-only)", () => {
  const gate = new InMemoryPolicyGate((request) =>
    request.agent === "critic" ? err("E_CRITIC_UNAVAILABLE", "critic paused", "drafts wait", "gate") : undefined
  );
  const base = {
    workspace_id: WS as never,
    prompt_ref: "analyst.explain@0.1.0" as never,
    alias: "mid" as const,
    mode: "realtime" as const
  };
  return {
    gate,
    cleared: [{ ...base, agent: "conversion_analyst" as const }],
    refused: [{ ...base, agent: "critic" as const, alias: "critic" as const }]
  };
});

describeContextSourceContract("in-memory double (test-only)", () => {
  const ids = new SequentialIds("cccccccc");
  const gateway = new InMemoryToolGateway({ ids });
  const valid = new Set<string>();
  return {
    source: new InMemoryContextSource(defaultContext(), (token) => valid.has(token.value)),
    token: (agent: Parameters<InMemoryToolGateway["mint"]>[0]["agent"]) => {
      const token = gateway.mint({ agent });
      valid.add(token.value);
      return token;
    },
    invalidToken: () => ({ ...gateway.mint({ agent: "lead_followup" }), value: "forged" }),
    requests: [
      { agent: "lead_followup" as const, request: { name: "confirmed_card", refs: { mission_id: M1 } as Record<string, string> } },
      { agent: "conversion_analyst" as const, request: { name: "metric_contract", refs: { diagnostic_id: "C01" } as Record<string, string> } }
    ],
    holdoutMarkers: [HOLDOUT_LEAD]
  };
});
