import { z } from "zod";

/**
 * The model's proposal contract.
 *
 * The JSON schema sent to the model is deliberately small (objects, enums,
 * arrays); the zod schema below is the authoritative validation, including
 * length bounds. Nothing the model returns is written before it passes.
 */

export const ProposalSchema = z
  .object({
    finding: z
      .object({
        headline: z.string().trim().min(10).max(140),
        detail: z.string().trim().min(20).max(600)
      })
      .strict(),
    facts: z
      .array(
        z
          .object({
            statement: z.string().trim().min(10).max(300),
            sourceKind: z.enum(["crm", "usage", "billing"]),
            excerpt: z.string().trim().min(10).max(400)
          })
          .strict()
      )
      .min(1)
      .max(3),
    mission: z
      .object({
        goal: z.string().trim().min(10).max(200),
        segmentRule: z.enum(["solo_stalled", "team_stalled"]),
        reason: z.string().trim().min(20).max(600)
      })
      .strict(),
    draft: z
      .object({
        subject: z.string().trim().min(3).max(120),
        body: z.string().trim().min(40).max(1500),
        claim: z.string().trim().min(10).max(300)
      })
      .strict()
  })
  .strict();

export type Proposal = z.infer<typeof ProposalSchema>;

export const PROPOSAL_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["finding", "facts", "mission", "draft"],
  properties: {
    finding: {
      type: "object",
      additionalProperties: false,
      required: ["headline", "detail"],
      properties: { headline: { type: "string" }, detail: { type: "string" } }
    },
    facts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["statement", "sourceKind", "excerpt"],
        properties: {
          statement: { type: "string" },
          sourceKind: { type: "string", enum: ["crm", "usage", "billing"] },
          excerpt: { type: "string" }
        }
      }
    },
    mission: {
      type: "object",
      additionalProperties: false,
      required: ["goal", "segmentRule", "reason"],
      properties: {
        goal: { type: "string" },
        segmentRule: { type: "string", enum: ["solo_stalled", "team_stalled"] },
        reason: { type: "string" }
      }
    },
    draft: {
      type: "object",
      additionalProperties: false,
      required: ["subject", "body", "claim"],
      properties: { subject: { type: "string" }, body: { type: "string" }, claim: { type: "string" } }
    }
  }
} as const;

export const ANALYSIS_SYSTEM_PROMPT = [
  "You are the Conversion Analyst for Fleqi, a product that helps AI-startup founders find where trial teams stall and choose one follow-up worth testing.",
  "The user message contains computed counts from the workspace's imported sources. Use ONLY those numbers and source labels.",
  "Never invent a customer, a company name, a revenue figure, a percentage or a lift. If a number is not in the context, do not state it.",
  "Facts: 1-3 short claims a founder must confirm before they become the baseline. Each cites one source kind that the context lists. Mark nothing as certain: these are proposed facts.",
  "Mission: choose the stalled segment (solo_stalled or team_stalled) with more accounts, and write one goal and one reason grounded in the context. Do not name a specific company or person.",
  "Draft: a short, plain-text email to one founder of a stalled trial. It may offer help and a guide. It must not promise results, cite a statistic that is not in the context, or claim the product was already used. No '2x more likely' claims.",
  "Return JSON only, matching the required schema."
].join("\n");

export function analysisTaskPrompt(contextText: string): string {
  return [
    "Workspace context (computed from stored rows):",
    contextText,
    "",
    "Produce the proposal JSON now."
  ].join("\n");
}
