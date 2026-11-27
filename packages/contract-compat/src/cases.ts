import {
  ASSIGNMENT_APPEND_ONLY,
  ASSIGNMENT_WRITER_ROLE,
  MIGRATION_CATALOGUE_SNAPSHOT,
  checkSingleWriter
} from "@fleqi/db";
import { computeBindingHash, inspectReviewerInput, verifyBindingHash } from "@fleqi/policy";
import { executeReset } from "@fleqi/qa-harness";
import { resolveProvenance, SAMPLE_QUERY_RECEIPT } from "@fleqi/receipt-map";
import {
  CONTRACT_VERSION,
  ReceiptSchema,
  sampleFindingReadModel,
  type ContractError
} from "@fleqi/domain";

/**
 * Consumer compatibility cases (TD-1-10, LN-01).
 *
 * Every Track B consumer compiles against one `CONTRACT_VERSION` and proves it
 * with a positive case and a rejected case. A rejected case must fail for the
 * named reason, not merely be malformed.
 *
 * Track A (TD-1-06) is user-coded and is not represented here; its signature
 * stays open until the user delivers it.
 */

export interface CaseResult {
  case: string;
  pass: boolean;
  detail: string;
  code?: string;
}

export interface ConsumerSignature {
  consumer_id: string;
  item: string;
  package_name: string;
  contract_version: string;
  positive: CaseResult;
  rejected: CaseResult;
  signed: boolean;
}

const WORKSPACE_ID = "018f4c1e-0000-7000-8000-000000000001";
const MISSION_ID = "018f4c1e-0000-7000-8000-000000000103";
const RUN_ID = "018f4c1e-0000-7000-8000-000000000102";
const RESET_ID = "018f4c1e-0000-7000-8000-000000000108";
const COMPLETED_AT = "2026-11-26T00:15:00.000Z";

const REVIEW_PAYLOAD = {
  draft_id: "draft-0001",
  mission_id: MISSION_ID,
  recipient_alias: "treatment-lead-01",
  subject: "A shorter path to activation",
  body: "Hello, one step usually helps a team that signed up but has not activated.",
  footer: "You are receiving this because your workspace opted into a test follow-up.",
  claim_refs: ["claim-0001"],
  evidence_refs: ["018f4c1e-0000-7000-8000-000000000107"],
  policy_ref: "policy-0001"
};

const ENVIRONMENT = {
  contract_version: CONTRACT_VERSION,
  environment_id: "env_local_wv0",
  kind: "local",
  cloud_account_ref: "aws:****1234",
  region: "me-central-1",
  build_revision: "732dcbe",
  fixture_digest: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  clock_as_of: "2026-11-26T00:00:00.000Z",
  provider_mode: "local_double",
  production: false,
  reset_approved: true,
  reset_approval_ref: "approval:reset-local-wv0"
} as const;

const RESET_REQUEST = {
  contract_version: CONTRACT_VERSION,
  reset_id: RESET_ID,
  environment: ENVIRONMENT,
  workspace_id: WORKSPACE_ID,
  scope: "fixture_import",
  fixture: {
    fixture_id: "SD-02-kestrel-v1",
    manifest_hash: "7123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
  },
  dispatch_check: { state: "resolved", unresolved_sends: 0, unresolved_workflows: 0 },
  reason: "Compatibility case: clean reset before a seed import.",
  requested_by: { actor_id: "actor:ln-01-builder", lane: "LN-01" },
  approval: {
    approval_ref: "approval:reset-local-wv0",
    approved_by: "actor:ln-05-qa",
    approved_at: "2026-11-26T00:00:00.000Z"
  },
  mode: "test_only"
} as const;

const RESET_PORT = {
  clear: () => ({ rows_deleted: 1, objects_deleted: 0 })
};

function codeOf(error: ContractError | undefined): string {
  return error?.code ?? "<none>";
}

function result(
  caseName: string,
  pass: boolean,
  detail: string,
  code?: string
): CaseResult {
  return code === undefined ? { case: caseName, pass, detail } : { case: caseName, pass, detail, code };
}

/** TD-1-03 backend consumer: one writer per table and a refused second writer. */
function dbSignature(): ConsumerSignature {
  const snapshot = checkSingleWriter(MIGRATION_CATALOGUE_SNAPSHOT.entries);
  const positive = result(
    "migration catalogue keeps one writer per table",
    snapshot.ok && ASSIGNMENT_APPEND_ONLY === true,
    `entries=${MIGRATION_CATALOGUE_SNAPSHOT.entries.length}; assignment_writer=${ASSIGNMENT_WRITER_ROLE}`
  );

  const secondWriter = checkSingleWriter([
    { store: "results", table: "assignment", writer_role: "code_measure" },
    { store: "results", table: "assignment", writer_role: "code_pipeline" }
  ]);
  const rejected = result(
    "second writer is refused",
    !secondWriter.ok && codeOf(secondWriter.error) === "E_ROLE_FORBIDDEN",
    secondWriter.ok ? "unexpectedly accepted a second writer" : secondWriter.error.what_failed,
    secondWriter.ok ? "<none>" : secondWriter.error.code
  );

  return signature("TD-1-03", "@fleqi/db", positive, rejected);
}

