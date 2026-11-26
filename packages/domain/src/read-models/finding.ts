import { CONTRACT_VERSION } from "../version.js";
import type { ContractVersion } from "../version.js";
import type { AgentRun } from "../contracts/run.js";
import type { EnvironmentIdentity } from "../contracts/environment.js";
import type { EvidenceEntry } from "../contracts/evidence.js";
import type { Receipt } from "../contracts/receipt.js";
import { MissionIdSchema, RunIdSchema } from "../contracts/ids.js";
import type { MissionId, RunId } from "../contracts/ids.js";
import {
  sampleAgentRun,
  sampleEnvironmentIdentity,
  sampleEvidenceEntry,
  sampleEvidenceId,
  sampleQueryReceiptId,
  sampleWorkspaceId
} from "./sample.js";

/**
 * SC-04 Findings read model (workflow-and-ui-demo SC-04, BT-3).
 *
 * A read model composes the draft contract entities a presenter opens a
 * finding from: the query receipt that carries the displayed value, the agent
 * run that produced it, the evidence index entries and the environment the
 * sample or signed-in state ran under. It reuses the shared contract types
 * from `@fleqi/domain`; it adds no shared field of its own, so any later frozen
 * read-model consumer contract must come from the producer side.
 *
 * Source: workflow-and-ui-demo.md SC-04 / BT-3, receipt rules ARCH §8.8 and
 * §13.9, evidence index implementation-plan EX-01.
 */

export type FindingReadModel = {
  contract_version: ContractVersion;
  mission_id: MissionId;
  run_id: RunId;
  receipt: Receipt;
  run: AgentRun;
  evidence: EvidenceEntry[];
  environment: EnvironmentIdentity;
  simulated: true;
};

const missionId: MissionId = MissionIdSchema.parse("018f4c1e-0000-7000-8000-000000000103");
const runId: RunId = RunIdSchema.parse("018f4c1e-0000-7000-8000-000000000102");

/**
 * Sample-state Findings read model (SC-04) for the TD-1-02 sample fixture: a
 * query receipt over the frozen sample clock, one agent run and one evidence
 * entry, all simulated.
 */
export const sampleFindingReadModel: FindingReadModel = {
  contract_version: CONTRACT_VERSION,
  mission_id: missionId,
  run_id: runId,
  receipt: {
    contract_version: CONTRACT_VERSION,
    receipt_id: sampleQueryReceiptId,
    kind: "query",
    workspace_id: sampleWorkspaceId,
    subject: {
      mission_id: missionId,
      run_id: runId
    },
    value: {
      value_number: 0,
      unit: "count"
    },
    query: {
      query_id: "4123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      query_version: "q-activation-v1",
      metric_contract_version: "metric-contract-v1",
      manifest_hash: "5123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      source_as_of: "2026-11-26T00:00:00.000Z",
      data_age_seconds: 0,
      inputs: {}
    },
    simulated: true,
    issued_at: "2026-11-26T00:00:01.000Z",
    evidence_refs: [sampleEvidenceId],
    redacted: true
  },
  run: sampleAgentRun,
  evidence: [sampleEvidenceEntry],
  environment: sampleEnvironmentIdentity,
  simulated: true
};
