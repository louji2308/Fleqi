import { z } from "zod";
import { ContractVersionSchema } from "../version.js";
import {
  EventIdSchema,
  IsoDateTimeSchema,
  WorkspaceIdSchema
} from "./ids.js";

/**
 * Event ingest contract.
 *
 * Follows ARCH §12.6 (`POST /v1/events`: per-workspace ingest key, Zod
 * validation, idempotency on `event_id`, sample data through the same path with
 * `is_simulated = true`) and ARCH §13.2. The workspace is resolved from the
 * ingest key, so the request body never carries it; the stored record does.
 *
 * `payload` is intentionally opaque to this packet: each connector owns its
 * payload schema, and no payload may carry a recipient address, send time,
 * tool name or role (ARCH §6.4, INV-23).
 */
export const EventTypeSchema = z.enum([
  "crm_record",
  "product_event",
  "billing_event",
  "email_event",
  "consent_event"
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const EventSourceSchema = z.enum(["crm", "product", "billing", "email", "consent"]);
export type EventSource = z.infer<typeof EventSourceSchema>;

export const EventSubjectSchema = z
  .object({
    kind: z.enum(["account", "contact", "lead", "message"]),
    id: z.string().min(1).max(200)
  })
  .strict();
export type EventSubject = z.infer<typeof EventSubjectSchema>;

/** Body accepted by `POST /v1/events`. No workspace ID and no secret. */
export const EventIngestRequestSchema = z
  .object({
    schema_version: z.literal("1.0"),
    event_id: EventIdSchema,
    type: EventTypeSchema,
    source: EventSourceSchema,
    occurred_at: IsoDateTimeSchema,
    subject: EventSubjectSchema,
    payload: z.record(z.unknown()),
    is_simulated: z.boolean()
  })
  .strict();
export type EventIngestRequest = z.infer<typeof EventIngestRequestSchema>;

/** Validated event after ingest, before queueing. IDs and flags only. */
export const EventRecordSchema = EventIngestRequestSchema.extend({
  contract_version: ContractVersionSchema,
  workspace_id: WorkspaceIdSchema,
  received_at: IsoDateTimeSchema,
  ingest_key_id: z.string().min(1).max(200)
}).strict();
export type EventRecord = z.infer<typeof EventRecordSchema>;
