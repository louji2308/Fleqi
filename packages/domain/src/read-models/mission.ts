import { CONTRACT_VERSION } from "../version.js";
import type { ContractVersion } from "../version.js";
import type { AgentRun, ToolCall } from "../contracts/run.js";
import type { EvidenceEntry } from "../contracts/evidence.js";
import type { Receipt } from "../contracts/receipt.js";
import { BrainVersionIdSchema, MissionIdSchema, ReceiptIdSchema, RunIdSchema, ToolCallIdSchema } from "../contracts/ids.js";
import type { BrainVersionId, MissionId, ReceiptId, RunId, ToolCallId } from "../contracts/ids.js";
import {
  sampleAgentRun,
  sampleEvidenceEntry,
  sampleEvidenceId,
  sampleWorkspaceId
} from "./sample.js";

/**
 * SC-05 Missions / Check 2 read model (workflow-and-ui-demo SC-05, BT-4).
 *
 * The mission trace a presenter inspects is composed from the draft contract
 * entities: the agent run, the tool call with its redacted receipt, the brain
 * decision receipt that grounds the proposed mission and the evidence index.
 * No mission entity exists in the draft packet yet; the trace composition is
 * the consumer-side read model for now.
 *
 * Source: workflow-and-ui-demo.md SC-05 / BT-4, implementation-plan WV-2, ARCH
 * §6.1/§6.2/§6.4 and §8.8.
 */

export type MissionReadModel = {
  contract_version: ContractVersion;
  mission_id: MissionId;
  run_id: RunId;
  agent_run: AgentRun;
  tool_call: ToolCall;
  decision_receipt: Receipt;
  evidence: EvidenceEntry[];
};

const missionId: MissionId = MissionIdSchema.parse("018f4c1e-0000-7000-8000-000000000103");
const runId: RunId = RunIdSchema.parse("018f4c1e-0000-7000-8000-000000000102");
const brainReceiptId: ReceiptId = ReceiptIdSchema.parse("018f4c1e-0000-7000-8000-00000000010c");
const toolCallId: ToolCallId = ToolCallIdSchema.parse("018f4c1e-0000-7000-8000-000000000105");

/**
 * Sample-state Missions / Check 2 read model (SC-05) for the TD-1-02 sample
 * fixture: orchestrator run, tool call outcome, brain decision receipt and
 * evidence entry, all simulated.
 */
export const sampleMissionReadModel: MissionReadModel = {
  contract_version: CONTRACT_VERSION,
  mission_id: missionId,
  run_id: runId,
  agent_run: sampleAgentRun,
  tool_call: {
    contract_version: CONTRACT_VERSION,
    tool_call_id: toolCallId,
    workspace_id: sampleWorkspaceId,
    run_id: runId,
    tool: "tool_0001",
    input_hash: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    row_count: 0,
    outcome: "ok",
    latency_ms: 0,
    called_at: "2026-11-25T09:00:03.000Z"
  },
  decision_receipt: {
    contract_version: CONTRACT_VERSION,
    receipt_id: brainReceiptId,
    kind: "brain",
    workspace_id: sampleWorkspaceId,
    subject: {
      mission_id: missionId,
      brain_version_id: BrainVersionIdSchema.parse("018f4c1e-0000-7000-8000-00000000010a")
    },
    value: {
      claim_text: "Synthetic fixture claim: the activation step is the confirmed metric."
    },
    simulated: true,
    issued_at: "2026-11-26T00:00:01.000Z",
    evidence_refs: [sampleEvidenceId],
    redacted: true
  },
  evidence: [sampleEvidenceEntry]
};