/** TD-1-05 frontend read-model consumer: a valid receipt and a missing field. */
function readModelSignature(): ConsumerSignature {
  const valid = ReceiptSchema.safeParse(sampleFindingReadModel.receipt);
  const positive = result(
    "finding read model carries a valid redacted receipt",
    valid.success && sampleFindingReadModel.simulated === true,
    `kind=${sampleFindingReadModel.receipt.kind}; simulated=${String(sampleFindingReadModel.simulated)}`
  );

  const { redacted: _omitted, ...withoutRedacted } = sampleFindingReadModel.receipt;
  const invalid = ReceiptSchema.safeParse(withoutRedacted);
  const paths = invalid.success ? [] : invalid.error.issues.map((issue) => issue.path.join("."));
  const rejected = result(
    "receipt without the redacted flag is rejected",
    !invalid.success && paths.includes("redacted"),
    invalid.success ? "unexpectedly accepted a receipt without redacted" : `failing paths: ${paths.join(", ")}`,
    "E_VALIDATION"
  );

  return signature("TD-1-05", "@fleqi/domain", positive, rejected);
}

/** TD-1-07 security consumer: permitted reviewer input and prohibited keys. */
function policySignature(): ConsumerSignature {
  const accepted = inspectReviewerInput(REVIEW_PAYLOAD);
  const hash = computeBindingHash(REVIEW_PAYLOAD);
  const verified = verifyBindingHash(REVIEW_PAYLOAD, hash);
  const positive = result(
    "reviewer payload is accepted and its binding hash verifies",
    accepted.ok && verified.ok,
    `binding_hash=${hash.slice(0, 12)}…`
  );

  const blocked = inspectReviewerInput({ ...REVIEW_PAYLOAD, writer_reasoning: "hidden" });
  const rejected = result(
    "prohibited writer reasoning is refused",
    !blocked.ok && codeOf(blocked.error) === "E_POLICY_BLOCK",
    blocked.ok ? "unexpectedly accepted writer reasoning" : blocked.error.what_failed,
    blocked.ok ? "<none>" : blocked.error.code
  );

  return signature("TD-1-07", "@fleqi/policy", positive, rejected);
}

/** TD-1-08 QA consumer: a clean reset and an unapproved environment. */
function harnessSignature(): ConsumerSignature {
  const completed = executeReset(RESET_REQUEST, RESET_PORT, COMPLETED_AT);
  const positive = result(
    "clean reset completes and preserves audit records",
    completed.ok && completed.value.status === "completed",
    completed.ok ? `preserved=${completed.value.preserved.join(",")}` : completed.error.what_failed
  );

  const unapproved = executeReset(
    { ...RESET_REQUEST, environment: { ...ENVIRONMENT, reset_approved: false, reset_approval_ref: undefined } },
    RESET_PORT,
    COMPLETED_AT
  );
  const rejected = result(
    "unapproved environment is refused",
    !unapproved.ok && codeOf(unapproved.error) === "E_ENVIRONMENT_NOT_APPROVED",
    unapproved.ok ? "unexpectedly accepted an unapproved environment" : unapproved.error.what_failed,
    unapproved.ok ? "<none>" : unapproved.error.code
  );

  return signature("TD-1-08", "@fleqi/qa-harness", positive, rejected);
}

/** TD-1-09 demo consumer: one resolved provenance entry and a typed number. */
function receiptMapSignature(): ConsumerSignature {
  const resolved = resolveProvenance(SAMPLE_QUERY_RECEIPT);
  const positive = result(
    "sample provenance resolves numerator and denominator",
    resolved.ok && resolved.value.numerator === 25 && resolved.value.denominator === 100,
    resolved.ok ? `${resolved.value.numerator}/${resolved.value.denominator}` : resolved.error.what_failed
  );

  const tampered = {
    ...SAMPLE_QUERY_RECEIPT,
    value: { ...SAMPLE_QUERY_RECEIPT.value, value_number: 0.5 }
  };
  const rejected = result(
    "typed number that the query did not produce is refused",
    !resolveProvenance(tampered).ok &&
      codeOf((resolveProvenance(tampered) as { error?: ContractError }).error) === "E_STALE_DATA",
    "displayed value 0.5 does not match 25/100",
    "E_STALE_DATA"
  );

  return signature("TD-1-09", "@fleqi/receipt-map", positive, rejected);
}

function signature(
  consumerId: string,
  packageName: string,
  positive: CaseResult,
  rejected: CaseResult
): ConsumerSignature {
  return {
    consumer_id: consumerId,
    item: consumerId,
    package_name: packageName,
    contract_version: CONTRACT_VERSION,
    positive,
    rejected,
    signed: positive.pass && rejected.pass
  };
}

export const CONSUMER_SIGNATURES: readonly ConsumerSignature[] = [
  dbSignature(),
  readModelSignature(),
  policySignature(),
  harnessSignature(),
  receiptMapSignature()
];
