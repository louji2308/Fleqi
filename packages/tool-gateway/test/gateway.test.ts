import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AGENT_OWN_STORE,
  AGENT_TOOL_GRANTS,
  CONTRACT_VERSION,
  type AgentName,
  type GrantedToolName,
  type RunId,
  type RunTokenClaims,
  type StoreName,
  type ToolCall,
  type ToolInput,
  type WorkspaceId
} from "@fleqi/domain";
import type { RunToken } from "@fleqi/worker";
import { describeToolGatewayContract } from "@fleqi/worker/agents/contract-kit";
import { createToolGateway } from "../src/gateway.js";
import { inputHash } from "../src/errors.js";
import { signRunToken } from "../src/token.js";
import { LOCAL_FIXTURE, LocalToolStore } from "../src/local-store.js";

const NOW = new Date("2026-11-30T12:00:00.000Z");
const WORKSPACE = LOCAL_FIXTURE.workspace_id as string as WorkspaceId;
const OPEN_RUN = "22222222-2222-4222-8222-222222222222" as RunId;
const CLOSED_RUN = "33333333-3333-4333-8333-333333333333" as RunId;
const MISSION = "44444444-4444-4444-8444-444444444444";
const WRITER: AgentName = "conversion_messenger";
const HOLDOUT_MARKERS = [LOCAL_FIXTURE.holdout_lead_id, "holdout-acct"] as const;

type AllowlistOverride = {
  tool_allowlist?: GrantedToolName[];
  write_scopes?: StoreName[];
};

interface HarnessOptions {
  readonly closedRuns?: ReadonlySet<string>;
  readonly receipts?: ToolCall[];
}

function harness(options: HarnessOptions = {}) {
  const kid = "local-test-key";
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const keys = { [kid]: publicKey.export({ type: "spki", format: "pem" }).toString() };
  const closed = options.closedRuns ?? new Set<string>([CLOSED_RUN]);
  const receipts = options.receipts;

  const gateway = createToolGateway({
    keys,
    now: () => NOW,
    isRunClosed: (runId) => closed.has(runId),
    executor: new LocalToolStore(),
    receiptSink: receipts === undefined ? undefined : { record: (call) => { receipts.push(call); } },
    holdoutMarkers: HOLDOUT_MARKERS
  });

  const token = (agent: AgentName, override: AllowlistOverride = {}, runId: RunId = OPEN_RUN): RunToken => {
    const grants = AGENT_TOOL_GRANTS[agent];
    const tool_allowlist = override.tool_allowlist ?? ([...grants.reads, ...grants.writes] as GrantedToolName[]);
    const write_scopes = override.write_scopes ?? [AGENT_OWN_STORE[agent] as StoreName];
    const claims: RunTokenClaims = {
      iss: "fleqi-workflow-engine",
      sub: runId,
      aud: "tool-gateway",
      workspace_id: WORKSPACE,
      agent,
      tool_allowlist,
      write_scopes,
      mission_id: MISSION as RunTokenClaims["mission_id"],
      exp: Math.floor(NOW.getTime() / 1000) + 3600,
      jti: `jti-${agent}-${runId}`,
      kid
    };
    return signRunToken(claims, privateKey);
  };

  return {
    gateway,
    token,
    invalidToken: (): RunToken => {
      const { privateKey: roguePrivateKey } = generateKeyPairSync("ed25519");
      const claims: RunTokenClaims = {
        iss: "fleqi-workflow-engine",
        sub: OPEN_RUN,
        aud: "tool-gateway",
        workspace_id: WORKSPACE,
        agent: WRITER,
        tool_allowlist: ["write_template"],
        write_scopes: ["templates_drafts"],
        exp: Math.floor(NOW.getTime() / 1000) + 3600,
        jti: "jti-invalid",
        kid
      };
      return signRunToken(claims, roguePrivateKey);
    },
    closedRunToken: (agent: AgentName): RunToken => token(agent, {}, CLOSED_RUN)
  };
}

