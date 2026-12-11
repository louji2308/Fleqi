import { CONTRACT_VERSION } from "@fleqi/domain";

/**
 * Product workspace read-model contract (view v1).
 *
 * This is the single source of truth for what a screen renders. The HTTP API
 * serves it, the SPA consumes it, tests assert it. It replaces the hand-written
 * duplicate types that previously lived in `apps/web/src/data/fixture.ts`
 * (LN-03 / TD-1-05: typed read-model consumers, no duplicate shared type).
 *
 * Every number in this view is produced by a query in `queries.ts` over rows in
 * the SQLite store. Nothing here is typed by hand (ND-04 / DQD-03).
 */

export const WORKSPACE_VIEW_VERSION = "1.0.0" as const;
export const DOMAIN_CONTRACT_VERSION = CONTRACT_VERSION;

export type WorkspaceMode = "sample" | "live";
export type SourceKind = "crm" | "usage" | "billing";
export type Arm = "holdout" | "control" | "treatment";
export type FactStatus = "proposed" | "confirmed" | "rejected";
export type FactTrust = "verified source" | "inferred" | "rejected source";
export type VerdictDecision = "pass" | "revise" | "block";
export type MissionStatus = "none" | "proposed" | "confirmed" | "declined" | "running" | "closed";
export type ApprovalState = "queued" | "approved" | "revoked" | "sent" | "expired";

export type SourceRow = {
  id: string;
  kind: SourceKind;
  label: string;
  rows: number;
  matchRate: number;
  asOf: string;
  weakest?: boolean;
};

export type FactRow = {
  id: string;
  statement: string;
  sourceLabel: string;
  excerpt: string;
  trust: FactTrust;
  mapping: { activation: string; paid: string; version: string };
  status: FactStatus;
  updatedAt: string;
  /** Receipt that resolves this fact to its quoted source (ARCH §13.9). */
  receiptId?: string;
};

/** One displayed value plus the provenance needed to audit it (ARCH §13.9). */
export type QueryReceipt = {
  receiptId: string;
  queryId: string;
  subject: string;
  missionId?: string;
  runId?: string;
  sourceAsOf: string;
  metricVersion: string;
  inputs: Array<{ name: string; value: string }>;
  numerator?: number;
  denominator?: number;
  simulated: boolean;
};

export type ArmRow = { arm: "control" | "treatment"; assigned: number; paid: number };

export type Verdict = {
  decision: VerdictDecision;
  /** Real rulebook id (`truth.*`, `ai_claims.*`, `ethics.*`, `relevance.*`, `compliance.*`) or null on pass. */
  rule: string | null;
  offending: string;
  excerpt: string;
  reviewedAt: string;
};

export type DraftRow = {
  id: string;
  recipientAlias: string;
  subject: string;
  body: string;
  footer: string;
  claimLedger: Array<{ claim: string; evidence: string; queryId: string }>;
  verdict: Verdict;
  revision?: { changedLine: string; before: string; after: string; freshVerdict: Verdict };
  receiptId?: string;
};

export type ApprovalRow = {
  id: string;
  approvalId: string;
  bindingHash: string;
  issuedAt: string;
  expiresAt: string;
  sender: string;
  recipientAlias: string;
  subject: string;
  body: string;
  footer: string;
  sendWindow: string;
  state: ApprovalState;
  undoReceipt?: { at: string; result: string; intentId: string };
  secondIntent?: {
    intentId: string;
    state: string;
    providerReceipt: { at: string; status: string; providerMessageId: string };
  };
};

export type PolicyRow = {
  name: string;
  value: string;
  receipt: string;
  key?: string;
  source?: string;
};

export type HoldoutCheck = {
  holdoutShare: number;
  holdoutAssigned: number;
  messages: number;
  tasks: number;
  note: string;
};

export type Capabilities = {
  canLoadSample: boolean;
  canReset: boolean;
  canFreezeBaseline: boolean;
  canConfirmMission: boolean;
  canDeclineMission: boolean;
  canApprove: boolean;
  canAdvance: boolean;
  canUndo: boolean;
  canSecondIntent: boolean;
};

export type WorkspaceView = {
  viewVersion: typeof WORKSPACE_VIEW_VERSION;
  domainContractVersion: typeof DOMAIN_CONTRACT_VERSION;
  revision: number;
  mode: WorkspaceMode;
  simulated: boolean;
  manifest: {
    fixtureId: string;
    rngSeed: string;
    asOf: string;
    isSimulated: boolean;
    site: string;
    sha256: string;
    databasePath: string;
  };
  workspace: {
    id: string;
    name: string;
    founder: string;
    plan: string;
    asOf: string;
    baselineFrozen: boolean;
    baselineFrozenAt: string | null;
  };
  sources: SourceRow[];
  matchGate: number;
  facts: FactRow[];
  finding: {
    title: string;
    stalledStep: string;
    eligible: number;
    completed: number;
    window: string;
    queryId: string;
    metricVersion: string;
    runId: string;
    missionId: string;
    receipt: QueryReceipt;
  };
  mission: {
    id: string;
    status: MissionStatus;
    goal: string;
    trigger: string;
    tool: string;
    toolArgs: string;
    toolResult: string;
    reason: string;
    segment: string;
    metric: string;
    window: string;
    forecastLift: number;
    detectableLift: number;
    comparison: string;
    holdoutShare: number;
    declineReason?: string;
  };
  assignment: {
    receiptId: string | null;
    allocatedAt: string;
    arms: Array<{ arm: Arm; assigned: number }>;
    treatmentLead: { alias: string; reason: string; tier: string };
    holdoutCheck: HoldoutCheck;
  };
  drafts: DraftRow[];
  approvals: ApprovalRow[];
  settings: {
    mode: string;
    plan: string;
    lastPresence: string;
    workerEvent: string;
    safetyReceipt: string;
    policy: PolicyRow[];
  };
  results: {
    hasResults: boolean;
    window: string;
    status: "Window closed • provisional" | "Window still open" | "No closed mission yet";
    closingAt?: string;
    arms: ArmRow[];
    integrity: Array<{ check: string; result: "pass" | "fail"; detail: string }>;
    estimate: {
      value: number;
      low: number;
      high: number;
      label: string;
      guardrails: string;
      retention: string;
      forecastComparison: string;
      method: string;
    };
    postTouchObserved: number;
    postTouchReceiptId?: string;
    queryId: string;
    metricVersion: string;
    receipt: QueryReceipt | null;
  };
  /** Inbound replies read from the real mailbox (or posted by a webhook). */
  inbox: Array<{
    id: string;
    account: string;
    kind: string;
    occurredAt: string;
    excerpt: string;
    linkedToTouch: boolean;
  }>;
  capabilities: Capabilities;
};

export type WorkspaceErrorCode =
  | "E_NOT_FOUND"
  | "E_STATE"
  | "E_EXPIRED"
  | "E_CAPPED"
  | "E_HOLDOUT"
  | "E_VALIDATION"
  | "E_FORBIDDEN"
  | "E_UNAUTHORIZED"
  | "E_CONFLICT";

export type WorkspaceError = {
  code: WorkspaceErrorCode;
  message: string;
  /** Machine-readable detail safe to display (never a secret or holdout identity). */
  detail?: Record<string, string | number | boolean>;
};

export type CommandResult<T> = { ok: true; value: T } | { ok: false; error: WorkspaceError };
