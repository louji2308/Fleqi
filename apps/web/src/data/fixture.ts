/**
 * Versioned Kestrel sample fixture (SD-01–05, PV §18).
 *
 * Kestrel and Priya are fictional. Every value here is sample data and must be
 * rendered with the persistent "Simulated" header and a per-value badge
 * (INV-29, SD-04). No real person, customer, address or provider payload is
 * copied into this file, and holdout identities never appear (INV-03/04/05).
 *
 * The manifest digest is enforced by test/fixture-integrity.test.ts.
 * The results estimate is cross-checked from the arm counts by
 * test/results-math.test.ts (OF §5 formula), never typed as a winning label.
 */

export type SourceKind = "crm" | "usage" | "billing";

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
  trust: "verified source" | "inferred" | "rejected source";
  mapping: { activation: string; paid: string; version: string };
  status: "proposed" | "confirmed" | "rejected";
};

export type QueryReceipt = {
  queryId: string;
  subject: string;
  missionId?: string;
  runId?: string;
  sourceAsOf: string;
  metricVersion: string;
  inputs: Array<{ name: string; value: string }>;
  numerator?: number;
  denominator?: number;
};

export type ArmRow = { arm: "control" | "treatment"; assigned: number; paid: number };

export type Verdict = {
  decision: "pass" | "revise" | "block";
  rule: string;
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
};

export type ApprovalRow = {
  id: string;
  bindingHash: string;
  expiresAt: string;
  sender: string;
  recipientAlias: string;
  subject: string;
  body: string;
  footer: string;
  sendWindow: string;
  state: "queued" | "approved" | "revoked";
  undoReceipt?: { at: string; result: string; intentId: string };
  secondIntent?: {
    intentId: string;
    state: string;
    providerReceipt: { at: string; status: string; providerMessageId: string };
  };
};

export type WorkspaceFixture = {
  manifest: {
    fixtureId: string;
    rngSeed: string;
    asOf: string;
    isSimulated: true;
    site: string;
    sha256: string;
  };
  workspace: { name: string; founder: string; plan: string; asOf: string };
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
    status: "proposed" | "confirmed";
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
    declineReason?: string;
  };
  assignment: {
    receiptId: string;
    allocatedAt: string;
    arms: Array<{ arm: "control" | "treatment"; assigned: number }>;
    treatmentLead: {
      alias: string;
      reason: string;
      tier: string;
    };
    holdoutCheck: { messages: number; tasks: number; note: string };
  };
  drafts: DraftRow[];
  approvals: ApprovalRow[];
  settings: {
    mode: string;
    plan: string;
    lastPresence: string;
    workerEvent: string;
    safetyReceipt: string;
    policy: Array<{ name: string; value: string; receipt: string }>;
  };
  results: {
    window: string;
    status: "Window closed • provisional" | "Window still open";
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
    queryId: string;
    metricVersion: string;
    receipt: QueryReceipt;
  };
};

