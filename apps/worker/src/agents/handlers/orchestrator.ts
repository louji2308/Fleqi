import { z } from "zod";
import {
  FindingIdSchema,
  MissionIdSchema,
  type ContractResult,
  type ToolOutput
} from "@fleqi/domain";
import type {
  ContextSection,
  OrchestratorDecideOutput,
  OrchestratorLessonOutput,
  OrchestratorShortlistOutput
} from "@fleqi/prompts";
import { section } from "../runtime/context.js";
import { err, fail, ok } from "../runtime/errors.js";
import { failed, missing, validateWriter, withIssues } from "./common.js";
import type { AgentHandler, AssembleContext, Assembled } from "./types.js";

/**
 * Conversion Orchestrator (agent-build-plan 10.3). Dual-LLM: structured
 * findings and totals only; the renderer refuses untrusted text for this agent.
 * The card is checked by code at `create_mission_card`; a rejected card is
 * re-decided at most twice, then the mission is flagged to the founder.
 */

export const MAX_REDECIDES = 2;
const DEFAULT_SHORTLIST = 5;

export const OrchestratorShortlistInputsSchema = z
  .object({ shortlist_size: z.number().int().min(1).max(5).optional() })
  .strict();
export const OrchestratorDecideInputsSchema = z
  .object({ shortlisted_finding_ids: z.array(FindingIdSchema).min(1).max(5) })
  .strict();
export const OrchestratorLessonInputsSchema = z.object({ mission_id: MissionIdSchema }).strict();

type ShortlistInputs = z.infer<typeof OrchestratorShortlistInputsSchema>;
type DecideInputs = z.infer<typeof OrchestratorDecideInputsSchema>;
type LessonInputs = z.infer<typeof OrchestratorLessonInputsSchema>;

interface State {
  shortlisted: string[];
}

type RankedItem = ToolOutput<"get_ranked_findings">["items"][number];

async function assembleCore(
  ctx: AssembleContext<unknown>,
  options: { shortlist?: readonly string[]; size: number; measurability: boolean }
): Promise<ContractResult<{ sections: ContextSection[]; shortlisted: RankedItem[]; top?: string }>> {
  const menu = await ctx.read("get_offer_menu", {});
  if (!menu.ok) return menu;
  if (menu.value === null) return fail(missing("get_offer_menu", "orchestrator"));
  const ranked = await ctx.read("get_ranked_findings", { limit: 50 });
  if (!ranked.ok) return ranked;
  if (ranked.value === null) return fail(missing("get_ranked_findings", "orchestrator"));
  const items = [...ranked.value.items].sort((a, b) => a.rank - b.rank);
  let shortlisted: RankedItem[];
  if (options.shortlist !== undefined) {
    const wanted = new Set(options.shortlist);
    shortlisted = items.filter((i) => wanted.has(i.finding_id));
    if (shortlisted.length !== wanted.size) {
      return fail(err("E_VALIDATION", "a shortlisted finding is not among the ranked findings", "no model call was made", "orchestrator"));
    }
  } else {
    shortlisted = items.slice(0, options.size);
  }
  const chosen = new Set(shortlisted.map((i) => i.finding_id));
  const withMeasurability: Array<{ finding: RankedItem; measurability: ToolOutput<"get_measurability"> | null }> = [];
  for (const finding of shortlisted) {
    if (!options.measurability) {
      withMeasurability.push({ finding, measurability: null });
      continue;
    }
    const m = await ctx.read("get_measurability", { finding_id: finding.finding_id });
    if (!m.ok) return m;
    withMeasurability.push({ finding, measurability: m.value });
  }
  const lessons = await ctx.read("get_library", { limit: 10 });
  if (!lessons.ok) return lessons;
  const lower = items.filter((i) => !chosen.has(i.finding_id));
  const sections: ContextSection[] = [
    section("offer_menu", "workspace", menu.value),
    section("shortlisted_findings_with_measurability", "item", withMeasurability),
    ...(lessons.value === null || lessons.value.items.length === 0 ? [] : [section("older_lessons", "segment", lessons.value.items)]),
    ...(lower.length === 0 ? [] : [section("lower_ranked_findings", "item", lower)])
  ];
  const top = items[0]?.finding_id;
  return ok({ sections, shortlisted, ...(top === undefined ? {} : { top }) });
}

function assembled(
  core: { sections: ContextSection[]; shortlisted: RankedItem[]; top?: string },
  extra: ContextSection[],
  task: unknown
): Assembled<State> {
  return {
    sections: [...core.sections, ...extra],
    item: [{ text: JSON.stringify(task) }],
    ...(core.top === undefined ? {} : { topRankedFindingId: core.top }),
    state: { shortlisted: core.shortlisted.map((i) => i.finding_id) }
  };
}

