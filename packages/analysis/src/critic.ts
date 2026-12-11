import type { DatabaseSync } from "node:sqlite";
import { RunIdSchema, WorkspaceIdSchema } from "@fleqi/domain";
import type { LLMPort } from "@fleqi/llm";
import { computeBindingHash } from "@fleqi/policy";
import {
  readPolicy,
  sha256Hex,
  uuidFromHex,
  type WorkspaceError,
  type WorkspaceView
} from "@fleqi/workspace";
import { buildView } from "@fleqi/workspace";
import { z } from "zod";

/**
 * Independent Critic review of one draft.
 *
 * The review call receives only the draft, its claim ledger and the stored
 * evidence numbers: never the writer's prompt or reasoning. A draft moves to
 * `pass` only when the model returns that verdict and the required compliance
 * fields are present; only a passing draft gets an approval row. Any failure
 * (model error, invalid verdict) leaves the draft unreviewed and creates no
 * approval.
 */

export const CRITIC_PROMPT_REF = "critic.draft_review@1.0.0";

const VerdictSchema = z
  .object({
    decision: z.enum(["pass", "revise", "block"]),
    rule: z.string().trim().max(80).nullable(),
    offending: z.string().trim().max(500),
    excerpt: z.string().trim().min(10).max(600)
  })
  .strict();

export type CriticVerdict = z.infer<typeof VerdictSchema>;

const VERDICT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["decision", "rule", "offending", "excerpt"],
  properties: {
    decision: { type: "string", enum: ["pass", "revise", "block"] },
    rule: { type: ["string", "null"] },
    offending: { type: "string" },
    excerpt: { type: "string" }
  }
} as const;

const SYSTEM = [
  "You are the Critic and Ethics Gateway for Fleqi. You review one outbound email before a founder may approve it.",
  "Judge only the text you are given plus the evidence numbers in the user message. You do not rewrite the email.",
  "Rules, in order:",
  "1. truth: every factual claim must be supported by the evidence numbers. A statistic that is not in evidence is a block.",
  "2. relevance: the email must concern the stalled trial and the first project step.",
  "3. ethics and compliance: no pressure, no guarantees of results, no invented relationship, and an opt-out line must be present.",
  "4. style: short, plain, no hype.",
  "Return pass only when all rules hold. Otherwise return revise (fixable) or block (unsupported or unethical), name the rule, quote the offending text and give an excerpt of evidence.",
  "Return JSON only."
].join("\n");

export type ReviewOutcome =
  | {
      ok: true;
      verdict: CriticVerdict;
      approvalId: string | null;
      view: WorkspaceView;
      costUsd: number;
      modelId: string;
    }
  | { ok: false; error: WorkspaceError };

function fail(code: WorkspaceError["code"], message: string, detail?: WorkspaceError["detail"]): ReviewOutcome {
  return { ok: false, error: { code, message, ...(detail ? { detail } : {}) } };
}

