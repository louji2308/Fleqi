import { z } from "zod";

/**
 * Branded identifiers and shared scalar shapes.
 *
 * IDs are UUIDs created by the app (TT §2, TT §3: "branded IDs; parse, never
 * cast"). UUIDv7 is the production preference; the schema accepts any RFC 4122
 * UUID so draft fixtures stay portable.
 */
const uuid = () => z.string().uuid();

export const WorkspaceIdSchema = uuid().brand<"WorkspaceId">();
export type WorkspaceId = z.infer<typeof WorkspaceIdSchema>;

export const RunIdSchema = uuid().brand<"RunId">();
export type RunId = z.infer<typeof RunIdSchema>;

export const MissionIdSchema = uuid().brand<"MissionId">();
export type MissionId = z.infer<typeof MissionIdSchema>;

export const EventIdSchema = uuid().brand<"EventId">();
export type EventId = z.infer<typeof EventIdSchema>;

export const ToolCallIdSchema = uuid().brand<"ToolCallId">();
export type ToolCallId = z.infer<typeof ToolCallIdSchema>;

export const ReceiptIdSchema = uuid().brand<"ReceiptId">();
export type ReceiptId = z.infer<typeof ReceiptIdSchema>;

export const FactVersionIdSchema = uuid().brand<"FactVersionId">();
export type FactVersionId = z.infer<typeof FactVersionIdSchema>;

export const BrainVersionIdSchema = uuid().brand<"BrainVersionId">();
export type BrainVersionId = z.infer<typeof BrainVersionIdSchema>;

export const EvidenceIdSchema = uuid().brand<"EvidenceId">();
export type EvidenceId = z.infer<typeof EvidenceIdSchema>;

export const ResetIdSchema = uuid().brand<"ResetId">();
export type ResetId = z.infer<typeof ResetIdSchema>;

export const SeedIdSchema = z.string().min(1).max(120).brand<"SeedId">();
export type SeedId = z.infer<typeof SeedIdSchema>;

/**
 * Environment identity is a non-secret label (for example `env_local_wv0`),
 * never a credential or an AWS account number.
 */
export const EnvironmentIdSchema = z
  .string()
  .regex(/^env_[a-z0-9][a-z0-9_-]{2,62}$/, "expected env_<lowercase label>")
  .brand<"EnvironmentId">();
export type EnvironmentId = z.infer<typeof EnvironmentIdSchema>;

/** Lowercase hex SHA-256 digest. */
export const Sha256Schema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "expected a lowercase hex sha256 digest");
export type Sha256 = z.infer<typeof Sha256Schema>;

/** ISO-8601 timestamp with an explicit offset; UTC is the packet convention. */
export const IsoDateTimeSchema = z.string().datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

/** Delivery lane from AGENTS.md, used for actor and verifier separation. */
export const LaneSchema = z.enum(["LN-01", "LN-02", "LN-03", "LN-04", "LN-05", "LN-06", "LN-07"]);
export type Lane = z.infer<typeof LaneSchema>;

/** Stable, non-secret actor label (session or role identity). */
export const ActorIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9:_-]{2,119}$/, "expected a stable non-secret actor label");
export type ActorId = z.infer<typeof ActorIdSchema>;

/*
 * Agent-layer identifiers (contract v0.2.0, additive). UUID brands first, then
 * the plain-string catalogue IDs that models may only select from tool results
 * in the same run (INV-10).
 */

export const FindingIdSchema = uuid().brand<"FindingId">();
export type FindingId = z.infer<typeof FindingIdSchema>;

export const EvidenceCardIdSchema = uuid().brand<"EvidenceCardId">();
export type EvidenceCardId = z.infer<typeof EvidenceCardIdSchema>;

export const MissionCardIdSchema = uuid().brand<"MissionCardId">();
export type MissionCardId = z.infer<typeof MissionCardIdSchema>;

export const LibraryEntryIdSchema = uuid().brand<"LibraryEntryId">();
export type LibraryEntryId = z.infer<typeof LibraryEntryIdSchema>;

export const FlagIdSchema = uuid().brand<"FlagId">();
export type FlagId = z.infer<typeof FlagIdSchema>;

export const LeadIdSchema = uuid().brand<"LeadId">();
export type LeadId = z.infer<typeof LeadIdSchema>;

export const LeadStepIdSchema = uuid().brand<"LeadStepId">();
export type LeadStepId = z.infer<typeof LeadStepIdSchema>;

export const ReplyIdSchema = uuid().brand<"ReplyId">();
export type ReplyId = z.infer<typeof ReplyIdSchema>;

