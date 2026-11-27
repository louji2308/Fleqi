import { z } from "zod";
import {
  AGENT_DB_ROLE,
  AGENT_TOOL_GRANTS,
  AgentNameSchema,
  EffortSchema,
  GrantedToolNameSchema,
  ModelAliasSchema,
  TOOL_SPECS
} from "@fleqi/domain";
import { CONTEXT_SCHEMA_REFS } from "./context-schemas.js";
import { PROMPT_REGISTRY, type PromptId } from "./prompt-ids.js";

/**
 * Agent definition tuple (ARCH 6.1) and prompt definition (agent-build-plan
 * 6, 8.5, 10). Definitions are data: code names aliases only (CF-02) and the
 * grants come from `@fleqi/domain` (the 46-grant constant), never from here.
 */

const SEMVER = /^\d+\.\d+\.\d+$/;
const PROMPT_ID = /^[a-z_]+\.[a-z_]+$/;
const BLOCK_ID = /^[a-z][a-z0-9_]*$/;

export const PromptIdSchema = z
  .string()
  .regex(PROMPT_ID, "expected <agent>.<prompt>")
  .refine((id): id is PromptId => PROMPT_REGISTRY.some((entry) => entry.id === id), "unknown prompt id");

export const SemverSchema = z.string().regex(SEMVER, "expected MAJOR.MINOR.PATCH");

/** Calling conventions of CF-16 (Messenger free line) and CF-10 (reply sorting), plus the Critic's writer-based route (plan 9). */
export const ALIAS_RULE_IDS = ["cf16", "cf10", "critic_route"] as const;
export const AliasRuleIdSchema = z.enum(ALIAS_RULE_IDS);
export type AliasRuleId = z.infer<typeof AliasRuleIdSchema>;

export const AliasRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fixed"), alias: ModelAliasSchema }).strict(),
  z
    .object({
      kind: z.literal("rule"),
      rule: AliasRuleIdSchema,
      /** Every alias the rule can resolve to; a prompt's own alias is its default and must be one of them. */
      candidates: z.array(ModelAliasSchema).min(2).max(4)
    })
    .strict()
]).refine(
  (rule) => rule.kind === "fixed" || new Set(rule.candidates).size === rule.candidates.length,
  "candidates must be distinct"
);
export type AliasRule = z.infer<typeof AliasRuleSchema>;

export function aliasCandidates(rule: AliasRule): readonly z.infer<typeof ModelAliasSchema>[] {
  return rule.kind === "fixed" ? [rule.alias] : rule.candidates;
}

export const RUN_BUDGET_UNITS = ["run", "section_builder", "diagnostic", "lead", "draft", "review"] as const;
export const RunTokenBudgetSchema = z
  .object({
    tokens: z.number().int().positive().max(200_000),
    unit: z.enum(RUN_BUDGET_UNITS)
  })
  .strict();
export type RunTokenBudget = z.infer<typeof RunTokenBudgetSchema>;

/** Triggers of OF 4 as listed in ARCH 6.1. */
export const AGENT_TRIGGERS = [
  "nightly",
  "onboarding",
  "new_sources",
  "fact_edited",
  "daily_after_refresh",
  "mission_needs_numbers",
  "daily",
  "weekly",
  "labelled_result",
  "failed_run",
  "hourly_tick",
  "reply",
  "hand_raise",
  "draft_step_due",
  "brief_requested",
  "answer_requested",
  "every_template",
  "every_draft",
  "every_revision"
] as const;
export const AgentTriggerSchema = z.enum(AGENT_TRIGGERS);
export type AgentTrigger = z.infer<typeof AgentTriggerSchema>;

export const AgentModeSchema = z.enum(["batch", "realtime", "both"]);
export type AgentMode = z.infer<typeof AgentModeSchema>;

export const CONTEXT_LAYERS = ["global", "workspace", "segment", "item"] as const;
export const ContextLayerSchema = z.enum(CONTEXT_LAYERS);
export type ContextLayer = z.infer<typeof ContextLayerSchema>;

/**
 * Where a context section is read from: a read tool the agent is granted, or
 * the assembler itself (a code-side read through ToolGatewayPort that is not a
 * model tool, for example the current Brain version).
 */
export const ContextSourceSchema = z.union([GrantedToolNameSchema, z.literal("assembler")]);
export type ContextSource = z.infer<typeof ContextSourceSchema>;

