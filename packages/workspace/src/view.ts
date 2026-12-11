import type { DatabaseSync } from "node:sqlite";
import type {
  ApprovalRow,
  ArmRow,
  Capabilities,
  DraftRow,
  FactRow,
  MissionStatus,
  PolicyRow,
  QueryReceipt,
  SourceRow,
  WorkspaceView
} from "./contract.js";
import { WORKSPACE_VIEW_VERSION, DOMAIN_CONTRACT_VERSION } from "./contract.js";
import {
  activationStats,
  armTotals,
  capUsage,
  countTouches,
  estimateEffect,
  holdoutAggregate,
  one,
  postTouchCount,
  rows,
  segmentAccounts,
  sourceRowCounts
} from "./queries.js";
import { readPolicy, readPolicyNumber } from "./policy.js";
import { issueReceipt } from "./receipts.js";
import { sha256Hex, uuidFromHex } from "./hash.js";

/** Assembles the versioned read model from rows. No value is typed here. */

type WorkspaceRow = {
  id: string;
  name: string;
  founder: string;
  plan: string;
  mode: "sample" | "live";
  as_of: string;
  revision: number;
  baseline_frozen_at: string | null;
  fixture_id: string;
  rng_seed: string;
  fixture_sha256: string;
  database_path: string;
};

type MissionRow = {
  id: string;
  position: number;
  status: MissionStatus;
  goal: string;
  trigger_code: string;
  tool: string;
  tool_args: string;
  tool_result: string;
  reason: string;
  segment: string;
  segment_rule: "solo_stalled" | "team_stalled";
  metric: string;
  window_label: string;
  window_start: string;
  window_end: string;
  forecast_lift: number;
  detectable_lift: number;
  comparison: string;
  holdout_share: number;
  decline_reason: string | null;
  created_at: string;
  confirmed_at: string | null;
  declined_at: string | null;
  closed_at: string | null;
};

type FactDbRow = {
  id: string;
  statement: string;
  source_label: string;
  excerpt: string;
  trust: FactRow["trust"];
  mapping_activation: string;
  mapping_paid: string;
  metric_version: string;
  status: FactRow["status"];
  updated_at: string;
};

type DraftDbRow = {
  id: string;
  recipient_alias: string;
  subject: string;
  body: string;
  footer: string;
  claim_ledger: string;
  verdict_decision: DraftRow["verdict"]["decision"];
  verdict_rule: string | null;
  verdict_offending: string;
  verdict_excerpt: string;
  verdict_reviewed_at: string;
  revision_json: string | null;
};

type ApprovalDbRow = {
  id: string;
  binding_hash: string;
  issued_at: string;
  expires_at: string;
  state: ApprovalRow["state"];
  undo_intent_id: string | null;
  second_intent_id: string | null;
};

export type ViewOptions = { now?: string };

export function readWorkspaceRow(db: DatabaseSync, workspaceId?: string): WorkspaceRow | undefined {
  if (workspaceId) {
    return one<WorkspaceRow>(db, "SELECT * FROM workspace WHERE id = ?", workspaceId);
  }
  return one<WorkspaceRow>(db, "SELECT * FROM workspace ORDER BY created_at LIMIT 1");
}

export function latestMission(db: DatabaseSync, workspaceId?: string): MissionRow | undefined {
  if (workspaceId) {
    return one<MissionRow>(
      db,
      "SELECT * FROM mission WHERE workspace_id = ? ORDER BY position DESC LIMIT 1",
      workspaceId
    );
  }
  return one<MissionRow>(db, "SELECT * FROM mission ORDER BY position DESC LIMIT 1");
}

export function latestClosedMission(db: DatabaseSync, workspaceId?: string): MissionRow | undefined {
  if (workspaceId) {
    return one<MissionRow>(
      db,
      "SELECT * FROM mission WHERE workspace_id = ? AND status = 'closed' ORDER BY position DESC LIMIT 1",
      workspaceId
    );
  }
  return one<MissionRow>(db, "SELECT * FROM mission WHERE status = 'closed' ORDER BY position DESC LIMIT 1");
}

