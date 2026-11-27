import { z } from "zod";
import { AgentNameSchema, type AgentName, type StoreName } from "./run.js";
import {
  BrainSectionSchema,
  ConversionStateSchema,
  LeadTierSchema,
  MissionTypeSchema,
  ReplyCategorySchema
} from "./enums.js";
import {
  BriefIdSchema,
  BrainVersionIdSchema,
  ChunkIdSchema,
  ClaimLedgerEntryIdSchema,
  ConfirmationRequestIdSchema,
  DataIssueIdSchema,
  DiagnosticIdSchema,
  DraftFreeLineIdSchema,
  DraftIdSchema,
  EvidenceCardIdSchema,
  FactIdSchema,
  FactVersionIdSchema,
  FindingIdSchema,
  FlagIdSchema,
  ForecastBandIdSchema,
  IsoDateTimeSchema,
  LeadIdSchema,
  LeadStepIdSchema,
  LibraryEntryIdSchema,
  MetricIdSchema,
  MissionCardIdSchema,
  MissionIdSchema,
  ObjectionKeySchema,
  OfferIdSchema,
  OwnerTaskIdSchema,
  PackIdSchema,
  PlayIdSchema,
  ProofItemIdSchema,
  QueryProposalIdSchema,
  ReceiptIdSchema,
  ReplyIdSchema,
  RuleIdSchema,
  RunIdSchema,
  SegmentIdSchema,
  Sha256Schema,
  SourceDocumentIdSchema,
  StepIdSchema,
  StopRuleIdSchema,
  SuggestedAnswerIdSchema,
  TemplateVersionIdSchema,
  VerdictIdSchema
} from "./ids.js";
import { SlotBindingSchema, SlotIdSchema } from "./slots.js";
import { VerdictSubmissionSchema } from "./verdict.js";

/**
 * The 44 tools, the 46 grants and the per-tool input and output schemas
 * (contract v0.2.0).
 *
 * Follows ARCH A4.3 (agent contract cards), A6.3 and A6.4 (tool contract
 * standard: Zod I/O, paged outputs, no recipient, time, tool name or role in
 * an input), A8.2 and A8.4 (stores and grant matrix), A8.7 (constraints the
 * shapes mirror), A16.6 (44 tools and 46 grants frozen), ORCHESTRATOR_FLOW A3
 * (tools table) and A5 (mission card), and agent-build-plan A6 to A8.3.
 *
 * These schemas are the authority for `packages/tool-gateway` (Track B). The
 * workspace, run, agent and role of a call come from the run token, never from
 * the input (INV-23). Digit-free model text and ID allow-lists are runtime
 * validators built on `slots.ts`; the shapes here only bound length and form.
 *
 * `ToolNameSchema` in run.ts is unchanged; `GrantedToolNameSchema` is the
 * closed list.
 */

/** Exactly 44 names, grouped by the agent that first owns them. */
export const TOOL_NAMES = [
  // Buyer Brain
  "propose_fact",
  "request_confirmation",
  "add_proof_item",
  "tag_text",
  "commit_version",
  "search_sources",
  // Conversion Analyst
  "propose_query",
  "write_finding",
  "write_evidence_card",
  "write_value_numbers",
  "raise_data_issue",
  "run_saved_query",
  // Conversion Orchestrator
  "create_mission_card",
  "write_library_entry",
  "flag_mission",
  "get_ranked_findings",
  "get_measurability",
  "get_library",
  "get_offer_menu",
  "get_mission_result",
  "get_mission_status",
  "get_ledger_totals",
  "get_verdict_totals",
  // Lead Follow-up (get_offer_menu is shared)
  "update_ledger",
  "schedule_step",
  "create_owner_task",
  "set_outcome",
  "tag_for_brain",
  "get_lead",
  "read_reply",
  "get_blockers",
  // Conversion Messenger
  "write_template",
  "write_free_line",
  "write_claim_ledger",
  "create_brief",
  "create_pack",
  "draft_answer",
  "get_evidence_card",
  "get_facts",
  "get_template",
  // Critic (get_evidence_card is shared)
  "submit_verdict",
  "get_draft",
  "get_claim_ledger",
  "get_policy"
] as const;

export const GrantedToolNameSchema = z.enum(TOOL_NAMES);
export type GrantedToolName = z.infer<typeof GrantedToolNameSchema>;

export interface AgentToolGrants {
  reads: readonly GrantedToolName[];
  writes: readonly GrantedToolName[];
}

/**
 * Exactly 46 grants (ARCH A4.3): Brain 6, Analyst 6, Orchestrator 11,
 * Follow-up 9, Messenger 9, Critic 5. `get_offer_menu` and `get_evidence_card`
 * are the two shared tools.
 */
