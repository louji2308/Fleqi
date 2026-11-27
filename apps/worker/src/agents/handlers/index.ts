import type { PromptId } from "@fleqi/prompts";
import { analystExplainHandler, analystMergeHandler } from "./analyst.js";
import { brainSectionBuilderHandler } from "./brain.js";
import { criticReviewHandler } from "./critic.js";
import { followupPlanHandler, followupReplyHandler } from "./followup.js";
import { messengerFreeLineHandler, messengerTemplateHandler } from "./messenger.js";
import { orchestratorDecideHandler, orchestratorLessonHandler, orchestratorShortlistHandler } from "./orchestrator.js";
import type { AnyAgentHandler } from "./types.js";

/** One handler per built prompt (agent-build-plan 10.7). Deferred prompts have none, so the runtime refuses them. */
export const HANDLERS: Readonly<Partial<Record<PromptId, AnyAgentHandler>>> = {
  "brain.section_builder": brainSectionBuilderHandler,
  "analyst.explain": analystExplainHandler,
  "analyst.merge": analystMergeHandler,
  "orchestrator.shortlist": orchestratorShortlistHandler,
  "orchestrator.decide": orchestratorDecideHandler,
  "orchestrator.lesson": orchestratorLessonHandler,
  "followup.plan": followupPlanHandler,
  "followup.reply": followupReplyHandler,
  "messenger.template": messengerTemplateHandler,
  "messenger.free_line": messengerFreeLineHandler,
  "critic.review": criticReviewHandler
};

export * from "./types.js";
export { BrainSectionBuilderInputsSchema, BRAIN_BUILDER_COUNT, commitBrainVersion, type BuilderRunSummary, type CommitDecision } from "./brain.js";
export { AnalystExplainInputsSchema, AnalystMergeInputsSchema, MATCH_RATE_FLOOR } from "./analyst.js";
export {
  MAX_REDECIDES,
  OrchestratorDecideInputsSchema,
  OrchestratorLessonInputsSchema,
  OrchestratorShortlistInputsSchema
} from "./orchestrator.js";
export { FollowupPlanInputsSchema, FollowupReplyInputsSchema } from "./followup.js";
export { MessengerFreeLineInputsSchema, MessengerTemplateInputsSchema } from "./messenger.js";
export { CODE_STAGE_REVIEWER, CriticReviewInputsSchema } from "./critic.js";
