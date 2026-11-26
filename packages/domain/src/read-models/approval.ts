import { CONTRACT_VERSION } from "../version.js";
import type { ContractVersion } from "../version.js";
import type { AgentRun } from "../contracts/run.js";
import type { EnvironmentIdentity } from "../contracts/environment.js";
import type { EvidenceEntry, EvidenceOperator } from "../contracts/evidence.js";
import type { Receipt } from "../contracts/receipt.js";
import { MissionIdSchema, ReceiptIdSchema, RunIdSchema } from "../contracts/ids.js";
import type { MissionId, ReceiptId, RunId } from "../contracts/ids.js";
import {
  sampleAgentRun,
  sampleEvidenceEntry,
  sampleEvidenceId,
  sampleEnvironmentIdentity,
  sampleMissionId,
  sampleWorkspaceId
} from "./sample.js";

/**
 * Signed-in state read model for the SC-08 Approvals / Check 3 screen
 * (workflow-and-ui-demo SC-08, BT-7).
 *
 * A signed-in review composes the approval receipt the authenticated reviewer
 * confirms, the agent run under review, the evidence index entries and the
 * environment identity. The reviewer is the operator of the confirmation; the
 * independent QA verifier is recorded on the evidence entry.
 *
 * Source: workflow-and-ui-demo.md SC-08 / BT-7, ARCH §10 and §13.9, evidence
 * index implementation-plan EX-01.
 */

export type SignedInApprovalReadModel = {
  contract_version: ContractVersion;
  receipt: Receipt;
  run: AgentRun;
  evidence: EvidenceEntry[];
  environment: EnvironmentIdentity;
  operator: EvidenceOperator;
};

const missionId: MissionId = MissionIdSchema.parse("018f4c1e-0000-7000-8000-000000000103");
const runId: RunId = RunIdSchema.parse("018f4c1e-0000-7000-8000-000000000102");
const approvalReceiptId: ReceiptId = ReceiptIdSchema.parse("018f4c1e-0000-7000-8000-00000000010e");

/**
 * Signed-in approval read model (SC-08) for the TD-1-02 sample fixture: the
 * approval receipt, the reviewed run, the evidence entry and the authenticated
 * reviewer, all simulated.
 */
export const signedInApprovalReadModel: SignedInApprovalReadModel = {
  contract_version: CONTRACT_VERSION,
  receipt: {
    contract_version: CONTRACT_VERSION,
    receipt_id: approvalReceiptId,
    kind: "approval",
    workspace_id: sampleWorkspaceId,
    subject: {
      mission_id: missionId,
      run_id: runId,
      decision_id: "decision_synthetic_01"
    },
    simulated: true,
    issued_at: "2026-11-26T00:00:01.000Z",
    evidence_refs: [sampleEvidenceId],
    redacted: true
  },
  run: sampleAgentRun,
  evidence: [sampleEvidenceEntry],
  environment: sampleEnvironmentIdentity,
  operator: {
    actor_id: "actor:founder:review",
    lane: "LN-07"
  }
};
