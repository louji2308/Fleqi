import { CONTRACT_VERSION } from "../version.js";
import type { ContractVersion } from "../version.js";
import type { AgentRun } from "../contracts/run.js";
import type { EnvironmentIdentity } from "../contracts/environment.js";
import type { EvidenceEntry } from "../contracts/evidence.js";
import {
  EvidenceIdSchema,
  EnvironmentIdSchema,
  MissionIdSchema,
  ReceiptIdSchema,
  RunIdSchema,
  WorkspaceIdSchema
} from "../contracts/ids.js";
import type {
  EnvironmentId,
  EvidenceId,
  MissionId,
  ReceiptId,
  RunId,
  WorkspaceId
} from "../contracts/ids.js";

/**
 * Shared sample fragments for the TD-1-05 typed read-model examples.
 *
 * They are the frozen TD-1-02 sample fixture entities (sample workspace,
 * environment identity, agent run, evidence entry) reused by the read-model
 * examples. No value here is product evidence; the evidence entry stays a shape
 * example.
 */

export const sampleWorkspaceId: WorkspaceId = WorkspaceIdSchema.parse(
  "018f4c1e-0000-7000-8000-000000000001"
);

export const sampleEnvironmentId: EnvironmentId = EnvironmentIdSchema.parse("env_local_wv0");

export const sampleMissionId: MissionId = MissionIdSchema.parse("018f4c1e-0000-7000-8000-000000000103");

export const sampleRunId: RunId = RunIdSchema.parse("018f4c1e-0000-7000-8000-000000000102");

export const sampleQueryReceiptId: ReceiptId = ReceiptIdSchema.parse(
  "018f4c1e-0000-7000-8000-000000000106"
);

export const sampleBrainReceiptId: ReceiptId = ReceiptIdSchema.parse(
  "018f4c1e-0000-7000-8000-00000000010c"
);

export const sampleApprovalReceiptId: ReceiptId = ReceiptIdSchema.parse(
  "018f4c1e-0000-7000-8000-00000000010e"
);

export const sampleAssignmentReceiptId: ReceiptId = ReceiptIdSchema.parse(
  "018f4c1e-0000-7000-8000-00000000010d"
);

export const sampleEvidenceId: EvidenceId = EvidenceIdSchema.parse("018f4c1e-0000-7000-8000-000000000107");

export const sampleEnvironmentIdentity: EnvironmentIdentity = {
  contract_version: CONTRACT_VERSION,
  environment_id: sampleEnvironmentId,
  kind: "local",
  cloud_account_ref: "aws:****1234",
  region: "me-central-1",
  build_revision: "e58f0f3",
  fixture_digest: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  clock_as_of: "2026-11-26T00:00:00.000Z",
  provider_mode: "local_double",
  production: false,
  reset_approved: true,
  reset_approval_ref: "approval:reset-local-wv0"
};

export const sampleAgentRun: AgentRun = {
  contract_version: CONTRACT_VERSION,
  run_id: sampleRunId,
  workspace_id: sampleWorkspaceId,
  mission_id: sampleMissionId,
  agent: "conversion_orchestrator",
  trigger: {
    kind: "schedule",
    ref: "of-4:daily"
  },
  status: "closed",
  stop_reason: "completed",
  jti: "jti_synthetic_01",
  build_id: "build_local_wv0",
  started_at: "2026-11-25T09:00:00.000Z",
  closed_at: "2026-11-25T09:00:05.000Z"
};

export const sampleEvidenceEntry: EvidenceEntry = {
  contract_version: CONTRACT_VERSION,
  evidence_id: sampleEvidenceId,
  exit_id: "EX-01",
  item_id: "TD-1-02",
  revision: {
    build_revision: "e58f0f3",
    contract_version: CONTRACT_VERSION
  },
  environment: sampleEnvironmentIdentity,
  fixture: {
    fixture_id: "SD-02-kestrel-v1",
    sha256: "6123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    mode: "simulated"
  },
  clock_as_of: "2026-11-26T00:00:00.000Z",
  run_id: sampleRunId,
  mission_id: sampleMissionId,
  expected: "Example only: every valid fixture parses.",
  actual: "Example only. This entry is a shape fixture, not run evidence.",
  outcome: "pass",
  redacted_receipt_path: "evidence/example/td-1-02-shape-only.txt",
  operator: {
    actor_id: "actor:ln-01-builder",
    lane: "LN-01"
  },
  verifier: {
    actor_id: "actor:ln-05-qa",
    lane: "LN-05",
    independent: true,
    at: "2026-11-26T00:10:00.000Z"
  },
  created_at: "2026-11-26T00:05:00.000Z"
};