export const AGENT_TOOL_GRANTS = {
  buyer_brain: {
    reads: ["search_sources"],
    writes: ["propose_fact", "request_confirmation", "add_proof_item", "tag_text", "commit_version"]
  },
  conversion_analyst: {
    reads: ["run_saved_query"],
    writes: ["propose_query", "write_finding", "write_evidence_card", "write_value_numbers", "raise_data_issue"]
  },
  conversion_orchestrator: {
    reads: [
      "get_ranked_findings",
      "get_measurability",
      "get_library",
      "get_offer_menu",
      "get_mission_result",
      "get_mission_status",
      "get_ledger_totals",
      "get_verdict_totals"
    ],
    writes: ["create_mission_card", "write_library_entry", "flag_mission"]
  },
  lead_followup: {
    reads: ["get_lead", "read_reply", "get_offer_menu", "get_blockers"],
    writes: ["update_ledger", "schedule_step", "create_owner_task", "set_outcome", "tag_for_brain"]
  },
  conversion_messenger: {
    reads: ["get_evidence_card", "get_facts", "get_template"],
    writes: [
      "write_template",
      "write_free_line",
      "write_claim_ledger",
      "create_brief",
      "create_pack",
      "draft_answer"
    ]
  },
  critic: {
    reads: ["get_draft", "get_claim_ledger", "get_evidence_card", "get_policy"],
    writes: ["submit_verdict"]
  }
} as const satisfies Record<AgentName, AgentToolGrants>;

/**
 * The one store each agent may write (ARCH A8.4 `W` cells; INV-02). Closes
 * README-CONTRACTS finding F4: a run token's `write_scopes` can now be checked
 * against this map.
 */
export const AGENT_OWN_STORE = {
  buyer_brain: "brain",
  conversion_analyst: "diagnostics",
  conversion_orchestrator: "missions_library",
  lead_followup: "ledger",
  conversion_messenger: "templates_drafts",
  critic: "verdict"
} as const satisfies Record<AgentName, StoreName>;

/**
 * Input keys no tool schema may carry at any depth (INV-23, ARCH A6.4): no
 * recipient, no send or schedule time, no tool name, no role.
 */
export const FORBIDDEN_TOOL_INPUT_KEYS = [
  "recipient",
  "recipients",
  "to",
  "cc",
  "bcc",
  "email",
  "email_address",
  "address",
  "send_at",
  "send_time",
  "scheduled_for",
  "due_at",
  "tool",
  "tool_name",
  "role",
  "db_role"
] as const;

/**
 * Every object key reachable from a Zod schema: objects, arrays, tuples,
 * unions, discriminated unions, intersections, optionals, nullables, defaults,
 * brands, effects, pipelines and lazies. Keys of a `z.record` are data, not
 * schema, and are not listed. Unique, in discovery order.
 */