export const ContextSectionSpecSchema = z
  .object({
    name: z.string().regex(BLOCK_ID),
    layer: ContextLayerSchema,
    /** Never-cut sections are required. */
    required: z.boolean(),
    /** 1 is cut first; null means never cut. */
    cutOrder: z.number().int().positive().nullable(),
    source: ContextSourceSchema,
    /** Exported schema (context-schemas.ts) the assembled section must satisfy, for code-built sections. */
    schemaRef: z.enum(CONTEXT_SCHEMA_REFS as [string, ...string[]]).optional()
  })
  .strict();
export type ContextSectionSpec = z.infer<typeof ContextSectionSpecSchema>;

export const ContextSpecSchema = z
  .object({
    sections: z.array(ContextSectionSpecSchema).min(1),
    /** Section names that the ladder never trims (plan 10, ARCH 6.5 "Never cut"). */
    neverCut: z.array(z.string()).min(1),
    /** Section names in the order they are trimmed (ARCH 6.5 "Cut first"). */
    cutFirst: z.array(z.string()),
    /** What a split divides by, or null when the agent does not split. */
    splitBy: z.string().min(1).nullable(),
    /** What happens when the context is still too big. */
    elseAction: z.string().min(1),
    /** False for the Orchestrator: it never sees raw untrusted text (dual-LLM, plan 10.3). */
    untrustedAllowed: z.boolean()
  })
  .strict()
  .superRefine((spec, ctx) => {
    const names = spec.sections.map((section) => section.name);
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sections"], message: "section names must be unique" });
    }
    const known = new Set(names);
    for (const key of ["neverCut", "cutFirst"] as const) {
      spec[key].forEach((name, index) => {
        if (!known.has(name)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key, index], message: `unknown section ${name}` });
        }
      });
    }
    const never = new Set(spec.neverCut);
    spec.sections.forEach((section, index) => {
      const isNever = never.has(section.name);
      if (isNever && (section.cutOrder !== null || !section.required)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sections", index],
          message: `never-cut section ${section.name} must be required with cutOrder null`
        });
      }
      if (!isNever && section.cutOrder === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sections", index],
          message: `section ${section.name} is not in neverCut and needs a cutOrder`
        });
      }
    });
    const cutOrders = spec.sections.flatMap((section) => (section.cutOrder === null ? [] : [section.cutOrder]));
    if (new Set(cutOrders).size !== cutOrders.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sections"], message: "cut orders must be distinct" });
    }
    const byCutOrder = spec.sections
      .filter((section) => section.cutOrder !== null)
      .sort((a, b) => (a.cutOrder as number) - (b.cutOrder as number))
      .map((section) => section.name);
    if (JSON.stringify(byCutOrder) !== JSON.stringify(spec.cutFirst)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cutFirst"],
        message: "cutFirst must list the cuttable sections in cutOrder order"
      });
    }
  });
export type ContextSpec = z.infer<typeof ContextSpecSchema>;

const ToolListSchema = z.array(GrantedToolNameSchema);

export const AgentDefinitionSchema = z
  .object({
    agent: AgentNameSchema,
    /** Every ID ARCH 6.1 assigns to the agent, including declared-deferred ones (DL-105). */
    promptIds: z.array(PromptIdSchema).min(1),
    alias: AliasRuleSchema,
    /** Aliases used by code around the agent that are not prompt aliases (Brain: `embed`). */
    auxiliaryAliases: z.array(ModelAliasSchema),
    /** Pinned per prompt and never changed per request (TT 5.1 r9). */
    effort: z.record(PromptIdSchema, EffortSchema),
    grants: z.object({ reads: ToolListSchema, writes: ToolListSchema }).strict(),
    dbRole: z.string().min(1),
    runTokenBudget: RunTokenBudgetSchema,
    triggers: z.array(AgentTriggerSchema).min(1),
    mode: AgentModeSchema,
    contextSpec: ContextSpecSchema
  })
  .strict()
  .superRefine((def, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    if (def.dbRole !== AGENT_DB_ROLE[def.agent]) {
      issue(["dbRole"], `agent ${def.agent} uses role ${AGENT_DB_ROLE[def.agent]}`);
    }
    const granted = AGENT_TOOL_GRANTS[def.agent];
    if (JSON.stringify(def.grants) !== JSON.stringify({ reads: granted.reads, writes: granted.writes })) {
      issue(["grants"], "grants must equal AGENT_TOOL_GRANTS for the agent");
    }
    if (new Set(def.promptIds).size !== def.promptIds.length) issue(["promptIds"], "prompt ids must be unique");
    def.promptIds.forEach((id, index) => {
      const entry = PROMPT_REGISTRY.find((candidate) => candidate.id === id);
      if (entry === undefined || entry.agent !== def.agent) {
        issue(["promptIds", index], `${id} does not belong to ${def.agent}`);
      }
      if (def.effort[id] === undefined) issue(["effort", id], `missing pinned effort for ${id}`);
    });
    for (const id of Object.keys(def.effort)) {
      if (!def.promptIds.includes(id as PromptId)) issue(["effort", id], `effort for ${id}, which is not a prompt of the agent`);
    }
    const reads = new Set<string>(granted.reads);
    def.contextSpec.sections.forEach((section, index) => {
      if (section.source === "assembler") return;
      if (!reads.has(section.source)) {
        issue(["contextSpec", "sections", index, "source"], `${section.source} is not a read tool granted to ${def.agent}`);
      }
    });
  });
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;