export const kestrelFixture: WorkspaceFixture = {
  manifest: {
    fixtureId: "SD-02-kestrel-v1",
    rngSeed: "kestrel-demo-2026-12-05",
    asOf: "2026-12-05T09:00:00.000Z",
    isSimulated: true,
    site: "sample",
    sha256: "ccb5a4b42aff3710996cd38a99b10204045af0a0e28f89617279dfc18304892b"
  },
  workspace: {
    name: "Kestrel",
    founder: "Priya",
    plan: "Pro • sample plan",
    asOf: "2026-12-05T09:00:00.000Z"
  },
  sources: [
    {
      id: "src-crm",
      kind: "crm",
      label: "CRM accounts",
      rows: 1240,
      matchRate: 0.982,
      asOf: "2026-12-05T09:00:00.000Z"
    },
    {
      id: "src-usage",
      kind: "usage",
      label: "Product usage events",
      rows: 48120,
      matchRate: 0.914,
      asOf: "2026-12-05T09:00:00.000Z",
      weakest: true
    },
    {
      id: "src-billing",
      kind: "billing",
      label: "Billing invoices",
      rows: 310,
      matchRate: 0.997,
      asOf: "2026-12-05T09:00:00.000Z"
    }
  ],
  matchGate: 0.9,
  facts: [
    {
      id: "fact-activation",
      statement: "Activation means an invited team member opens the first project dashboard.",
      sourceLabel: "Onboarding guide • section 2",
      excerpt:
        "A trial is considered activated once an invited team member opens the first project dashboard. Opens of the marketing site or the settings page do not count.",
      trust: "verified source",
      mapping: {
        activation: "first_project_dashboard_at",
        paid: "subscription_status = active",
        version: "metric-contract-v1"
      },
      status: "proposed"
    },
    {
      id: "fact-trial-window",
      statement: "A trial lasts 14 days from signup, and a paid subscription continues the workspace.",
      sourceLabel: "Pricing page • FAQ",
      excerpt: "Every trial runs for 14 days. Upgrade any time and your workspace keeps its data.",
      trust: "verified source",
      mapping: {
        activation: "n/a",
        paid: "subscription_status = active",
        version: "metric-contract-v1"
      },
      status: "proposed"
    },
    {
      id: "fact-price",
      statement: "The monthly plan costs US$49 per workspace.",
      sourceLabel: "Pricing page • cached copy",
      excerpt: "Plans start at US$39 per month.",
      trust: "rejected source",
      mapping: {
        activation: "n/a",
        paid: "n/a",
        version: "metric-contract-v1"
      },
      status: "rejected"
    }
  ],
  finding: {
    title: "Activation drop-off",
    stalledStep: "Signup → first project dashboard",
    eligible: 800,
    completed: 168,
    window: "2026-10-06 → 2026-11-05 (30 days)",
    queryId: "q-activation-v1",
    metricVersion: "metric-contract-v1",
    runId: "run-sample-000102",
    missionId: "mission-sample-000103",
    receipt: {
      queryId: "q-activation-v1",
      subject: "Activation rate for eligible trials",
      missionId: "mission-sample-000103",
      runId: "run-sample-000102",
      sourceAsOf: "2026-12-05T09:00:00.000Z",
      metricVersion: "metric-contract-v1",
      inputs: [
        { name: "eligible trials", value: "800 (signed up in window, not paid before window)" },
        { name: "completion event", value: "first_project_dashboard_at (fact-activation)" },
        { name: "window", value: "2026-10-06 → 2026-11-05" }
      ],
      numerator: 168,
      denominator: 800
    }
  },
  mission: {
    status: "proposed",
    goal: "Nudge invited solo accounts to open their first project dashboard.",
    trigger: "code: activation_rate < 0.25 for 7 days",
    tool: "tool_0001 • read-only usage summary",
    toolArgs: "{ account_alias: \"kestrel-04\", step: \"first_project\", range: \"30d\" }",
    toolResult: "ok • 12 rows • 41 ms",
    reason:
      "Solo accounts complete the first project step at half the rate of team accounts in the same window.",
    segment: "Trial accounts with one seat, stalled at the first project step for 5+ days",
    metric: "activation_rate",
    window: "next 14 days",
    forecastLift: 0.06,
    detectableLift: 0.055,
    comparison: "assigned control vs assigned treatment"
  },
  assignment: {
    receiptId: "receipt-assignment-00010d",
    allocatedAt: "2026-12-05T08:40:00.000Z",
    arms: [
      { arm: "control", assigned: 400 },
      { arm: "treatment", assigned: 400 }
    ],
    treatmentLead: {
      alias: "founder.04@kestrel.example",
      reason: "Opened the dashboard twice but never created a project; stalled 6 days.",
      tier: "warm"
    },
    holdoutCheck: {
      messages: 0,
      tasks: 0,
      note: "Aggregate-only check. No holdout identity is displayed or exported (INV-03/04/05)."
    }
  },
  drafts: [
    {
      id: "draft-0001",
      recipientAlias: "founder.04@kestrel.example",
      subject: "A quicker first project",
      body: "Hi Priya, your team already opened the dashboard twice. Teams that create their first project in week one are 2x more likely to stay. Here is a two-minute guide to create yours.",
      footer:
        "You received this because you started a Kestrel trial. Unsubscribe. Kestrel • fictional example • kestrel.example",
      claimLedger: [
        {
          claim: "Teams that create a first project in week one are 2x more likely to stay.",
          evidence: "Usage cohort, n=800 eligible trials, simulated fixture; query q-retention-v1",
          queryId: "q-retention-v1"
        }
      ],
      verdict: {
        decision: "revise",
        rule: "grounding.unsupported_comparison",
        offending: "2x more likely",
        excerpt: "Usage cohort, n=800 eligible trials, simulated fixture; query q-retention-v1",
        reviewedAt: "2026-12-05T08:44:00.000Z"
      },
      revision: {
        changedLine: "Teams that create their first project in week one are 2x more likely to stay.",
        before: "Teams that create their first project in week one are 2x more likely to stay.",
        after: "In the sample workspace, teams that created a first project in week one activated more often.",
        freshVerdict: {
          decision: "pass",
          rule: "grounding.claim_in_ledger",
          offending: "",
          excerpt: "Usage cohort, n=800 eligible trials, simulated fixture; query q-retention-v1",
          reviewedAt: "2026-12-05T08:46:00.000Z"
        }
      }
    }
  ],
  approvals: [
    {
      id: "approval-0001",
      bindingHash: "sha256:9f2c41d7a0b85c63e1d4b2a7c09f8e5d3a6b1c4e7f2d9a0b5c8e3f1d6a4b7c2e",
      expiresAt: "2026-12-05T09:15:00.000Z (UTC)",
      sender: "SES sandbox • verified test inbox",
      recipientAlias: "founder.04@kestrel.example",
      subject: "A quicker first project",
      body: "Hi Priya,\n\nYour team already opened the dashboard twice. Here is a two-minute guide to create your first project.\n\nOpen the guide: https://kestrel.example/guide/first-project\n\nYou received this because you started a Kestrel trial. Unsubscribe.",
      footer: "Kestrel • fictional example • sent from a sandbox identity to a verified test inbox",
      sendWindow: "2026-12-05T09:00:00Z → 2026-12-05T09:15:00Z",
      state: "queued",
      undoReceipt: {
        at: "2026-12-05T08:58:00.000Z",
        result: "Revoked • nothing sent",
        intentId: "intent-0001"
      },
      secondIntent: {
        intentId: "intent-0002",
        state: "Queued • approved by a second, separate review",
        providerReceipt: {
          at: "2026-12-05T08:59:30.000Z",
          status: "Provider accepted (simulated)",
          providerMessageId: "sim-provider-012001a2-0000"
        }
      }
    }
  ],
  settings: {
    mode: "Ask mode",
    plan: "Pro • sample plan",
    lastPresence: "2026-12-05T08:58:00.000Z",
    workerEvent: "worker heartbeat ok • 2026-12-05T08:59:00.000Z",
    safetyReceipt: "receipt-safety-000111",
    policy: [
      { name: "Approval expiry", value: "15 minutes from issue; expired approval returns to review", receipt: "cfg-approval-expiry-01" },
      { name: "Daily send cap", value: "200 messages / 24 h (sandbox)", receipt: "cfg-send-cap-01" },
      { name: "Suppression list", value: "Honoured before every send; unsubscribe is immediate", receipt: "cfg-suppression-01" },
      { name: "Pause state", value: "Not paused; automatic pause on bounce/complaint thresholds", receipt: "cfg-pause-01" },
      { name: "Stale-hold test", value: "Dispatch holds when source evidence is older than the window", receipt: "cfg-stale-hold-01" }
    ]
  },
  results: {
    window: "2026-11-21 → 2026-12-05",
    status: "Window closed • provisional",
    arms: [
      { arm: "control", assigned: 400, paid: 18 },
      { arm: "treatment", assigned: 400, paid: 24 }
    ],
    integrity: [
      { check: "Split integrity", result: "pass", detail: "800 assigned once, 400 / 400, no reassignment" },
      { check: "Holdout untouched", result: "pass", detail: "0 messages, 0 tasks (aggregate)" },
      { check: "Guardrails", result: "pass", detail: "No suppression or complaint threshold crossed" }
    ],
    estimate: {
      value: 12,
      low: -13,
      high: 37,
      label: "Directional • not proven",
      guardrails: "Pass",
      retention: "Pending",
      forecastComparison: "Forecast was +0.06 lift; observed +0.015. Below forecast.",
      method:
        "OF §5: difference in paid rates between assigned arms, 95% Wald interval, scaled to 800 assigned accounts. Recomputed from the arm counts by test/results-math.test.ts."
    },
    postTouchObserved: 9,
    queryId: "q-results-v1",
    metricVersion: "metric-contract-v1",
    receipt: {
      queryId: "q-results-v1",
      subject: "Estimated extra paid accounts",
      missionId: "mission-sample-000103",
      runId: "run-sample-000102",
      sourceAsOf: "2026-12-05T09:00:00.000Z",
      metricVersion: "metric-contract-v1",
      inputs: [
        { name: "control", value: "assigned 400, paid 18" },
        { name: "treatment", value: "assigned 400, paid 24" },
        { name: "method", value: "OF §5 Wald interval, scaled to 800" }
      ],
      numerator: 24,
      denominator: 400
    }
  }
};