export function collectSchemaKeys(schema: z.ZodTypeAny): string[] {
  const keys = new Set<string>();
  const seen = new Set<z.ZodTypeAny>();

  const walk = (node: z.ZodTypeAny): void => {
    if (seen.has(node)) return;
    seen.add(node);
    const def = node._def as { typeName?: string } & Record<string, unknown>;
    switch (def.typeName) {
      case z.ZodFirstPartyTypeKind.ZodObject: {
        const shape = (node as z.AnyZodObject).shape as Record<string, z.ZodTypeAny>;
        for (const [key, child] of Object.entries(shape)) {
          keys.add(key);
          walk(child);
        }
        const catchall = def.catchall as z.ZodTypeAny | undefined;
        if (catchall !== undefined) walk(catchall);
        return;
      }
      case z.ZodFirstPartyTypeKind.ZodArray:
      case z.ZodFirstPartyTypeKind.ZodSet:
        walk(def.type as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodRecord:
        walk(def.valueType as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodMap:
        walk(def.valueType as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodTuple:
        for (const item of def.items as z.ZodTypeAny[]) walk(item);
        if (def.rest) walk(def.rest as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodUnion:
      case z.ZodFirstPartyTypeKind.ZodDiscriminatedUnion: {
        const options = def.options as z.ZodTypeAny[] | Map<unknown, z.ZodTypeAny>;
        for (const option of options instanceof Map ? options.values() : options) walk(option);
        return;
      }
      case z.ZodFirstPartyTypeKind.ZodIntersection:
        walk(def.left as z.ZodTypeAny);
        walk(def.right as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodOptional:
      case z.ZodFirstPartyTypeKind.ZodNullable:
      case z.ZodFirstPartyTypeKind.ZodReadonly:
        walk(def.innerType as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodDefault:
      case z.ZodFirstPartyTypeKind.ZodCatch:
        walk(def.innerType as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodBranded:
        walk(def.type as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodEffects:
        walk(def.schema as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodPipeline:
        walk(def.in as z.ZodTypeAny);
        walk(def.out as z.ZodTypeAny);
        return;
      case z.ZodFirstPartyTypeKind.ZodLazy:
        walk((def.getter as () => z.ZodTypeAny)());
        return;
      default:
        return;
    }
  };

  walk(schema);
  return [...keys];
}

/* -------------------------------------------------------------------------- */
/* Shared shapes                                                               */
/* -------------------------------------------------------------------------- */

const strictObject = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();

/** Paged read output (ARCH A6.4): never a full dump. */
const paged = <T extends z.ZodTypeAny>(item: T) =>
  strictObject({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    next_cursor: z.string().min(1).max(500).nullable()
  });

const pagingShape = {
  cursor: z.string().min(1).max(500).optional(),
  limit: z.number().int().min(1).max(50).optional()
};

const text = (max: number) => z.string().min(1).max(max);

const spanCitation = strictObject({
  source_document_id: SourceDocumentIdSchema,
  chunk_id: ChunkIdSchema,
  quote_start: z.number().int().nonnegative(),
  quote_end: z.number().int().nonnegative()
}).refine((citation) => citation.quote_end > citation.quote_start, {
  path: ["quote_end"],
  message: "quote_end must be greater than quote_start"
});

const slotList = z.array(SlotBindingSchema).min(1).max(20);

const addCustomIssue = (ctx: z.RefinementCtx, path: Array<string | number>, message: string): void => {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
};

/* -------------------------------------------------------------------------- */
/* Buyer Brain (store: brain)                                                  */
/* -------------------------------------------------------------------------- */

const SearchSourcesInput = strictObject({
  query: text(500),
  section: BrainSectionSchema.optional(),
  ...pagingShape
});
const SearchSourcesOutput = paged(
  strictObject({
    source_document_id: SourceDocumentIdSchema,
    chunk_id: ChunkIdSchema,
    /** Untrusted customer or site text; the gateway wraps it in an `<untrusted>` envelope. */
    excerpt: z.string(),
    is_third_party: z.boolean(),
    simulated: z.boolean()
  })
);

const ProposeFactInput = strictObject({
  section: BrainSectionSchema,
  kind: z.enum(["fact", "trust_fact", "objection", "company_setting"]),
  statement: text(1000),
  citations: z.array(spanCitation).min(1).max(10),
  trust_source_document_id: SourceDocumentIdSchema.optional(),
  from_third_party_text: z.boolean(),
  simulated: z.boolean()
}).superRefine((input, ctx) => {
  if (input.kind === "trust_fact" && input.trust_source_document_id === undefined) {
    addCustomIssue(ctx, ["trust_source_document_id"], "a trust fact must name its source document (INV-22)");
  }
});
const ProposeFactOutput = strictObject({
  fact_id: FactIdSchema,
  fact_version_id: FactVersionIdSchema,
  state: z.literal("inferred")
});

const RequestConfirmationInput = strictObject({
  fact_version_ids: z.array(FactVersionIdSchema).min(1).max(50),
  reason: z.enum(["new_fact", "edited_fact", "trust_fact", "metric_contract"])
});
const RequestConfirmationOutput = strictObject({ confirmation_request_id: ConfirmationRequestIdSchema });

const AddProofItemInput = strictObject({
  source_document_id: SourceDocumentIdSchema,
  permission_ref: text(200),
  segment_tags: z.array(text(80)).max(20),
  summary: text(500)
});
const AddProofItemOutput = strictObject({ proof_item_id: ProofItemIdSchema });

const TagTextInput = strictObject({
  chunk_id: ChunkIdSchema,
  tags: z
    .array(strictObject({ objection_key: ObjectionKeySchema, label: text(120) }))
    .min(1)
    .max(10)
});
const TagTextOutput = strictObject({ tag_count: z.number().int().nonnegative() });

const CommitVersionInput = strictObject({
  builder_run_ids: z.array(RunIdSchema).length(5),
  inputs_hash: Sha256Schema
});
const CommitVersionOutput = strictObject({ brain_version_id: BrainVersionIdSchema });

/* -------------------------------------------------------------------------- */
/* Conversion Analyst (store: diagnostics)                                     */
/* -------------------------------------------------------------------------- */

const RunSavedQueryInput = strictObject({
  query_id: Sha256Schema,
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
});
const RunSavedQueryOutput = strictObject({
  query_id: Sha256Schema,
  manifest_hash: Sha256Schema,
  metric_contract_version: text(120),
  source_as_of: IsoDateTimeSchema,
  columns: z.array(strictObject({ name: text(120), type: text(60) })),
  rows: z.array(z.record(z.string(), z.unknown())),
  total_rows: z.number().int().nonnegative(),
  result_hash: Sha256Schema,
  simulated: z.boolean()
});

const ProposeQueryInput = strictObject({
  diagnostic_id: DiagnosticIdSchema,
  title: text(200),
  rationale: text(1000),
  sql: text(20000),
  params_schema: z.record(z.string(), z.unknown())
});
const ProposeQueryOutput = strictObject({
  query_proposal_id: QueryProposalIdSchema,
  state: z.literal("proposed")
});

const WriteFindingInput = strictObject({
  diagnostic_id: DiagnosticIdSchema,
  query_id: Sha256Schema,
  explanation: text(2000),
  slots: slotList,
  simulated: z.boolean()
});
const WriteFindingOutput = strictObject({ finding_id: FindingIdSchema });

const WriteEvidenceCardInput = strictObject({
  finding_id: FindingIdSchema,
  query_id: Sha256Schema,
  stalled_step: text(200),
  slots: slotList
});
const WriteEvidenceCardOutput = strictObject({ evidence_card_id: EvidenceCardIdSchema });

const WriteValueNumbersInput = strictObject({
  query_id: Sha256Schema,
  values: z.array(strictObject({ name: text(120), slot: SlotBindingSchema })).min(1).max(20)
});
const WriteValueNumbersOutput = strictObject({ count: z.number().int().nonnegative() });

const RaiseDataIssueInput = strictObject({
  kind: z.enum(["stale", "match_rate_low", "query_mismatch", "missing_field", "other"]),
  detail: text(1000),
  query_id: Sha256Schema.optional()
});
const RaiseDataIssueOutput = strictObject({ data_issue_id: DataIssueIdSchema });

/* -------------------------------------------------------------------------- */
/* Conversion Orchestrator (store: missions_library)                           */
/* -------------------------------------------------------------------------- */

const GetRankedFindingsInput = strictObject({ ...pagingShape });
const GetRankedFindingsOutput = paged(
  strictObject({
    finding_id: FindingIdSchema,
    diagnostic_id: DiagnosticIdSchema,
    rank: z.number().int().min(1),
    title: text(200),
    conversion_state: ConversionStateSchema,
    segment_id: SegmentIdSchema,
    simulated: z.boolean()
  })
);

const GetMeasurabilityInput = strictObject({ finding_id: FindingIdSchema });
const GetMeasurabilityOutput = strictObject({
  finding_id: FindingIdSchema,
  eligible_accounts: z.number().int().nonnegative(),
  baseline_p0: z.number().min(0).max(1),
  provable_lift_points: z.number().nonnegative(),
  runs_needed: z.number().int().min(1),
  forecast_bands: z
    .array(
      strictObject({
        forecast_band_id: ForecastBandIdSchema,
        low_points: z.number(),
        high_points: z.number(),
        basis: text(300)
      }).refine((band) => band.high_points >= band.low_points, {
        path: ["high_points"],
        message: "high_points must not be below low_points"
      })
    )
    .min(1)
});

const GetLibraryInput = strictObject({
  play_id: PlayIdSchema.optional(),
  segment_id: SegmentIdSchema.optional(),
  ...pagingShape
});
const GetLibraryOutput = paged(
  strictObject({
    library_entry_id: LibraryEntryIdSchema,
    mission_id: MissionIdSchema,
    play_id: PlayIdSchema,
    label: text(60),
    forecast_hit: z.boolean().nullable(),
    lesson: z.string()
  })
);

const GetOfferMenuInput = strictObject({});
const GetOfferMenuOutput = strictObject({
  plays: z.array(
    strictObject({
      play_id: PlayIdSchema,
      name: text(120),
      conversion_states: z.array(ConversionStateSchema),
      requires_offer: z.boolean()
    })
  ),
  offers: z.array(strictObject({ offer_id: OfferIdSchema, kind: text(60), cap_description: text(300) }))
});

const GetMissionResultInput = strictObject({ mission_id: MissionIdSchema });
const GetMissionResultOutput = strictObject({
  mission_id: MissionIdSchema,
  label: z.enum(["attributed", "directional", "negative", "inconclusive", "pending"]),
  stage: z.enum(["provisional", "final", "open"]),
  forecast_band_id: ForecastBandIdSchema.nullable(),
  forecast_hit: z.boolean().nullable()
});

const GetMissionStatusInput = strictObject({ mission_id: MissionIdSchema.optional() });
const GetMissionStatusOutput = strictObject({
  missions: z.array(
    strictObject({
      mission_id: MissionIdSchema,
      type: MissionTypeSchema,
      status: text(60),
      play_id: PlayIdSchema
    })
  )
});

const GetLedgerTotalsInput = strictObject({ mission_id: MissionIdSchema });
const count = () => z.number().int().nonnegative();
const GetLedgerTotalsOutput = strictObject({
  mission_id: MissionIdSchema,
  planned: count(),
  active: count(),
  waiting: count(),
  handed_off: count(),
  closed: count()
});

const GetVerdictTotalsInput = strictObject({ mission_id: MissionIdSchema });
const GetVerdictTotalsOutput = strictObject({
  passed: count(),
  revised: count(),
  blocked: count(),
  by_rule: z.record(z.string(), count())
});

const CreateMissionCardInput = strictObject({
  type: MissionTypeSchema,
  finding_id: FindingIdSchema,
  hypothesis: text(600),
  conversion_state: ConversionStateSchema,
  play_id: PlayIdSchema,
  offer_id: OfferIdSchema.nullable(),
  metric_id: MetricIdSchema,
  segment_id: SegmentIdSchema,
  forecast_band_id: ForecastBandIdSchema,
  plan: z.union([
    strictObject({ runs_planned: z.number().int().min(1).max(20) }),
    strictObject({ directional_by_design: z.literal(true) })
  ]),
  skip_reason: text(600).nullable(),
  grounds: strictObject({ judgement: text(800), receipt_ids: z.array(ReceiptIdSchema).max(20) })
});
const CreateMissionCardOutput = strictObject({
  mission_card_id: MissionCardIdSchema,
  mission_id: MissionIdSchema,
  status: z.literal("proposed")
});

const WriteLibraryEntryInput = strictObject({
  mission_id: MissionIdSchema,
  lesson: text(800),
  play_id: PlayIdSchema,
  segment_id: SegmentIdSchema
});
const WriteLibraryEntryOutput = strictObject({ library_entry_id: LibraryEntryIdSchema });

const FlagMissionInput = strictObject({
  mission_id: MissionIdSchema.optional(),
  reason: z.enum(["no_mission_selected", "invalid_card_limit", "stalled_run", "failed_run", "budget_stop", "other"]),
  detail: text(500)
});
const FlagMissionOutput = strictObject({ flag_id: FlagIdSchema });

/* -------------------------------------------------------------------------- */
/* Lead Follow-up (store: ledger)                                              */
/* -------------------------------------------------------------------------- */

const GetLeadInput = strictObject({ mission_id: MissionIdSchema, ...pagingShape });
const GetLeadOutput = paged(
  strictObject({
    lead_id: LeadIdSchema,
    account_alias: text(120),
    tier: LeadTierSchema,
    conversion_state: ConversionStateSchema,
    latest_event_summary: z.string().nullable()
  })
);

const ReadReplyInput = strictObject({ lead_id: LeadIdSchema, reply_id: ReplyIdSchema.optional() });
const ReadReplyOutput = strictObject({
  reply_id: ReplyIdSchema,
  lead_id: LeadIdSchema,
  received_at: IsoDateTimeSchema,
  /** Untrusted inbound text; the gateway wraps it in an `<untrusted>` envelope. */
  body: z.string(),
  thread_summary: z.string().nullable()
});

const GetBlockersInput = strictObject({ lead_id: LeadIdSchema.optional() });
const GetBlockersOutput = strictObject({
  blockers: z.array(strictObject({ objection_key: ObjectionKeySchema, label: text(120) }))
});

const UpdateLedgerInput = strictObject({
  lead_id: LeadIdSchema,
  play_id: PlayIdSchema,
  offer_id: OfferIdSchema.nullable(),
  next_step_id: StepIdSchema,
  stop_rule_ids: z.array(StopRuleIdSchema).min(1).max(10),
  selection_grounds: text(600)
});
const UpdateLedgerOutput = strictObject({ lead_step_id: LeadStepIdSchema });

const ScheduleStepInput = strictObject({ lead_id: LeadIdSchema, step_id: StepIdSchema });
const ScheduleStepOutput = strictObject({
  lead_step_id: LeadStepIdSchema,
  state: z.literal("scheduled")
});

const CreateOwnerTaskInput = strictObject({
  lead_id: LeadIdSchema,
  kind: z.enum(["hand_raise", "question", "offer_apply", "takeover", "review"]),
  note: text(500)
});
const CreateOwnerTaskOutput = strictObject({ owner_task_id: OwnerTaskIdSchema });

const SetOutcomeInput = strictObject({
  lead_id: LeadIdSchema,
  reply_id: ReplyIdSchema.optional(),
  reply_category: ReplyCategorySchema.optional(),
  outcome: z.enum([
    "paid",
    "booked_meeting",
    "not_interested",
    "unsubscribed",
    "handed_off",
    "no_response",
    "wrong_person",
    "out_of_office"
  ])
});
const SetOutcomeOutput = strictObject({ ok: z.literal(true) });

const TagForBrainInput = strictObject({
  reply_id: ReplyIdSchema,
  objection_keys: z.array(ObjectionKeySchema).min(1).max(10)
});
const TagForBrainOutput = strictObject({ tag_count: z.number().int().nonnegative() });

/* -------------------------------------------------------------------------- */
/* Conversion Messenger (store: templates_drafts)                              */
/* -------------------------------------------------------------------------- */

const templateBlock = strictObject({
  kind: z.enum(["fixed", "slot", "free_line"]),
  text: text(600).optional(),
  slot_id: SlotIdSchema.optional()
}).superRefine((block, ctx) => {
  if (block.kind === "fixed") {
    if (block.text === undefined) addCustomIssue(ctx, ["text"], "a fixed block needs text");
    if (block.slot_id !== undefined) addCustomIssue(ctx, ["slot_id"], "a fixed block has no slot_id");
  } else if (block.kind === "slot") {
    if (block.slot_id === undefined) addCustomIssue(ctx, ["slot_id"], "a slot block needs a slot_id");
    if (block.text !== undefined) addCustomIssue(ctx, ["text"], "a slot block has no text");
  } else {
    if (block.text !== undefined) addCustomIssue(ctx, ["text"], "a free_line block has no text");
    if (block.slot_id !== undefined) addCustomIssue(ctx, ["slot_id"], "a free_line block has no slot_id");
  }
});

const WriteTemplateInput = strictObject({
  play_id: PlayIdSchema,
  step_id: StepIdSchema,
  subject: text(200),
  blocks: z.array(templateBlock).min(1).max(30)
}).superRefine((input, ctx) => {
  const freeLines = input.blocks.filter((block) => block.kind === "free_line").length;
  if (freeLines !== 1) {
    addCustomIssue(ctx, ["blocks"], `a template needs exactly one free_line block, found ${freeLines}`);
  }
});
const WriteTemplateOutput = strictObject({ template_version_id: TemplateVersionIdSchema });

const WriteFreeLineInput = strictObject({
  draft_id: DraftIdSchema,
  template_version_id: TemplateVersionIdSchema,
  free_line: text(160)
});
const WriteFreeLineOutput = strictObject({ draft_free_line_id: DraftFreeLineIdSchema });

const claimEntry = strictObject({
  claim_text: text(300),
  fact_version_id: FactVersionIdSchema.optional(),
  query_id: Sha256Schema.optional()
}).superRefine((entry, ctx) => {
  const set = Number(entry.fact_version_id !== undefined) + Number(entry.query_id !== undefined);
  if (set !== 1) {
    addCustomIssue(ctx, ["fact_version_id"], "a claim needs exactly one of fact_version_id and query_id (INV-10)");
  }
});
const WriteClaimLedgerInput = strictObject({
  draft_id: DraftIdSchema,
  entries: z.array(claimEntry).min(1).max(30)
});
const WriteClaimLedgerOutput = strictObject({
  claim_ledger_entry_ids: z.array(ClaimLedgerEntryIdSchema).min(1)
});

const documentSections = z.array(strictObject({ heading: text(120), text: text(2000) })).min(1).max(10);
const factVersionIds = z.array(FactVersionIdSchema).max(50);

const CreateBriefInput = strictObject({
  lead_id: LeadIdSchema,
  sections: documentSections,
  fact_version_ids: factVersionIds
});
const CreateBriefOutput = strictObject({ brief_id: BriefIdSchema });

const CreatePackInput = strictObject({
  kind: z.enum(["trust", "champion"]),
  lead_id: LeadIdSchema,
  sections: documentSections,
  fact_version_ids: factVersionIds
});
const CreatePackOutput = strictObject({ pack_id: PackIdSchema });

const DraftAnswerInput = strictObject({
  lead_id: LeadIdSchema,
  reply_id: ReplyIdSchema,
  answer_text: text(1200),
  fact_version_ids: factVersionIds
});
const DraftAnswerOutput = strictObject({ suggested_answer_id: SuggestedAnswerIdSchema });

const GetEvidenceCardInput = strictObject({ evidence_card_id: EvidenceCardIdSchema });
const GetEvidenceCardOutput = strictObject({
  evidence_card_id: EvidenceCardIdSchema,
  finding_id: FindingIdSchema,
  query_id: Sha256Schema,
  stalled_step: text(200),
  slots: z.array(SlotBindingSchema)
});

const GetFactsInput = strictObject({ section: BrainSectionSchema.optional(), ...pagingShape });
const GetFactsOutput = paged(
  strictObject({
    fact_version_id: FactVersionIdSchema,
    section: BrainSectionSchema,
    statement: z.string(),
    is_trust: z.boolean(),
    proof_permission_ref: z.string().nullable()
  })
);

const templateBlockOutput = strictObject({
  kind: z.enum(["fixed", "slot", "free_line"]),
  text: z.string().optional(),
  slot_id: SlotIdSchema.optional()
});
const GetTemplateInput = strictObject({ play_id: PlayIdSchema, step_id: StepIdSchema });
const GetTemplateOutput = strictObject({
  template_version_id: TemplateVersionIdSchema,
  subject: text(200),
  blocks: z.array(templateBlockOutput).min(1)
});

/* -------------------------------------------------------------------------- */
/* Critic (store: verdict)                                                     */
/* -------------------------------------------------------------------------- */

const SubmitVerdictOutput = strictObject({ verdict_id: VerdictIdSchema });

const GetDraftInput = strictObject({ draft_id: DraftIdSchema });
const GetDraftOutput = strictObject({
  draft_id: DraftIdSchema,
  review_round: z.number().int().min(1).max(3),
  subject: z.string(),
  body: z.string(),
  footer: z.string(),
  free_line: z.string()
});

const GetClaimLedgerInput = strictObject({ draft_id: DraftIdSchema });
const GetClaimLedgerOutput = strictObject({
  entries: z.array(
    strictObject({
      claim_text: z.string(),
      source: z.discriminatedUnion("kind", [
        strictObject({
          kind: z.literal("fact"),
          fact_version_id: FactVersionIdSchema,
          statement: z.string()
        }),
        strictObject({
          kind: z.literal("query"),
          query_id: Sha256Schema,
          slots: z.array(SlotBindingSchema)
        })
      ])
    })
  )
});

const GetPolicyInput = strictObject({});
const GetPolicyOutput = strictObject({
  rulebook_version: text(120),
  rules: z
    .array(
      strictObject({
        rule_id: RuleIdSchema,
        category: z.enum(["truth", "ai_claims", "ethics", "relevance", "compliance"]),
        text: z.string()
      })
    )
    .min(1)
});

/* -------------------------------------------------------------------------- */
/* Specs                                                                       */
/* -------------------------------------------------------------------------- */

export type ToolKind = "read" | "write";

export interface ToolSpec<I extends z.ZodTypeAny = z.ZodTypeAny, O extends z.ZodTypeAny = z.ZodTypeAny> {
  name: GrantedToolName;
  kind: ToolKind;
  /** Store the tool reads or writes. For a write tool, the granted agent's own store. */
  store: StoreName;
  input: I;
  output: O;
}

const read = <N extends GrantedToolName, I extends z.ZodTypeAny, O extends z.ZodTypeAny>(
  name: N,
  store: StoreName,
  input: I,
  output: O
) => ({ name, kind: "read" as const, store, input, output });

const write = <N extends GrantedToolName, I extends z.ZodTypeAny, O extends z.ZodTypeAny>(
  name: N,
  store: StoreName,
  input: I,
  output: O
) => ({ name, kind: "write" as const, store, input, output });

const SPECS = {
  // Buyer Brain
  propose_fact: write("propose_fact", "brain", ProposeFactInput, ProposeFactOutput),
  request_confirmation: write("request_confirmation", "brain", RequestConfirmationInput, RequestConfirmationOutput),
  add_proof_item: write("add_proof_item", "brain", AddProofItemInput, AddProofItemOutput),
  tag_text: write("tag_text", "brain", TagTextInput, TagTextOutput),
  commit_version: write("commit_version", "brain", CommitVersionInput, CommitVersionOutput),
  search_sources: read("search_sources", "brain", SearchSourcesInput, SearchSourcesOutput),
  // Conversion Analyst
  propose_query: write("propose_query", "diagnostics", ProposeQueryInput, ProposeQueryOutput),
  write_finding: write("write_finding", "diagnostics", WriteFindingInput, WriteFindingOutput),
  write_evidence_card: write("write_evidence_card", "diagnostics", WriteEvidenceCardInput, WriteEvidenceCardOutput),
  write_value_numbers: write("write_value_numbers", "diagnostics", WriteValueNumbersInput, WriteValueNumbersOutput),
  raise_data_issue: write("raise_data_issue", "diagnostics", RaiseDataIssueInput, RaiseDataIssueOutput),
  run_saved_query: read("run_saved_query", "warehouse", RunSavedQueryInput, RunSavedQueryOutput),
  // Conversion Orchestrator
  create_mission_card: write(
    "create_mission_card",
    "missions_library",
    CreateMissionCardInput,
    CreateMissionCardOutput
  ),
  write_library_entry: write("write_library_entry", "missions_library", WriteLibraryEntryInput, WriteLibraryEntryOutput),
  flag_mission: write("flag_mission", "missions_library", FlagMissionInput, FlagMissionOutput),
  get_ranked_findings: read("get_ranked_findings", "results_audit", GetRankedFindingsInput, GetRankedFindingsOutput),
  get_measurability: read("get_measurability", "results_audit", GetMeasurabilityInput, GetMeasurabilityOutput),
  get_library: read("get_library", "missions_library", GetLibraryInput, GetLibraryOutput),
  get_offer_menu: read("get_offer_menu", "platform_settings", GetOfferMenuInput, GetOfferMenuOutput),
  get_mission_result: read("get_mission_result", "results_audit", GetMissionResultInput, GetMissionResultOutput),
  get_mission_status: read("get_mission_status", "missions_library", GetMissionStatusInput, GetMissionStatusOutput),
  get_ledger_totals: read("get_ledger_totals", "ledger", GetLedgerTotalsInput, GetLedgerTotalsOutput),
  get_verdict_totals: read("get_verdict_totals", "verdict", GetVerdictTotalsInput, GetVerdictTotalsOutput),
  // Lead Follow-up
  update_ledger: write("update_ledger", "ledger", UpdateLedgerInput, UpdateLedgerOutput),
  schedule_step: write("schedule_step", "ledger", ScheduleStepInput, ScheduleStepOutput),
  create_owner_task: write("create_owner_task", "ledger", CreateOwnerTaskInput, CreateOwnerTaskOutput),
  set_outcome: write("set_outcome", "ledger", SetOutcomeInput, SetOutcomeOutput),
  tag_for_brain: write("tag_for_brain", "ledger", TagForBrainInput, TagForBrainOutput),
  get_lead: read("get_lead", "ledger", GetLeadInput, GetLeadOutput),
  read_reply: read("read_reply", "ledger", ReadReplyInput, ReadReplyOutput),
  get_blockers: read("get_blockers", "ledger", GetBlockersInput, GetBlockersOutput),
  // Conversion Messenger
  write_template: write("write_template", "templates_drafts", WriteTemplateInput, WriteTemplateOutput),
  write_free_line: write("write_free_line", "templates_drafts", WriteFreeLineInput, WriteFreeLineOutput),
  write_claim_ledger: write("write_claim_ledger", "templates_drafts", WriteClaimLedgerInput, WriteClaimLedgerOutput),
  create_brief: write("create_brief", "templates_drafts", CreateBriefInput, CreateBriefOutput),
  create_pack: write("create_pack", "templates_drafts", CreatePackInput, CreatePackOutput),
  draft_answer: write("draft_answer", "templates_drafts", DraftAnswerInput, DraftAnswerOutput),
  get_evidence_card: read("get_evidence_card", "diagnostics", GetEvidenceCardInput, GetEvidenceCardOutput),
  get_facts: read("get_facts", "brain", GetFactsInput, GetFactsOutput),
  get_template: read("get_template", "templates_drafts", GetTemplateInput, GetTemplateOutput),
  // Critic
  submit_verdict: write("submit_verdict", "verdict", VerdictSubmissionSchema, SubmitVerdictOutput),
  get_draft: read("get_draft", "templates_drafts", GetDraftInput, GetDraftOutput),
  get_claim_ledger: read("get_claim_ledger", "templates_drafts", GetClaimLedgerInput, GetClaimLedgerOutput),
  get_policy: read("get_policy", "platform_settings", GetPolicyInput, GetPolicyOutput)
} as const satisfies Record<GrantedToolName, ToolSpec>;

/** One spec per tool name; authority for the gateway's tool I/O (ARCH A6.4). */
export const TOOL_SPECS: Record<GrantedToolName, ToolSpec> = SPECS;

export type ToolInput<N extends GrantedToolName> = z.input<(typeof SPECS)[N]["input"]>;
export type ToolOutput<N extends GrantedToolName> = z.output<(typeof SPECS)[N]["output"]>;

/** Agent labels that may be granted a tool (reverse index of `AGENT_TOOL_GRANTS`). */
export function agentsGrantedTool(name: GrantedToolName): AgentName[] {
  return AgentNameSchema.options.filter((agent) => {
    const grants = AGENT_TOOL_GRANTS[agent] as AgentToolGrants;
    return grants.reads.includes(name) || grants.writes.includes(name);
  });
}