const writeInput: ToolInput<"write_template"> = {
  play_id: "activation-nudge",
  step_id: "step-1",
  subject: "Your setup",
  blocks: [{ kind: "fixed", text: "Hi there" }, { kind: "free_line" }]
};

describeToolGatewayContract("local development gateway", () => {
  const h = harness();
  return {
    gateway: h.gateway,
    token: h.token,
    invalidToken: h.invalidToken,
    closedRunToken: h.closedRunToken,
    write: { agent: WRITER, tool: "write_template" as GrantedToolName, input: writeInput },
    reads: [
      { agent: "buyer_brain" as AgentName, tool: "search_sources" as GrantedToolName, input: { query: "onboarding" } },
      { agent: "conversion_orchestrator" as AgentName, tool: "get_ranked_findings" as GrantedToolName, input: {} },
      { agent: "lead_followup" as AgentName, tool: "get_lead" as GrantedToolName, input: { mission_id: MISSION } },
      { agent: WRITER, tool: "get_evidence_card" as GrantedToolName, input: { evidence_card_id: LOCAL_FIXTURE.evidence_card_id } },
      { agent: WRITER, tool: "get_facts" as GrantedToolName, input: {} },
      { agent: WRITER, tool: "get_template" as GrantedToolName, input: { play_id: "activation-nudge", step_id: "step-1" } }
    ],
    holdoutMarkers: HOLDOUT_MARKERS
  };
});

describe("Tool Gateway receipt and token behaviour", () => {
  it("records redacted write receipts without the input or output value", async () => {
    const receipts: ToolCall[] = [];
    const h = harness({ receipts });
    const token = h.token(WRITER, { write_scopes: ["templates_drafts"] });
    const result = await h.gateway.call(token, "write_template", writeInput);
    expect(result.ok).toBe(true);
    expect(receipts).toHaveLength(1);
    const receipt = receipts[0];
    expect(receipt).toBeDefined();
    if (receipt === undefined) return;
    expect(receipt.contract_version).toBe(CONTRACT_VERSION);
    expect(receipt.run_id).toBe(OPEN_RUN);
    expect(receipt.tool).toBe("write_template");
    expect(receipt.input_hash).toBe(inputHash(writeInput));
    expect(receipt.outcome).toBe("ok");
    expect(JSON.stringify(receipt)).not.toContain("Your setup");
    expect(JSON.stringify(receipt)).not.toContain("template_version_id");
  });

  it("does not record a second receipt for a repeated idempotent write", async () => {
    const receipts: ToolCall[] = [];
    const h = harness({ receipts });
    const token = h.token(WRITER, { write_scopes: ["templates_drafts"] });
    await h.gateway.call(token, "write_template", writeInput);
    await h.gateway.call(token, "write_template", structuredClone(writeInput));
    expect(receipts).toHaveLength(1);
  });

  it("refuses a tampered signed token body", async () => {
    const h = harness();
    const token = h.token(WRITER, { write_scopes: ["templates_drafts"] });
    const [kid, , signature] = token.value.split(".");
    const tampered = { ...token, value: `${kid}.eyJmb28iOiJiYXIifQ.${signature}` };
    const result = await h.gateway.call(tampered, "write_template", writeInput);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("E_TOKEN_INVALID");
  });

  it("excludes the holdout lead from a ledger read", async () => {
    const h = harness();
    const token = h.token("lead_followup");
    const result = await h.gateway.call(token, "get_lead", { mission_id: MISSION });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.stringify(result.value)).not.toContain(LOCAL_FIXTURE.holdout_lead_id);
    expect(JSON.stringify(result.value)).not.toContain("holdout-acct");
    // The aggregate is post-filter; no holdout-derived count is exposed (QA F-2).
    expect(result.value).toEqual({ items: [{ lead_id: LOCAL_FIXTURE.lead_id, account_alias: "acct-one", tier: "B", conversion_state: "new", latest_event_summary: "Signed up" }], total: 1, next_cursor: null });
  });
});
