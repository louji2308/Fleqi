import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSIGNMENT_APPEND_ONLY,
  ASSIGNMENT_WRITER_ROLE,
  MIGRATION_CATALOGUE_SNAPSHOT,
  checkSingleWriter
} from "@fleqi/db";
import {
  CRITIC_PROHIBITED_INPUT_KEYS,
  inspectCriticInputShape,
  parseCriticOutput
} from "@fleqi/critic-prompts";
import { computeBindingHash, inspectReviewerInput, PROHIBITED_REVIEW_KEYS, verifyBindingHash } from "@fleqi/policy";
import { validateAgentOutput, type ValidationContext, type WriterPromptId } from "@fleqi/prompts";
import { executeReset } from "@fleqi/qa-harness";
import { resolveProvenance, SAMPLE_QUERY_RECEIPT } from "@fleqi/receipt-map";
import {
  AGENT_TOOL_GRANTS,
  AliasPreflightInputSchema,
  CONTRACT_VERSION,
  ReceiptSchema,
  TOOL_NAMES,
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
 * Track A (TD-1-06) is represented by the writer and Critic prompt packages.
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

const COMPAT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_PACKAGES = join(COMPAT_DIR, "..", "..");
const WRITER_FIXTURES = join(REPO_PACKAGES, "prompts", "fixtures");
const CRITIC_FIXTURES = join(REPO_PACKAGES, "prompts", "critic", "fixtures");
const DOMAIN_FIXTURES = join(REPO_PACKAGES, "domain", "fixtures");
const WRITER_AGENT_DIRS = ["brain", "analyst", "orchestrator", "followup", "messenger"] as const;

interface WriterFixture {
  prompt_id: WriterPromptId;
  expected_error_code?: string;
  context: ValidationContext;
  output: unknown;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function jsonFiles(dir: string, prefix: string): { name: string; body: unknown }[] {
  return readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".json"))
    .map((name) => ({ name, body: readJson(join(dir, name)) }));
}

function writerFixtures(prefix: string): { name: string; body: WriterFixture }[] {
  return WRITER_AGENT_DIRS.flatMap((agent) =>
    jsonFiles(join(WRITER_FIXTURES, agent), prefix).map((file) => ({
      name: `${agent}/${file.name}`,
      body: file.body as WriterFixture
    }))
  );
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && new Set(a).size === a.length && a.every((item) => b.includes(item));
}

/** TD-1-06 Track A consumer: writer prompts, Critic prompt, alias preflight and tool catalogue. */
function promptsSignature(): ConsumerSignature {
  const validWriters = writerFixtures("valid.");
  const writerFailures = validWriters.filter(
    (fixture) => !validateAgentOutput(fixture.body.prompt_id, fixture.body.output, fixture.body.context).ok
  );
  const validVerdicts = jsonFiles(join(CRITIC_FIXTURES, "verdicts"), "valid.");
  const verdictFailures = validVerdicts.filter((file) => !parseCriticOutput(file.body).ok);
  const reviewerOk = inspectReviewerInput(REVIEW_PAYLOAD).ok;
  const alias = AliasPreflightInputSchema.safeParse(
    readJson(join(DOMAIN_FIXTURES, "llm", "valid.alias-preflight-input.json"))
  );
  const keysEqual = sameSet(CRITIC_PROHIBITED_INPUT_KEYS, PROHIBITED_REVIEW_KEYS);
  const grantTotal = Object.values(AGENT_TOOL_GRANTS).reduce(
    (sum, grant) => sum + grant.reads.length + grant.writes.length,
    0
  );
  const positive = result(
    "writer and critic fixtures validate; reviewer keys, alias preflight and tool catalogue agree",
    validWriters.length > 0 &&
      validVerdicts.length > 0 &&
      writerFailures.length === 0 &&
      verdictFailures.length === 0 &&
      reviewerOk &&
      alias.success &&
      keysEqual &&
      TOOL_NAMES.length === 44 &&
      grantTotal === 46,
    `writer_valid=${validWriters.length}; critic_valid=${validVerdicts.length}; tools=${TOOL_NAMES.length}; grants=${grantTotal}; prohibited_keys_equal=${String(keysEqual)}`
  );

  const invalidWriters = writerFixtures("invalid.");
  const mismatches: string[] = [];
  for (const fixture of invalidWriters) {
    const outcome = validateAgentOutput(fixture.body.prompt_id, fixture.body.output, fixture.body.context);
    const actual = outcome.ok ? "<accepted>" : outcome.error.code;
    if (actual !== fixture.body.expected_error_code) mismatches.push(`${fixture.name}:${actual}`);
  }
  const reviewerBlocked = inspectReviewerInput({ ...REVIEW_PAYLOAD, writer_reasoning: "hidden" });
  const reviewerCode = reviewerBlocked.ok ? "<none>" : reviewerBlocked.error.code;
  const criticValid = jsonFiles(join(CRITIC_FIXTURES, "review-input"), "valid.");
  const nestedBase = criticValid[0]?.body as Record<string, unknown> | undefined;
  const criticBlocked = inspectCriticInputShape({
    ...nestedBase,
    claim_ledger: { entries: [{ nested: { draft_history: [] } }] }
  });
  const criticCode = criticBlocked.ok ? "<none>" : criticBlocked.error.code;
  const revise = jsonFiles(join(CRITIC_FIXTURES, "verdicts"), "invalid.revise-without-rule")[0];
  const reviseOutcome = revise === undefined ? undefined : parseCriticOutput(revise.body);
  const reviseRejected = reviseOutcome !== undefined && !reviseOutcome.ok;
  const rejected = result(
    "invalid writer output, writer reasoning, nested draft history and rule-less revise are refused",
    invalidWriters.length > 0 &&
      mismatches.length === 0 &&
      reviewerCode === "E_POLICY_BLOCK" &&
      criticCode === "E_POLICY_BLOCK" &&
      reviseRejected,
    `writer_invalid=${invalidWriters.length}; mismatches=${mismatches.join(",") || "none"}; reviewer=${reviewerCode}; critic=${criticCode}; revise_without_rule=${reviseOutcome === undefined ? "<missing>" : reviseOutcome.ok ? "accepted" : reviseOutcome.error.code}`,
    reviewerCode
  );

  return signature("TD-1-06", "@fleqi/prompts + @fleqi/critic-prompts", positive, rejected);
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
  promptsSignature(),
  policySignature(),
  harnessSignature(),
  receiptMapSignature()
];