export const PROMPT_STATUS_VALUES = ["draft", "active", "retired"] as const;
export const PromptDefinitionStatusSchema = z.enum(PROMPT_STATUS_VALUES);
export type PromptDefinitionStatus = z.infer<typeof PromptDefinitionStatusSchema>;

export const SystemBlockSchema = z
  .object({
    id: z.string().regex(BLOCK_ID),
    /** Position in the fixed context order: global, workspace, segment, item (ARCH 6.5). */
    layer: ContextLayerSchema,
    text: z.string().min(1),
    cache: z.boolean()
  })
  .strict();
export type SystemBlock = z.infer<typeof SystemBlockSchema>;

export const ToolLoopSchema = z
  .object({
    allowedReads: z.array(GrantedToolNameSchema).min(1),
    maxCalls: z.number().int().min(1).max(8)
  })
  .strict()
  .superRefine((loop, ctx) => {
    loop.allowedReads.forEach((tool, index) => {
      if (TOOL_SPECS[tool].kind !== "read") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allowedReads", index], message: `${tool} is not a read tool` });
      }
    });
    if (new Set(loop.allowedReads).size !== loop.allowedReads.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allowedReads"], message: "allowed reads must be distinct" });
    }
  });
export type ToolLoop = z.infer<typeof ToolLoopSchema>;

export const PromptDefinitionSchema = z
  .object({
    id: PromptIdSchema,
    version: SemverSchema,
    owner: AgentNameSchema,
    /** Default alias; an agent alias rule may resolve a different candidate at run time. */
    alias: ModelAliasSchema,
    effort: EffortSchema,
    /** Output token cap for one call. */
    maxTokens: z.number().int().positive().max(64_000),
    systemBlocks: z.array(SystemBlockSchema).min(1).max(12),
    /** A prompt ID in the writer output registry. */
    outputSchemaRef: PromptIdSchema,
    toolLoop: ToolLoopSchema.nullable(),
    status: PromptDefinitionStatusSchema
  })
  .strict()
  .superRefine((def, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const ids = def.systemBlocks.map((block) => block.id);
    if (new Set(ids).size !== ids.length) issue(["systemBlocks"], "system block ids must be unique");
    let last = -1;
    def.systemBlocks.forEach((block, index) => {
      const rank = CONTEXT_LAYERS.indexOf(block.layer);
      if (rank < last) issue(["systemBlocks", index, "layer"], "system blocks must follow global, workspace, segment, item order");
      last = Math.max(last, rank);
      if (block.layer === "item" && block.cache) issue(["systemBlocks", index, "cache"], "item blocks are never cached");
    });
  });
export type PromptDefinition = z.infer<typeof PromptDefinitionSchema>;

/** Placeholder text of every wave-A2 writer prompt; A3/A4 replace it. */
export const PLACEHOLDER_PROMPT_TEXT = "TODO-PROMPT-TEXT (wave A3/A4)" as const;

export class PromptNotRunnableError extends Error {
  constructor(
    readonly promptId: string,
    readonly status: PromptDefinitionStatus
  ) {
    super(`prompt ${promptId} has status ${status} and cannot run in live mode`);
    this.name = "PromptNotRunnableError";
  }
}

/** The runtime refuses a non-active prompt in live mode (draft placeholders must never reach a model). */
export function assertRunnable(def: Pick<PromptDefinition, "id" | "status">, options: { live: boolean }): void {
  if (options.live && def.status !== "active") {
    throw new PromptNotRunnableError(def.id, def.status);
  }
}
