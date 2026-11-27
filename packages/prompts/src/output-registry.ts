import type { z } from "zod";
import {
  BrainSectionBuilderOutputSchema,
  brainSectionBuilderRules,
  type BrainSectionBuilderOutput
} from "./agents/brain/output.js";
import {
  AnalystExplainOutputSchema,
  AnalystMergeOutputSchema,
  analystExplainRules,
  analystMergeRules,
  type AnalystExplainOutput,
  type AnalystMergeOutput
} from "./agents/analyst/output.js";
import {
  OrchestratorDecideOutputSchema,
  OrchestratorLessonOutputSchema,
  OrchestratorShortlistOutputSchema,
  orchestratorDecideRules,
  orchestratorLessonRules,
  orchestratorShortlistRules,
  type OrchestratorDecideOutput,
  type OrchestratorLessonOutput,
  type OrchestratorShortlistOutput
} from "./agents/orchestrator/output.js";
import {
  FollowupPlanOutputSchema,
  FollowupReplyOutputSchema,
  followupPlanRules,
  followupReplyRules,
  type FollowupPlanOutput,
  type FollowupReplyOutput
} from "./agents/followup/output.js";
import {
  MessengerFreeLineOutputSchema,
  MessengerTemplateOutputSchema,
  messengerFreeLineRules,
  messengerTemplateRules,
  type MessengerFreeLineOutput,
  type MessengerTemplateOutput
} from "./agents/messenger/output.js";
import type { WriterPromptId } from "./prompt-ids.js";
import type { OutputRules } from "./rules.js";

export interface WriterOutputs {
  "brain.section_builder": BrainSectionBuilderOutput;
  "analyst.explain": AnalystExplainOutput;
  "analyst.merge": AnalystMergeOutput;
  "orchestrator.shortlist": OrchestratorShortlistOutput;
  "orchestrator.decide": OrchestratorDecideOutput;
  "orchestrator.lesson": OrchestratorLessonOutput;
  "followup.plan": FollowupPlanOutput;
  "followup.reply": FollowupReplyOutput;
  "messenger.template": MessengerTemplateOutput;
  "messenger.free_line": MessengerFreeLineOutput;
}

export interface WriterOutputSpec<T> {
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  rules: OutputRules<T>;
}

export const WRITER_OUTPUT_SPECS: { [P in WriterPromptId]: WriterOutputSpec<WriterOutputs[P]> } = {
  "brain.section_builder": { schema: BrainSectionBuilderOutputSchema, rules: brainSectionBuilderRules },
  "analyst.explain": { schema: AnalystExplainOutputSchema, rules: analystExplainRules },
  "analyst.merge": { schema: AnalystMergeOutputSchema, rules: analystMergeRules },
  "orchestrator.shortlist": { schema: OrchestratorShortlistOutputSchema, rules: orchestratorShortlistRules },
  "orchestrator.decide": { schema: OrchestratorDecideOutputSchema, rules: orchestratorDecideRules },
  "orchestrator.lesson": { schema: OrchestratorLessonOutputSchema, rules: orchestratorLessonRules },
  "followup.plan": { schema: FollowupPlanOutputSchema, rules: followupPlanRules },
  "followup.reply": { schema: FollowupReplyOutputSchema, rules: followupReplyRules },
  "messenger.template": { schema: MessengerTemplateOutputSchema, rules: messengerTemplateRules },
  "messenger.free_line": { schema: MessengerFreeLineOutputSchema, rules: messengerFreeLineRules }
};