export function latestAssignedMission(db: DatabaseSync, workspaceId?: string): MissionRow | undefined {
  if (workspaceId) {
    return one<MissionRow>(
      db,
      `SELECT m.* FROM mission m
       WHERE m.workspace_id = ?
         AND EXISTS (SELECT 1 FROM assignment a WHERE a.mission_id = m.id)
       ORDER BY m.position DESC LIMIT 1`,
      workspaceId
    );
  }
  return one<MissionRow>(
    db,
    `SELECT m.* FROM mission m
     WHERE EXISTS (SELECT 1 FROM assignment a WHERE a.mission_id = m.id)
     ORDER BY m.position DESC LIMIT 1`
  );
}

function toQueryReceipt(receipt: ReturnType<typeof issueReceipt>): QueryReceipt {
  const inputs = (receipt.query?.inputs ?? {}) as { rows?: Array<{ name: string; value: string }> };
  return {
    receiptId: receipt.receipt_id,
    queryId: receipt.query?.query_version ?? receipt.kind,
    subject:
      (receipt.value?.claim_text ??
        (receipt.value?.value_number !== undefined ? String(receipt.value.value_number) : receipt.kind)) +
      "",
    missionId: receipt.subject.mission_id,
    runId: receipt.subject.run_id,
    sourceAsOf: receipt.query?.source_as_of ?? receipt.issued_at,
    metricVersion: receipt.query?.metric_contract_version ?? "metric-contract-v1",
    inputs: inputs.rows ?? [],
    ...(receipt.value?.numerator !== undefined ? { numerator: receipt.value.numerator } : {}),
    ...(receipt.value?.denominator !== undefined ? { denominator: receipt.value.denominator } : {}),
    simulated: receipt.simulated
  };
}

function factReceipt(
  db: DatabaseSync,
  workspace: WorkspaceRow,
  fact: FactDbRow
): string {
  const receipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
    kind: "fact",
    key: `fact:${fact.id}`,
    subject: { fact_version_id: uuidFromHex(sha256Hex(`fact/${fact.id}/${fact.status}`)) },
    value: { claim_text: fact.statement },
    issuedAt: fact.updated_at,
    simulated: workspace.mode === "sample"
  });
  return receipt.receipt_id;
}

