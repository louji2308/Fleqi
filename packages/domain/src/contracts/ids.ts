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