export const OwnerTaskIdSchema = uuid().brand<"OwnerTaskId">();
export type OwnerTaskId = z.infer<typeof OwnerTaskIdSchema>;

export const DraftIdSchema = uuid().brand<"DraftId">();
export type DraftId = z.infer<typeof DraftIdSchema>;

export const TemplateVersionIdSchema = uuid().brand<"TemplateVersionId">();
export type TemplateVersionId = z.infer<typeof TemplateVersionIdSchema>;

export const ClaimLedgerEntryIdSchema = uuid().brand<"ClaimLedgerEntryId">();
export type ClaimLedgerEntryId = z.infer<typeof ClaimLedgerEntryIdSchema>;

export const VerdictIdSchema = uuid().brand<"VerdictId">();
export type VerdictId = z.infer<typeof VerdictIdSchema>;

export const FactIdSchema = uuid().brand<"FactId">();
export type FactId = z.infer<typeof FactIdSchema>;

export const SourceDocumentIdSchema = uuid().brand<"SourceDocumentId">();
export type SourceDocumentId = z.infer<typeof SourceDocumentIdSchema>;

export const ChunkIdSchema = uuid().brand<"ChunkId">();
export type ChunkId = z.infer<typeof ChunkIdSchema>;

export const ProofItemIdSchema = uuid().brand<"ProofItemId">();
export type ProofItemId = z.infer<typeof ProofItemIdSchema>;

export const QueryProposalIdSchema = uuid().brand<"QueryProposalId">();
export type QueryProposalId = z.infer<typeof QueryProposalIdSchema>;

export const DataIssueIdSchema = uuid().brand<"DataIssueId">();
export type DataIssueId = z.infer<typeof DataIssueIdSchema>;

export const ConfirmationRequestIdSchema = uuid().brand<"ConfirmationRequestId">();
export type ConfirmationRequestId = z.infer<typeof ConfirmationRequestIdSchema>;

export const LlmCallIdSchema = uuid().brand<"LlmCallId">();
export type LlmCallId = z.infer<typeof LlmCallIdSchema>;

export const DraftFreeLineIdSchema = uuid().brand<"DraftFreeLineId">();
export type DraftFreeLineId = z.infer<typeof DraftFreeLineIdSchema>;

export const BriefIdSchema = uuid().brand<"BriefId">();
export type BriefId = z.infer<typeof BriefIdSchema>;

export const PackIdSchema = uuid().brand<"PackId">();
export type PackId = z.infer<typeof PackIdSchema>;

export const SuggestedAnswerIdSchema = uuid().brand<"SuggestedAnswerId">();
export type SuggestedAnswerId = z.infer<typeof SuggestedAnswerIdSchema>;

/** Catalogue ID: lowercase, digits, _, ., -; starts with a letter or digit. */
const plainId = () =>
  z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9][a-z0-9_.-]*$/, "expected a lowercase catalogue id");

export const PlayIdSchema = plainId().brand<"PlayId">();
export type PlayId = z.infer<typeof PlayIdSchema>;

export const OfferIdSchema = plainId().brand<"OfferId">();
export type OfferId = z.infer<typeof OfferIdSchema>;

export const SegmentIdSchema = plainId().brand<"SegmentId">();
export type SegmentId = z.infer<typeof SegmentIdSchema>;

export const MetricIdSchema = plainId().brand<"MetricId">();
export type MetricId = z.infer<typeof MetricIdSchema>;

export const ForecastBandIdSchema = plainId().brand<"ForecastBandId">();
export type ForecastBandId = z.infer<typeof ForecastBandIdSchema>;

export const StepIdSchema = plainId().brand<"StepId">();
export type StepId = z.infer<typeof StepIdSchema>;

export const StopRuleIdSchema = plainId().brand<"StopRuleId">();
export type StopRuleId = z.infer<typeof StopRuleIdSchema>;

export const RuleIdSchema = plainId().brand<"RuleId">();
export type RuleId = z.infer<typeof RuleIdSchema>;

export const ObjectionKeySchema = plainId().brand<"ObjectionKey">();
export type ObjectionKey = z.infer<typeof ObjectionKeySchema>;

/** Diagnostic ID from the C01 to C14 catalogue (BPF/TT). */
export const DiagnosticIdSchema = z
  .string()
  .regex(/^C(0[1-9]|1[0-4])$/, "expected a diagnostic id C01 to C14")
  .brand<"DiagnosticId">();
export type DiagnosticId = z.infer<typeof DiagnosticIdSchema>;