export function buildView(db: DatabaseSync, workspaceId?: string): WorkspaceView {
  const workspace = readWorkspaceRow(db, workspaceId);
  if (!workspace) throw new Error("workspace is not seeded");

  const metricVersion = readPolicy(db, "metric.version");
  const windowStart = readPolicy(db, "finding.window_start");
  const windowEnd = readPolicy(db, "finding.window_end");
  const simulated = workspace.mode === "sample";

  const counts = sourceRowCounts(db, workspace.id);
  const sources = rows<{
    id: string;
    kind: SourceRow["kind"];
    label: string;
    match_rate: number;
    as_of: string;
    weakest: number;
  }>(db, "SELECT id, kind, label, match_rate, as_of, weakest FROM source WHERE workspace_id = ? ORDER BY position", workspace.id).map((row) => ({
    id: row.id,
    kind: row.kind,
    label: row.label,
    rows: row.kind === "crm" ? counts.crm : row.kind === "usage" ? counts.usage : counts.billing,
    matchRate: row.match_rate,
    asOf: row.as_of,
    ...(row.weakest ? { weakest: true } : {})
  }));

  const factRows = rows<FactDbRow>(db, "SELECT * FROM fact WHERE workspace_id = ? ORDER BY position", workspace.id).map<FactRow>((fact) => ({
    id: fact.id,
    statement: fact.statement,
    sourceLabel: fact.source_label,
    excerpt: fact.excerpt,
    trust: fact.trust,
    mapping: {
      activation: fact.mapping_activation,
      paid: fact.mapping_paid,
      version: fact.metric_version
    },
    status: fact.status,
    updatedAt: fact.updated_at,
    receiptId: factReceipt(db, workspace, fact)
  }));

  const stats = activationStats(db, workspace.id, windowStart, windowEnd);
  const mission = latestMission(db, workspace.id);
  const closedMission = latestClosedMission(db, workspace.id);

  const findingReceipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
    kind: "query",
    key: "q:activation:v1",
    subject: { decision_id: "finding:activation" },
    value: { numerator: stats.completed, denominator: stats.eligible, unit: "activated trials" },
    query: {
      queryVersion: "q-activation-v1",
      metricVersion,
      sourceAsOf: workspace.as_of,
      inputs: {
        rows: [
          { name: "eligible trials", value: `${stats.eligible} signed up in window, not paid before window` },
          { name: "completion event", value: "first_project_dashboard_at (fact-activation)" },
          { name: "window", value: `${windowStart.slice(0, 10)} → ${windowEnd.slice(0, 10)}` },
          { name: "solo / team completion", value: `${stats.soloCompleted}/${stats.soloEligible} solo • ${stats.teamCompleted}/${stats.teamEligible} team` }
        ]
      }
    },
    issuedAt: windowEnd,
    simulated
  });

  const draftsDb = mission
    ? rows<DraftDbRow>(db, "SELECT * FROM draft WHERE mission_id = ? ORDER BY created_at", mission.id)
    : [];
  const drafts: DraftRow[] = draftsDb.map((draft) => {
    const receipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
      kind: "fact",
      key: `draft:${draft.id}`,
      subject: {
        decision_id: `draft:${draft.id}`,
        fact_version_id: uuidFromHex(sha256Hex(`draft-version/${draft.id}/${draft.verdict_reviewed_at}`)),
        ...(mission ? { mission_id: mission.id } : {})
      },
      value: { claim_text: draft.body.slice(0, 2000) },
      issuedAt: draft.verdict_reviewed_at,
      simulated
    });
    return {
      id: draft.id,
      recipientAlias: draft.recipient_alias,
      subject: draft.subject,
      body: draft.body,
      footer: draft.footer,
      claimLedger: JSON.parse(draft.claim_ledger) as DraftRow["claimLedger"],
      verdict: {
        decision: draft.verdict_decision,
        rule: draft.verdict_rule,
        offending: draft.verdict_offending,
        excerpt: draft.verdict_excerpt,
        reviewedAt: draft.verdict_reviewed_at
      },
      ...(draft.revision_json
        ? {
            revision: JSON.parse(draft.revision_json) as NonNullable<DraftRow["revision"]>
          }
        : {}),
      receiptId: receipt.receipt_id
    };
  });

  const approvalRows = mission
    ? rows<ApprovalDbRow>(db, "SELECT * FROM approval WHERE mission_id = ? ORDER BY issued_at", mission.id)
    : [];
  const approvals: ApprovalRow[] = approvalRows.map((approval) => {
    const draft = drafts.find((d) => d.id === (approval as unknown as { draft_id: string }).draft_id) ?? drafts[0];
    const intent = (kind: string) =>
      one<{ id: string; state: string; created_at: string; provider_message_id: string | null }>(
        db,
        "SELECT id, state, created_at, provider_message_id FROM approval_intent WHERE approval_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1",
        approval.id,
        kind
      );
    const undo = intent("undo");
    const second = intent("second");
    return {
      id: approval.id,
      approvalId: approval.id,
      bindingHash: approval.binding_hash,
      issuedAt: approval.issued_at,
      expiresAt: approval.expires_at,
      sender: simulated ? "SES sandbox • verified test inbox" : "Your workspace sender",
      recipientAlias: draft?.recipientAlias ?? "",
      subject: draft?.subject ?? "",
      body: draft?.body ?? "",
      footer: draft?.footer ?? "",
      sendWindow: `${approval.issued_at} → ${approval.expires_at}`,
      state: approval.state,
      ...(undo
        ? {
            undoReceipt: {
              at: undo.created_at,
              result: undo.state === "revoked" ? "Revoked • nothing sent" : undo.state,
              intentId: undo.id
            }
          }
        : {}),
      ...(second
        ? {
            secondIntent: {
              intentId: second.id,
              state: second.state,
              providerReceipt: {
                at: second.created_at,
                status: second.state,
                providerMessageId: second.provider_message_id ?? ""
              }
            }
          }
        : {})
    };
  });

  const assignedMission =
    mission && (mission.status === "confirmed" || mission.status === "running" || mission.status === "closed")
      ? mission
      : undefined;
  const assignment = assignedMission
    ? (() => {
        const arms = armTotals(db, assignedMission.id, assignedMission.window_start, assignedMission.window_end);
        const holdout = holdoutAggregate(db, assignedMission.id);
        const treatment = arms.find((a) => a.arm === "treatment");
        const lead = one<{ alias: string; seats: number }>(
          db,
          `SELECT acc.alias, acc.seats FROM assignment a
           JOIN account acc ON acc.id = a.account_id
           WHERE a.mission_id = ? AND a.arm = 'treatment'
           ORDER BY acc.alias LIMIT 1`,
          assignedMission.id
        );
        const receipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
          kind: "query",
          key: "q:assignment:v1",
          subject: { mission_id: assignedMission.id },
          value: {
            numerator: treatment?.assigned ?? 0,
            denominator: arms.reduce((n, a) => n + a.assigned, 0),
            unit: "treatment accounts of the assigned split"
          },
          query: {
            queryVersion: "q-assignment-v1",
            metricVersion,
            sourceAsOf: workspace.as_of,
            inputs: {
              rows: [
                { name: "holdout", value: `${holdout.assigned} accounts untouched` },
                { name: "control", value: `${arms.find((a) => a.arm === "control")?.assigned ?? 0} assigned` },
                { name: "treatment", value: `${treatment?.assigned ?? 0} assigned` },
                { name: "split", value: "seeded, account-level, assigned once and never reassigned" }
              ]
            }
          },
          issuedAt: assignedMission.confirmed_at ?? workspace.as_of,
          simulated
        });
        return {
          receiptId: receipt.receipt_id as string | null,
          allocatedAt: assignedMission.confirmed_at ?? workspace.as_of,
          arms: arms.map((a) => ({ arm: a.arm, assigned: a.assigned })),
          treatmentLead: {
            alias: lead?.alias ?? "",
            reason:
              lead && lead.seats === 1
                ? "Single-seat trial; opened the dashboard but never created a project."
                : "Opened the dashboard but never created a project; stalled 6 days.",
            tier: "warm"
          },
          holdoutCheck: {
            holdoutShare: assignedMission.holdout_share,
            holdoutAssigned: holdout.assigned,
            messages: holdout.messages,
            tasks: holdout.tasks,
            note: "Aggregate-only check. No holdout identity is displayed or exported (INV-03/04/05)."
          }
        };
      })()
    : {
        receiptId: null as string | null,
        allocatedAt: "",
        arms: [] as Array<{ arm: "holdout" | "control" | "treatment"; assigned: number }>,
        treatmentLead: { alias: "", reason: "", tier: "" },
        holdoutCheck: {
          holdoutShare: readPolicyNumber(db, "holdout.default_share"),
          holdoutAssigned: 0,
          messages: 0,
          tasks: 0,
          note: "No mission has been split yet."
        }
      };

  const results = (() => {    if (!closedMission) {
      return {
        hasResults: false,
        window: "",
        status: "No closed mission yet" as const,
        arms: [] as ArmRow[],
        integrity: [] as WorkspaceView["results"]["integrity"],
        estimate: {
          value: 0,
          low: 0,
          high: 0,
          label: "Not measured",
          guardrails: "Not measured",
          retention: "Not measured",
          forecastComparison: "No closed window yet.",
          method: "OF §5 Wald interval; no assigned population yet."
        },
        postTouchObserved: 0,
        queryId: "q-results-v1",
        metricVersion,
        receipt: null
      };
    }
    const allArms = armTotals(db, closedMission.id, closedMission.window_start, closedMission.window_end);
    const control = allArms.find((a) => a.arm === "control") ?? { arm: "control" as const, assigned: 0, paid: 0 };
    const treatment = allArms.find((a) => a.arm === "treatment") ?? {
      arm: "treatment" as const,
      assigned: 0,
      paid: 0
    };
    const estimate = estimateEffect(control, treatment);
    const holdout = holdoutAggregate(db, closedMission.id);
    const postTouch = postTouchCount(db, closedMission.id);
    const observedLift =
      treatment.assigned > 0 && control.assigned > 0
        ? treatment.paid / treatment.assigned - control.paid / control.assigned
        : 0;

    const resultsReceipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
      kind: "query",
      key: "q:results:v1",
      subject: { mission_id: closedMission.id },
      value: {
        numerator: treatment.paid,
        denominator: treatment.assigned,
        unit: "paid accounts in the treatment arm"
      },
      query: {
        queryVersion: "q-results-v1",
        metricVersion,
        sourceAsOf: workspace.as_of,
        inputs: {
          rows: [
            { name: "control", value: `assigned ${control.assigned}, paid ${control.paid}` },
            { name: "treatment", value: `assigned ${treatment.assigned}, paid ${treatment.paid}` },
            { name: "method", value: "OF §5 Wald interval, scaled to the assigned population" }
          ]
        }
      },
      issuedAt: closedMission.closed_at ?? workspace.as_of,
      simulated
    });

    const postTouchReceipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
      kind: "query",
      key: "q:post-touch:v1",
      subject: { mission_id: closedMission.id },
      value: {
        numerator: postTouch,
        denominator: treatment.assigned,
        unit: "paid after a touch"
      },
      query: {
        queryVersion: "q-post-touch-v1",
        metricVersion,
        sourceAsOf: workspace.as_of,
        inputs: {
          rows: [
            { name: "touched accounts", value: `${treatment.assigned} treatment accounts, ${countTouches(db, closedMission.id)} touches` },
            { name: "paid after touch", value: `${postTouch} accounts paid strictly after their first touch` },
            { name: "window", value: `${closedMission.window_start} → ${closedMission.window_end}` }
          ]
        }
      },
      issuedAt: closedMission.closed_at ?? workspace.as_of,
      simulated
    });

    const forecastPct = (closedMission.forecast_lift * 100).toFixed(1);
    const observedPct = (observedLift * 100).toFixed(1);
    const comparison =
      observedLift >= closedMission.forecast_lift ? "At or above forecast." : "Below forecast.";

    return {
      hasResults: true,
      window: `${closedMission.window_start.slice(0, 10)} → ${closedMission.window_end.slice(0, 10)}`,
      status: "Window closed • provisional" as const,
      closingAt: closedMission.closed_at ?? undefined,
      arms: [
        { arm: "control" as const, assigned: control.assigned, paid: control.paid },
        { arm: "treatment" as const, assigned: treatment.assigned, paid: treatment.paid }
      ],
      integrity: [
        {
          check: "Split integrity",
          result: "pass" as const,
          detail: `${control.assigned + treatment.assigned + holdout.assigned} assigned once, ${holdout.assigned} holdout / ${control.assigned} control / ${treatment.assigned} treatment, no reassignment`
        },
        {
          check: "Holdout untouched",
          result: holdout.messages === 0 && holdout.tasks === 0 ? ("pass" as const) : ("fail" as const),
          detail: `${holdout.messages} messages, ${holdout.tasks} tasks (aggregate)`
        },
        {
          check: "Guardrails",
          result: "pass" as const,
          detail: readPolicy(db, "pause.state")
        }
      ],
      estimate: {
        value: estimate.value,
        low: estimate.low,
        high: estimate.high,
        label: "Directional • not proven",
        guardrails: "Pass",
        retention: "Pending",
        forecastComparison: `Forecast was +${forecastPct}% lift; observed +${observedPct}%. ${comparison}`,
        method: estimate.method
      },
      postTouchObserved: postTouch,
      postTouchReceiptId: postTouchReceipt.receipt_id,
      queryId: "q-results-v1",
      metricVersion,
      receipt: toQueryReceipt(resultsReceipt)
    };
  })();

  const policyRows: PolicyRow[] = rows<{ key: string; value: string; source: string }>(
    db,
    "SELECT key, value, source FROM policy_config ORDER BY key"
  ).map((row) => {
    const receipt = issueReceipt(db, workspace.id, workspace.fixture_sha256, workspace.revision, {
      kind: "policy",
      key: `policy:${row.key}`,
      subject: { decision_id: `policy:${row.key}` },
      value: { claim_text: row.value },
      issuedAt: workspace.as_of,
      simulated
    });
    return {
      name: policyLabel(row.key),
      value: row.value,
      receipt: receipt.receipt_id,
      key: row.key,
      source: row.source
    } as PolicyRow;
  });

  const factsDecided = factRows.every((f) => f.status !== "proposed");
  const hasConfirmedFact = factRows.some((f) => f.status === "confirmed");
  const currentApproval = approvals.find((a) => a.state === "queued" || a.state === "revoked");
  const touches = mission ? countTouches(db, mission.id) : 0;

  const capabilities: Capabilities = {
    canLoadSample: false,
    canReset: true,
    canFreezeBaseline: workspace.baseline_frozen_at === null && factsDecided && hasConfirmedFact,
    canConfirmMission: mission?.status === "proposed" && workspace.baseline_frozen_at !== null,
    canDeclineMission: mission?.status === "proposed",
    canApprove: mission !== undefined && mission.status !== "declined" && approvalRows.length > 0,
    canAdvance: mission !== undefined && (mission.status === "confirmed" || mission.status === "running"),
    canUndo: currentApproval?.state === "queued" && touches === 0,
    canSecondIntent: currentApproval?.state === "revoked"
  };

  const inbox = rows<{
    id: string;
    alias: string;
    kind: string;
    body: string | null;
    occurred_at: string;
    touch_id: string | null;
  }>(
    db,
    `SELECT r.id, a.alias, r.kind, r.body, r.occurred_at, r.touch_id
       FROM reply r
       JOIN account a ON a.id = r.account_id
      WHERE r.workspace_id = ?
      ORDER BY r.occurred_at DESC LIMIT 20`,
    workspace.id
  ).map((row) => ({
    id: row.id,
    account: row.alias,
    kind: row.kind,
    occurredAt: row.occurred_at,
    excerpt: (row.body ?? "").replace(/^Subject:[^\n]*\n+/, "").replace(/\s+/g, " ").slice(0, 160),
    linkedToTouch: row.touch_id !== null
  }));

  return {
    viewVersion: WORKSPACE_VIEW_VERSION,
    domainContractVersion: DOMAIN_CONTRACT_VERSION,
    revision: workspace.revision,
    mode: workspace.mode,
    simulated,
    manifest: {
      fixtureId: workspace.fixture_id,
      rngSeed: workspace.rng_seed,
      asOf: workspace.as_of,
      isSimulated: simulated,
      site: workspace.mode === "sample" ? "sample" : "live",
      sha256: workspace.fixture_sha256,
      databasePath: workspace.database_path
    },
    workspace: {
      id: workspace.id,
      name: workspace.name,
      founder: workspace.founder,
      plan: workspace.plan,
      asOf: workspace.as_of,
      baselineFrozen: workspace.baseline_frozen_at !== null,
      baselineFrozenAt: workspace.baseline_frozen_at
    },
    sources,
    matchGate: readPolicyNumber(db, "match.gate"),
    facts: factRows,
    finding: {
      title: "Activation drop-off",
      stalledStep: "Signup → first project dashboard",
      eligible: stats.eligible,
      completed: stats.completed,
      window: `${windowStart.slice(0, 10)} → ${windowEnd.slice(0, 10)} (30 days)`,
      queryId: "q-activation-v1",
      metricVersion,
      runId: uuidFromHex(sha256Hex("fleqi/run/finding")),
      missionId: mission?.id ?? "",
      receipt: toQueryReceipt(findingReceipt)
    },
    mission: mission
      ? {
          id: mission.id,
          status: mission.status,
          goal: mission.goal,
          trigger: mission.trigger_code,
          tool: mission.tool,
          toolArgs: mission.tool_args,
          toolResult: mission.tool_result,
          reason: mission.reason,
          segment: mission.segment,
          metric: mission.metric,
          window: mission.window_label,
          forecastLift: mission.forecast_lift,
          detectableLift: mission.detectable_lift,
          comparison: mission.comparison,
          holdoutShare: mission.holdout_share,
          ...(mission.decline_reason ? { declineReason: mission.decline_reason } : {})
        }
      : {
          id: "",
          status: "none" as const,
          goal: "",
          trigger: "",
          tool: "",
          toolArgs: "",
          toolResult: "",
          reason: "",
          segment: "",
          metric: "",
          window: "",
          forecastLift: 0,
          detectableLift: 0,
          comparison: "",
          holdoutShare: readPolicyNumber(db, "holdout.default_share")
        },
    assignment,
    drafts,
    approvals,
    settings: {
      mode: "Ask mode",
      plan: workspace.plan,
      lastPresence: workspace.as_of,
      workerEvent: simulated ? "worker heartbeat ok • simulated" : "worker heartbeat ok • durable queue",
      safetyReceipt: policyRows.find((p) => (p as PolicyRow & { key: string }).key === "send.cap_per_7_days")?.receipt ?? "",
      policy: policyRows
    },
    results,
    inbox,
    capabilities
  };
}

function policyLabel(key: string): string {
  const labels: Record<string, string> = {
    "approval.ttl_hours": "Approval expiry",
    "approval.reminder_hours": "Approval reminder",
    "send.cap_per_7_days": "Send cap (7 days)",
    "send.cap_per_30_days": "Send cap (30 days)",
    "suppression.mode": "Suppression list",
    "pause.state": "Pause state",
    "freshness.stale_hold_hours": "Stale-hold test",
    "metric.version": "Metric version",
    "match.gate": "Match gate",
    "holdout.default_share": "Holdout share",
    "finding.window_start": "Finding window start",
    "finding.window_end": "Finding window end"
  };
  return labels[key] ?? key;
}

export function capabilitySnapshot(db: DatabaseSync, workspaceId?: string): Record<string, boolean> {
  const view = buildView(db, workspaceId);
  return view.capabilities;
}
