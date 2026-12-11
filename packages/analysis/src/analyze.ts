import type { DatabaseSync } from "node:sqlite";
import { RunIdSchema, WorkspaceIdSchema } from "@fleqi/domain";
import type { LLMPort } from "@fleqi/llm";
import {
  latestMission,
  readPolicy,
  readWorkspaceRow,
  sha256Hex,
  uuidFromHex,
  type WorkspaceError,
  type WorkspaceView
} from "@fleqi/workspace";
import { buildView } from "@fleqi/workspace";
import { buildAnalysisContext, contextText } from "./context.js";
import {
  ANALYSIS_SYSTEM_PROMPT,
  PROPOSAL_JSON_SCHEMA,
  ProposalSchema,
  analysisTaskPrompt,
  type Proposal
} from "./proposal.js";

/**
 * One grounded analysis run.
 *
 * Guard → compute context from rows → one model call → validate → write facts,
 * a mission and an unreviewed draft in one transaction. Numeric mission fields
 * (segment size, detectable effect, holdout) are computed here, never taken
 * from the model. The draft gets no approval: the Critic has not reviewed it.
 */

export const ANALYSIS_PROMPT_REF = "conversion_analyst.workspace_analysis@1.0.0";
export const ANALYSIS_ALIAS = "mid";
const MISSION_WINDOW_DAYS = 14;

export type AnalysisMeta = {
  runId: string;
  promptRef: string;
  modelId: string;
  requestId: string;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
};

export type AnalysisOutcome =
  | { ok: true; view: WorkspaceView; proposal: Proposal; meta: AnalysisMeta }
  | { ok: false; error: WorkspaceError };

function fail(code: WorkspaceError["code"], message: string, detail?: WorkspaceError["detail"]): AnalysisOutcome {
  return { ok: false, error: { code, message, ...(detail ? { detail } : {}) } };
}

