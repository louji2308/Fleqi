import { CONTRACT_VERSION } from "../version.js";
import type { ContractVersion } from "../version.js";
import type { EvidenceEntry } from "../contracts/evidence.js";
import type { Receipt } from "../contracts/receipt.js";
import { MissionIdSchema, RunIdSchema } from "../contracts/ids.js";
import type { MissionId, RunId } from "../contracts/ids.js";
import {
  sampleAgentRun,
  sampleAssignmentReceiptId,
  sampleEvidenceEntry,
  sampleEvidenceId,
  sampleMissionId,
  sampleRunId,
  sampleWorkspaceId
} from "./sample.js";

/**
 * SC-06 Leads read model (workflow-and-ui-demo SC-06, BT-5).
 *
 * The leads read model opens with the immutable assignment receipt; the
 * treatment-only lead row and aggregate arm totals are carried by the assignment
 * receipt family. The draft packet models the receipt kind and subject but not
 * the arm/totals fields yet, which the producer side must supply before this
 * read model can render a full assigned state.
 *
 * Source: workflow-and-ui-demo.md SC-06 / BT-5, implementation-plan WV-2, ARCH
 * §8.2/§8.5/§8.8.
 */

export type LeadReadModel = {
  contract_version: ContractVersion;
  mission_id: MissionId;
  run_id: RunId;
  assignment: Receipt;
  evidence: EvidenceEntry[];
};

const missionId: MissionId = MissionIdSchema.parse("018f4c1e-0000-7000-8000-000000000103");
const runId: RunId = RunIdSchema.parse("018f4c1e-0000-7000-8000-000000000102");

/**
 * Sample-state Leads read model (SC-06) for the TD-1-02 sample fixture: the
 * immutable assignment receipt and the evidence entry, all simulated.
 */
export const sampleLeadReadModel: LeadReadModel = {
  contract_version: CONTRACT_VERSION,
  mission_id: missionId,
  run_id: runId,
  assignment: {
    contract_version: CONTRACT_VERSION,
    receipt_id: sampleAssignmentReceiptId,
    kind: "assignment",
    workspace_id: sampleWorkspaceId,
    subject: {
      mission_id: missionId,
      run_id: runId
    },
    simulated: true,
    issued_at: "2026-11-26T00:00:01.000Z",
    evidence_refs: [sampleEvidenceId],
    redacted: true
  },
  evidence: [sampleEvidenceEntry]
};
