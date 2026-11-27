import type { AgentName } from "@fleqi/domain";

/**
 * The 15 prompt IDs of ARCH 6.1 with their status in this build
 * (agent-build-plan 10.7, DL-105).
 *
 * built: a MUST path exercises it. simulated_input_only: built, exercised only
 * with labelled simulated input. deferred: declared, no runtime path.
 */
export const PROMPT_STATUSES = ["built", "simulated_input_only", "deferred"] as const;
export type PromptStatus = (typeof PROMPT_STATUSES)[number];

export type PromptOwner = "@fleqi/prompts" | "@fleqi/critic-prompts";

export interface PromptRegistration {
  id: string;
  agent: AgentName;
  status: PromptStatus;
  owner: PromptOwner;
}

const writer = <I extends string, S extends PromptStatus>(id: I, agent: AgentName, status: S) => ({
  id,
  agent,
  status,
  owner: "@fleqi/prompts" as const
});

export const PROMPT_REGISTRY = [
  writer("brain.section_builder", "buyer_brain", "built"),
  writer("analyst.explain", "conversion_analyst", "built"),
  writer("analyst.merge", "conversion_analyst", "built"),
  writer("orchestrator.shortlist", "conversion_orchestrator", "built"),
  writer("orchestrator.decide", "conversion_orchestrator", "built"),
  writer("orchestrator.lesson", "conversion_orchestrator", "built"),
  writer("followup.plan", "lead_followup", "built"),
  writer("followup.reply", "lead_followup", "simulated_input_only"),
  writer("followup.recheck", "lead_followup", "deferred"),
  writer("messenger.template", "conversion_messenger", "built"),
  writer("messenger.free_line", "conversion_messenger", "built"),
  writer("messenger.brief", "conversion_messenger", "deferred"),
  writer("messenger.pack", "conversion_messenger", "deferred"),
  writer("messenger.answer", "conversion_messenger", "deferred"),
  // Authored by a separate, isolated actor (DL-102); listed so the 15 IDs are complete.
  { id: "critic.review", agent: "critic", status: "built", owner: "@fleqi/critic-prompts" }
] as const satisfies readonly PromptRegistration[];

export type PromptId = (typeof PROMPT_REGISTRY)[number]["id"];

export const PROMPT_IDS: readonly PromptId[] = PROMPT_REGISTRY.map((entry) => entry.id);

type WriterRegistration = Extract<(typeof PROMPT_REGISTRY)[number], { owner: "@fleqi/prompts" }>;
type WriterId = WriterRegistration["id"];
type DeferredId = Extract<WriterRegistration, { status: "deferred" }>["id"];

/** Writer prompts that have an output schema in this package. */
export type WriterPromptId = Exclude<WriterId, DeferredId>;

export const WRITER_PROMPT_IDS: readonly WriterPromptId[] = PROMPT_REGISTRY.filter(
  (entry) => entry.owner === "@fleqi/prompts" && entry.status !== "deferred"
).map((entry) => entry.id as WriterPromptId);

export function promptRegistration(id: PromptId): PromptRegistration {
  const entry = PROMPT_REGISTRY.find((candidate) => candidate.id === id);
  if (entry === undefined) {
    throw new Error(`unknown prompt id ${id}`);
  }
  return entry;
}