export async function analyzeWorkspace(
  db: DatabaseSync,
  input: { workspaceId: string; now: string; llm: LLMPort }
): Promise<AnalysisOutcome> {
  const { workspaceId, now, llm } = input;
  const workspace = readWorkspaceRow(db, workspaceId);
  if (!workspace) return fail("E_NOT_FOUND", "Workspace not found.");
  if (workspace.mode !== "live") {
    return fail("E_STATE", "The labelled sample is not analyzed; this runs on a live workspace with imported rows.");
  }
  const accounts = db.prepare("SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?").get(workspaceId) as {
    n: number;
  };
  if (Number(accounts.n) === 0) {
    return fail("E_STATE", "Import source rows before running the analysis.");
  }
  if (latestMission(db, workspaceId)) {
    return fail("E_STATE", "This workspace already has a mission; the analysis is not re-run.");
  }
  const facts = db.prepare("SELECT COUNT(*) AS n FROM fact WHERE workspace_id = ?").get(workspaceId) as {
    n: number;
  };
  if (Number(facts.n) > 0) {
    return fail("E_STATE", "This workspace already has facts from an earlier analysis.");
  }

  const context = buildAnalysisContext(db, workspaceId);
  const runId = uuidFromHex(sha256Hex(`analysis/${workspaceId}/${now}`));

  const result = await llm.complete({
    alias: ANALYSIS_ALIAS,
    promptRef: ANALYSIS_PROMPT_REF,
    effort: "medium",
    system: [{ text: ANALYSIS_SYSTEM_PROMPT, cache: false }],
    messages: [{ role: "user", content: analysisTaskPrompt(contextText(context)) }],
    outputJsonSchema: PROPOSAL_JSON_SCHEMA as unknown as Record<string, unknown>,
    maxTokens: 2048,
    mode: "realtime",
    runId: RunIdSchema.parse(runId),
    workspaceId: WorkspaceIdSchema.parse(workspaceId),
    agent: "conversion_analyst",
    simulated: false
  });

  if (!result.ok) {
    const code = result.error.code === "E_BUDGET_EXCEEDED" ? "E_CAPPED" : "E_STATE";
    return fail(code, result.error.what_failed, { reason: result.error.code });
  }
  const response = result.value;
  if (response.kind !== "complete" || response.parsedJson === undefined) {
    return fail("E_CONFLICT", "The model did not return a complete JSON proposal; nothing was written.", {
      stopReason: response.stopReason,
      ...(response.jsonParseError ? { parseError: response.jsonParseError } : {})
    });
  }
  const parsed = ProposalSchema.safeParse(response.parsedJson);
  if (!parsed.success) {
    return fail("E_VALIDATION", "The model proposal failed validation; nothing was written.", {
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`).join("; ")
    });
  }
  const proposal = parsed.data;

  const segmentSize =
    proposal.mission.segmentRule === "solo_stalled" ? context.stalled.solo : context.stalled.team;
  if (segmentSize < 4) {
    return fail(
      "E_CONFLICT",
      `The proposed segment has ${segmentSize} stalled accounts; a split needs at least 4.`,
      { segmentRule: proposal.mission.segmentRule, segmentSize }
    );
  }
  const recipient =
    proposal.mission.segmentRule === "solo_stalled"
      ? context.nextRecipient.solo
      : context.nextRecipient.team;
  if (!recipient) {
    return fail("E_CONFLICT", "The proposed segment has no recipient with an address.");
  }

  // Planning numbers are code, not model output: a two-arm split at the
  // policy's holdout share, 80 % power, two-sided 5 %. A rate difference cannot
  // exceed 1, so a small segment caps out at 100 % (a signal that it is small).
  const holdoutShare = Number(readPolicy(db, "holdout.default_share"));
  const perArm = Math.max(1, Math.floor((segmentSize * (1 - holdoutShare)) / 2));
  const p = context.activation.rate > 0 && context.activation.rate < 1 ? context.activation.rate : 0.5;
  const rawDetectable = 2.8 * Math.sqrt((2 * p * (1 - p)) / perArm);
  const detectable = Math.round(Math.min(rawDetectable, 1) * 10_000) / 10_000;
  const forecast = detectable;
  const windowEnd = new Date(Date.parse(now) + MISSION_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const metricVersion = readPolicy(db, "metric.version");

  const missionId = uuidFromHex(sha256Hex(`fleqi/mission/${workspaceId}/${now}`));
  const draftId = uuidFromHex(sha256Hex(`fleqi/draft/${workspaceId}/${now}`));
  const segmentLabel =
    proposal.mission.segmentRule === "solo_stalled"
      ? "Solo-seat trial accounts stalled at the first project step"
      : "Team trial accounts stalled at the first project step";

  db.exec("BEGIN");
  try {
    const position = (
      db.prepare("SELECT COALESCE(MAX(position) + 1, 0) AS n FROM fact WHERE workspace_id = ?").get(workspaceId) as {
        n: number;
      }
    ).n;
    const insertFact = db.prepare(
      `INSERT INTO fact (id, workspace_id, position, statement, source_label, excerpt, trust,
         mapping_activation, mapping_paid, metric_version, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'inferred', ?, ?, ?, 'proposed', ?)`
    );
    proposal.facts.forEach((fact, index) => {
      const sourceLabel =
        context.sources.find((source) => source.kind === fact.sourceKind)?.label ??
        `${fact.sourceKind} import`;
      insertFact.run(
        `fact-${sha256Hex(`analysis/${workspaceId}/${index}`).slice(0, 16)}`,
        workspaceId,
        Number(position) + index,
        fact.statement,
        sourceLabel,
        fact.excerpt,
        "first_project_dashboard_at",
        "invoice exists",
        metricVersion,
        now
      );
    });

    db.prepare(
      `INSERT INTO mission (id, workspace_id, position, status, goal, trigger_code, tool, tool_args,
         tool_result, reason, segment, segment_rule, metric, window_label, window_start, window_end,
         forecast_lift, detectable_lift, comparison, holdout_share, decline_reason, created_at,
         confirmed_at, declined_at, closed_at)
       VALUES (?, ?, ?, 'proposed', ?, ?, 'read_usage_summary', ?, ?, ?, ?, ?, 'activation_rate',
         ?, ?, ?, ?, ?, 'assigned control vs assigned treatment', ?, NULL, ?, NULL, NULL, NULL)`
    ).run(
      missionId,
      workspaceId,
      (
        db.prepare("SELECT COALESCE(MAX(position) + 1, 0) AS n FROM mission WHERE workspace_id = ?").get(
          workspaceId
        ) as { n: number }
      ).n,
      proposal.mission.goal,
      `code: ${segmentSize} ${proposal.mission.segmentRule} accounts stalled at first_project`,
      JSON.stringify({
        step: "first_project",
        range: "30d",
        seats: proposal.mission.segmentRule === "solo_stalled" ? "=1" : ">1"
      }),
      `ok • ${segmentSize} rows • live`,
      `${proposal.mission.reason} Forecast equals the minimum detectable effect until outcomes exist.`,
      segmentLabel,
      proposal.mission.segmentRule,
      `next ${MISSION_WINDOW_DAYS} days`,
      now,
      windowEnd,
      forecast,
      detectable,
      holdoutShare,
      now
    );

    db.prepare(
      `INSERT INTO draft (id, workspace_id, mission_id, recipient_alias, subject, body, footer,
         claim_ledger, verdict_decision, verdict_rule, verdict_offending, verdict_excerpt,
         verdict_reviewed_at, revision_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'revise', NULL, '', ?, ?, NULL, ?)`
    ).run(
      draftId,
      workspaceId,
      missionId,
      recipient,
      proposal.draft.subject,
      proposal.draft.body,
      "Fleqi • reply STOP to opt out",
      JSON.stringify([
        {
          claim: proposal.draft.claim,
          evidence: `Activation analysis over ${context.activation.eligible} eligible trials in the stored rows; query q-activation-v1`,
          queryId: "q-activation-v1"
        }
      ]),
      "Not reviewed: the Critic has not run on this draft.",
      now,
      now
    );

    db.prepare("UPDATE workspace SET revision = revision + 1, as_of = ? WHERE id = ?").run(now, workspaceId);
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      now,
      "analyst:llm",
      "analysis.run",
      `${ANALYSIS_PROMPT_REF} via ${response.modelId}: finding "${proposal.finding.headline}", ${proposal.facts.length} facts, mission ${missionId} on ${segmentSize} accounts, draft ${draftId} unreviewed. Cost $${response.costUsdEstimate.toFixed(4)}.`
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return {
    ok: true,
    view: buildView(db, workspaceId),
    proposal,
    meta: {
      runId,
      promptRef: ANALYSIS_PROMPT_REF,
      modelId: response.modelId,
      requestId: response.requestId,
      costUsd: response.costUsdEstimate,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens
    }
  };
}