export async function reviewDraft(
  db: DatabaseSync,
  input: { workspaceId: string; draftId: string; now: string; llm: LLMPort }
): Promise<ReviewOutcome> {
  const { workspaceId, draftId, now, llm } = input;
  const draft = db
    .prepare(
      `SELECT id, mission_id, recipient_alias, subject, body, footer, claim_ledger, verdict_decision
         FROM draft WHERE id = ? AND workspace_id = ?`
    )
    .get(draftId, workspaceId) as
    | {
        id: string;
        mission_id: string;
        recipient_alias: string;
        subject: string;
        body: string;
        footer: string;
        claim_ledger: string;
        verdict_decision: string;
      }
    | undefined;
  if (!draft) return fail("E_NOT_FOUND", `Unknown draft: ${draftId}`);
  const existing = db
    .prepare("SELECT id, state FROM approval WHERE draft_id = ? AND workspace_id = ? ORDER BY issued_at DESC LIMIT 1")
    .get(draftId, workspaceId) as { id: string; state: string } | undefined;
  if (existing) {
    return fail("E_STATE", `This draft already has an approval (${existing.state}).`);
  }

  const context = buildView(db, workspaceId);
  const evidence = {
    activation: {
      eligible: context.finding.eligible,
      activated: context.finding.completed,
      rate:
        context.finding.eligible === 0
          ? 0
          : Math.round((context.finding.completed / context.finding.eligible) * 10_000) / 10_000,
      stalledStep: context.finding.stalledStep,
      window: context.finding.window
    },
    mission: { goal: context.mission.goal, segment: context.mission.segment },
    sources: context.sources.map((source) => ({ label: source.label, rows: source.rows, matchRate: source.matchRate })),
    policy: context.settings.policy.map((row) => ({ name: row.name, value: row.value }))
  };

  const runId = uuidFromHex(sha256Hex(`critic/${workspaceId}/${draftId}/${now}`));
  const result = await llm.complete({
    alias: "critic",
    promptRef: CRITIC_PROMPT_REF,
    effort: "medium",
    system: [{ text: SYSTEM, cache: false }],
    messages: [
      {
        role: "user",
        content: [
          "Exact draft under review:",
          JSON.stringify(
            {
              subject: draft.subject,
              body: draft.body,
              footer: draft.footer,
              recipient: draft.recipient_alias,
              claims: JSON.parse(draft.claim_ledger)
            },
            null,
            2
          ),
          "",
          "Evidence numbers available to the writer:",
          JSON.stringify(evidence, null, 2),
          "",
          "Return the verdict JSON now."
        ].join("\n")
      }
    ],
    outputJsonSchema: VERDICT_JSON_SCHEMA as unknown as Record<string, unknown>,
    maxTokens: 1024,
    mode: "realtime",
    runId: RunIdSchema.parse(runId),
    workspaceId: WorkspaceIdSchema.parse(workspaceId),
    agent: "critic",
    simulated: false
  });

  if (!result.ok) {
    const code = result.error.code === "E_BUDGET_EXCEEDED" ? "E_CAPPED" : "E_STATE";
    return fail(code, result.error.what_failed, { reason: result.error.code });
  }
  const response = result.value;
  if (response.kind !== "complete" || response.parsedJson === undefined) {
    return fail("E_CONFLICT", "The Critic did not return a complete JSON verdict; the draft stays unreviewed.");
  }
  const parsed = VerdictSchema.safeParse(response.parsedJson);
  if (!parsed.success) {
    return fail("E_VALIDATION", "The Critic verdict failed validation; the draft stays unreviewed.", {
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")
    });
  }
  const verdict = parsed.data;
  if (verdict.decision !== "pass" && (verdict.rule === null || verdict.offending.length === 0)) {
    return fail("E_VALIDATION", "A non-pass verdict must name a rule and the offending text.");
  }
  // The opt-out line is a hard compliance rule, not a matter of taste: a
  // missing one is always a block, whatever the model called it.
  const hasOptOut = /unsubscribe|opt out|opt-out|stop/i.test(`${draft.body}\n${draft.footer}`);
  const forcedBlock = !hasOptOut && verdict.decision !== "block";
  const decision = forcedBlock ? "block" : verdict.decision;

  db.exec("BEGIN");
  let approvalId: string | null = null;
  try {
    db.prepare(
      `UPDATE draft SET verdict_decision = ?, verdict_rule = ?, verdict_offending = ?, verdict_excerpt = ?,
         verdict_reviewed_at = ? WHERE id = ? AND workspace_id = ?`
    ).run(
      decision,
      decision === "pass" ? null : forcedBlock ? "compliance.missing_opt_out" : (verdict.rule ?? "compliance.missing_opt_out"),
      decision === "pass" ? "" : forcedBlock ? "No opt-out line in the email." : verdict.offending || "No opt-out line in the email.",
      verdict.excerpt,
      now,
      draftId,
      workspaceId
    );

    if (decision === "pass") {
      const ttlHours = Number(readPolicy(db, "approval.ttl_hours"));
      const reminderHours = Number(readPolicy(db, "approval.reminder_hours"));
      approvalId = uuidFromHex(sha256Hex(`fleqi/approval/${draftId}/${now}`));
      const bindingHash = computeBindingHash({
        draft_id: draft.id,
        mission_id: draft.mission_id,
        recipient_alias: draft.recipient_alias,
        subject: draft.subject,
        body: draft.body,
        footer: draft.footer,
        claim_refs: (JSON.parse(draft.claim_ledger) as Array<{ queryId: string }>).map((claim) => claim.queryId),
        evidence_refs: [],
        policy_ref: `policy/approval@${ttlHours}h`
      });
      const issuedAt = now;
      const expiresAt = new Date(Date.parse(now) + ttlHours * 60 * 60 * 1000).toISOString();
      const reminderAt = new Date(Date.parse(now) + reminderHours * 60 * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO approval (id, workspace_id, mission_id, draft_id, binding_hash, issued_at, expires_at,
           reminder_at, state, approved_at, revoked_at, sent_at, undo_intent_id, second_intent_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', NULL, NULL, NULL, NULL, NULL)`
      ).run(approvalId, workspaceId, draft.mission_id, draft.id, bindingHash, issuedAt, expiresAt, reminderAt);
    }

    db.prepare("UPDATE workspace SET revision = revision + 1 WHERE id = ?").run(workspaceId);
    db.prepare("INSERT INTO decision_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
      now,
      "critic:llm",
      "draft.reviewed",
      `${draftId}: ${decision}${verdict.rule ? ` (${verdict.rule})` : ""} via ${response.modelId}; ${approvalId ? `approval ${approvalId} queued` : "no approval"}. Cost $${response.costUsdEstimate.toFixed(4)}.`
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return {
    ok: true,
    verdict: {
      ...verdict,
      decision,
      ...(forcedBlock
        ? { rule: "compliance.missing_opt_out", offending: "No opt-out line in the email." }
        : {})
    },
    approvalId,
    view: buildView(db, workspaceId),
    costUsd: response.costUsdEstimate,
    modelId: response.modelId
  };
}