export const orchestratorShortlistHandler: AgentHandler<ShortlistInputs, State, OrchestratorShortlistOutput> = {
  promptId: "orchestrator.shortlist",
  agent: "conversion_orchestrator",
  inputs: OrchestratorShortlistInputsSchema,
  async assemble(ctx) {
    const core = await assembleCore(ctx, { size: ctx.inputs.shortlist_size ?? DEFAULT_SHORTLIST, measurability: true });
    if (!core.ok) return core;
    return ok(assembled(core.value, [], { task: "shortlist findings for the next mission" }));
  },
  validate: (raw, ctx) => validateWriter("orchestrator.shortlist", raw, ctx),
  async write(output) {
    return { kind: "done", ids: { shortlisted_finding_ids: [...output.shortlisted_finding_ids] } };
  }
};

export const orchestratorDecideHandler: AgentHandler<DecideInputs, State, OrchestratorDecideOutput> = {
  promptId: "orchestrator.decide",
  agent: "conversion_orchestrator",
  inputs: OrchestratorDecideInputsSchema,
  maxModelRetries: MAX_REDECIDES,
  async assemble(ctx) {
    const core = await assembleCore(ctx, { shortlist: ctx.inputs.shortlisted_finding_ids, size: 5, measurability: true });
    if (!core.ok) return core;
    const contract = await ctx.source("confirmed_metric_contract");
    if (!contract.ok) return contract;
    ctx.restrict("finding_ids", core.value.shortlisted.map((i) => i.finding_id));
    return ok(
      assembled(
        core.value,
        [section("confirmed_metric_contract", "segment", contract.value.text, contract.value.untrusted)],
        { task: "decide the next mission card from the shortlist" }
      )
    );
  },
  validate(raw, ctx) {
    const value = validateWriter("orchestrator.decide", raw, ctx);
    if (!value.ok) return value;
    const issues = ctx.state.shortlisted.includes(value.value.finding_id)
      ? []
      : [{ path: "finding_id", message: "the card must use a shortlisted finding" }];
    return withIssues(value, issues, "validate:orchestrator.decide");
  },
  async write(output, ctx) {
    const card = await ctx.write("create_mission_card", output);
    if (!card.ok) {
      if (card.error.code === "E_VALIDATION" || card.error.code === "E_STATE_CONFLICT") {
        return {
          kind: "retry_model",
          issues: card.error.issues ?? [{ path: "card", message: card.error.what_failed }]
        };
      }
      return failed(card.error);
    }
    return { kind: "done", ids: { mission_card_id: card.value.mission_card_id, mission_id: card.value.mission_id } };
  },
  async onModelRetriesExhausted(ctx) {
    const flagged = await ctx.write("flag_mission", {
      reason: "invalid_card_limit",
      detail: "The mission card failed the code card rules after the permitted re-decisions; the founder decides."
    });
    if (!flagged.ok) return failed(flagged.error);
    return {
      kind: "done",
      status: "handoff",
      stop_reason: "policy_block",
      note: "no mission; founder flagged",
      ids: { flag_id: flagged.value.flag_id }
    };
  }
};

export const orchestratorLessonHandler: AgentHandler<LessonInputs, State, OrchestratorLessonOutput> = {
  promptId: "orchestrator.lesson",
  agent: "conversion_orchestrator",
  inputs: OrchestratorLessonInputsSchema,
  async assemble(ctx) {
    const core = await assembleCore(ctx, { size: DEFAULT_SHORTLIST, measurability: false });
    if (!core.ok) return core;
    const result = await ctx.read("get_mission_result", { mission_id: ctx.inputs.mission_id });
    if (!result.ok) return result;
    const status = await ctx.read("get_mission_status", { mission_id: ctx.inputs.mission_id });
    if (!status.ok) return status;
    const card = await ctx.source("mission_card", { mission_id: ctx.inputs.mission_id });
    if (!card.ok) return card;
    ctx.restrict("mission_ids", [ctx.inputs.mission_id]);
    return ok(
      assembled(
        core.value,
        [
          section("mission_card", "segment", card.value.text, card.value.untrusted),
          section("mission_result", "item", result.value ?? "none"),
          section("mission_status", "item", status.value ?? "none")
        ],
        { task: "write the lesson of one measured mission", mission_id: ctx.inputs.mission_id }
      )
    );
  },
  validate: (raw, ctx) => validateWriter("orchestrator.lesson", raw, ctx),
  async write(output, ctx) {
    const entry = await ctx.write("write_library_entry", output);
    if (!entry.ok) return failed(entry.error);
    return { kind: "done", ids: { library_entry_id: entry.value.library_entry_id } };
  }
};
