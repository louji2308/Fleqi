import { describe, expect, it } from "vitest";
import { AgentNameSchema, PromptRefSchema } from "@fleqi/domain";
import {
  OUTPUT_SCHEMA_VERSION,
  PACKAGE_NAME,
  PROMPT_REGISTRY,
  WRITER_OUTPUT_SPECS,
  WRITER_PROMPT_IDS,
  promptRegistration,
  type PromptId
} from "../src/index.js";

describe("package", () => {
  it("exposes its name", () => {
    expect(PACKAGE_NAME).toBe("@fleqi/prompts");
  });
});

describe("prompt id registry (ARCH 6.1, agent-build-plan 10.7)", () => {
  it("lists 15 unique ids that are valid prompt refs at the output schema version", () => {
    expect(PROMPT_REGISTRY).toHaveLength(15);
    expect(new Set(PROMPT_REGISTRY.map((entry) => entry.id)).size).toBe(15);
    expect(OUTPUT_SCHEMA_VERSION).toBe("1.0.0");
    for (const entry of PROMPT_REGISTRY) {
      expect(PromptRefSchema.safeParse(`${entry.id}@${OUTPUT_SCHEMA_VERSION}`).success, entry.id).toBe(true);
      expect(AgentNameSchema.safeParse(entry.agent).success, entry.id).toBe(true);
    }
  });

  it("matches the plan inventory: 9 built, 1 simulated_input_only, 4 deferred, plus the critic", () => {
    const status = (id: PromptId) => promptRegistration(id).status;
    const writers = PROMPT_REGISTRY.filter((entry) => entry.owner === "@fleqi/prompts");
    expect(writers.filter((entry) => entry.status === "built")).toHaveLength(9);
    expect(writers.filter((entry) => entry.status === "simulated_input_only").map((entry) => entry.id)).toEqual([
      "followup.reply"
    ]);
    expect(writers.filter((entry) => entry.status === "deferred").map((entry) => entry.id)).toEqual([
      "followup.recheck",
      "messenger.brief",
      "messenger.pack",
      "messenger.answer"
    ]);
    expect(status("brain.section_builder")).toBe("built");
    expect(status("followup.plan")).toBe("built");
  });

  it("lists critic.review as owned by @fleqi/critic-prompts", () => {
    const critic = promptRegistration("critic.review");
    expect(critic.owner).toBe("@fleqi/critic-prompts");
    expect(critic.agent).toBe("critic");
    expect(PROMPT_REGISTRY.filter((entry) => entry.owner === "@fleqi/critic-prompts")).toHaveLength(1);
  });

  it("has an output spec for exactly the ten non-deferred writer prompts", () => {
    expect(WRITER_PROMPT_IDS).toHaveLength(10);
    expect(Object.keys(WRITER_OUTPUT_SPECS).sort()).toEqual([...WRITER_PROMPT_IDS].sort());
    expect(WRITER_PROMPT_IDS).not.toContain("critic.review");
  });
});
