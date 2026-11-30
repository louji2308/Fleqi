import { describe, expect, it } from "vitest";
import {
  AGENT_DB_ROLE,
  AGENT_TOOL_GRANTS,
  AgentNameSchema,
  FROZEN_TOOL_GRANT_COUNT,
  TOOL_SPECS,
  type AgentName
} from "@fleqi/domain";
import {
  AGENT_DEFINITIONS,
  AgentDefinitionSchema,
  PLACEHOLDER_PROMPT_TEXT,
  PROMPT_REGISTRY,
  PromptDefinitionSchema,
  PromptNotRunnableError,
  SUPERSEDED_PROMPT_DEFINITIONS,
  WRITER_PROMPT_DEFINITIONS,
  WRITER_PROMPT_IDS,
  aliasCandidates,
  assertRunnable,
  type AgentDefinition,
  type PromptDefinition
} from "../src/index.js";

const AGENTS = AgentNameSchema.options;

describe("six agent definitions (ARCH 6.1)", () => {
  it("defines every agent once and each parses", () => {
    expect(Object.keys(AGENT_DEFINITIONS).sort()).toEqual([...AGENTS].sort());
    for (const agent of AGENTS) {
      const def = AGENT_DEFINITIONS[agent];
      expect(def.agent).toBe(agent);
      expect(AgentDefinitionSchema.safeParse(def).success, agent).toBe(true);
    }
  });

  it("takes grants and DB role from the domain constants (46 grants in total)", () => {
    let total = 0;
    for (const agent of AGENTS) {
      const def = AGENT_DEFINITIONS[agent];
      expect(def.grants.reads).toEqual([...AGENT_TOOL_GRANTS[agent].reads]);
      expect(def.grants.writes).toEqual([...AGENT_TOOL_GRANTS[agent].writes]);
      expect(def.dbRole).toBe(AGENT_DB_ROLE[agent]);
      total += def.grants.reads.length + def.grants.writes.length;
    }
    expect(total).toBe(FROZEN_TOOL_GRANT_COUNT);
  });

  it("matches the ARCH 6.1 table: grants, budgets, aliases, effort, mode", () => {
    const table: Record<AgentName, { grants: number; tokens: number; unit: string; mode: string }> = {
      buyer_brain: { grants: 6, tokens: 40_000, unit: "section_builder", mode: "both" },
      conversion_analyst: { grants: 6, tokens: 20_000, unit: "diagnostic", mode: "both" },
      conversion_orchestrator: { grants: 11, tokens: 60_000, unit: "run", mode: "both" },
      lead_followup: { grants: 9, tokens: 8_000, unit: "lead", mode: "both" },
      conversion_messenger: { grants: 9, tokens: 12_000, unit: "draft", mode: "both" },
      critic: { grants: 5, tokens: 16_000, unit: "review", mode: "both" }
    };
    for (const agent of AGENTS) {
      const def = AGENT_DEFINITIONS[agent];
      const expected = table[agent];
      expect(def.grants.reads.length + def.grants.writes.length, agent).toBe(expected.grants);
      expect(def.runTokenBudget, agent).toEqual({ tokens: expected.tokens, unit: expected.unit });
      expect(def.mode, agent).toBe(expected.mode);
    }
    expect(AGENT_DEFINITIONS.buyer_brain.alias).toEqual({ kind: "fixed", alias: "mid" });
    expect(AGENT_DEFINITIONS.buyer_brain.auxiliaryAliases).toEqual(["embed"]);
    expect(AGENT_DEFINITIONS.conversion_analyst.alias).toEqual({ kind: "fixed", alias: "mid" });
    expect(AGENT_DEFINITIONS.conversion_orchestrator.alias).toEqual({ kind: "fixed", alias: "strong" });
    expect(AGENT_DEFINITIONS.lead_followup.alias).toMatchObject({ kind: "rule", rule: "cf10" });
    expect(AGENT_DEFINITIONS.conversion_messenger.alias).toMatchObject({ kind: "rule", rule: "cf16" });
    expect(aliasCandidates(AGENT_DEFINITIONS.critic.alias)).toEqual(["critic", "critic-strong"]);
    expect(AGENT_DEFINITIONS.conversion_orchestrator.effort).toEqual({
      "orchestrator.shortlist": "high",
      "orchestrator.decide": "high",
      "orchestrator.lesson": "high"
    });
    expect(AGENT_DEFINITIONS.conversion_messenger.effort["messenger.free_line"]).toBe("low");
    expect(AGENT_DEFINITIONS.conversion_messenger.effort["messenger.template"]).toBe("medium");
    expect(AGENT_DEFINITIONS.critic.effort).toEqual({ "critic.review": "medium" });
  });

  it("lists exactly the prompt ids of the prompt inventory for each agent", () => {
    for (const agent of AGENTS) {
      const fromInventory = PROMPT_REGISTRY.filter((entry) => entry.agent === agent).map((entry) => entry.id);
      expect([...AGENT_DEFINITIONS[agent].promptIds].sort(), agent).toEqual([...fromInventory].sort());
    }
    expect(AGENT_DEFINITIONS.critic.promptIds).toEqual(["critic.review"]);
  });

  it("matches the ARCH 6.5 ladder rows", () => {
    const expected: Record<AgentName, { neverCut: string[]; cutFirst: string[]; splitBy: string | null }> = {
      buyer_brain: {
        neverCut: ["section_current_version", "passage_under_review"],
        cutFirst: ["lowest_ranked_passages"],
        splitBy: "source batches; long pages by heading"
      },
      conversion_analyst: {
        neverCut: ["metric_contract", "query_id_and_result_totals"],
        cutFirst: ["detail_rows"],
        splitBy: "segment, then a merge run"
      },
      conversion_orchestrator: {
        neverCut: ["offer_menu", "shortlisted_findings_with_measurability"],
        cutFirst: ["older_lessons", "lower_ranked_findings"],
        splitBy: "shortlist round, then decision round"
      },
      lead_followup: { neverCut: ["lead_row", "latest_reply"], cutFirst: ["older_events", "older_replies", "confirmed_card"], splitBy: null },
      conversion_messenger: {
        neverCut: ["template", "evidence_card", "cited_facts"],
        cutFirst: ["uncited_facts_and_proof", "slot_catalogue", "revision_request"],
        splitBy: null
      },
      critic: {
        neverCut: ["draft", "claim_ledger", "evidence_card", "rulebook"],
        cutFirst: ["brand_guide_example_emails"],
        splitBy: null
      }
    };
    for (const agent of AGENTS) {
      const spec = AGENT_DEFINITIONS[agent].contextSpec;
      expect([...spec.neverCut].sort(), agent).toEqual([...expected[agent].neverCut].sort());
      expect(spec.cutFirst, agent).toEqual(expected[agent].cutFirst);
      expect(spec.splitBy, agent).toBe(expected[agent].splitBy);
      expect(spec.elseAction.length, agent).toBeGreaterThan(0);
    }
  });

  it("only the Orchestrator refuses untrusted text (dual-LLM)", () => {
    for (const agent of AGENTS) {
      expect(AGENT_DEFINITIONS[agent].contextSpec.untrustedAllowed, agent).toBe(agent !== "conversion_orchestrator");
    }
  });

  it("sources every context section from a granted read tool or the assembler", () => {
    for (const agent of AGENTS) {
      for (const section of AGENT_DEFINITIONS[agent].contextSpec.sections) {
        if (section.source === "assembler") continue;
        expect(TOOL_SPECS[section.source].kind, `${agent}/${section.name}`).toBe("read");
        expect(AGENT_TOOL_GRANTS[agent].reads as readonly string[], `${agent}/${section.name}`).toContain(section.source);
      }
    }
  });
});

describe("AgentDefinitionSchema rejects inconsistent tuples", () => {
  const base = AGENT_DEFINITIONS.conversion_analyst;
  const clone = (): AgentDefinition => structuredClone(base);
  const reject = (def: unknown, message: string) => {
    const result = AgentDefinitionSchema.safeParse(def);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.success ? null : result.error.issues)).toContain(message);
  };

  it("a wrong DB role", () => reject({ ...clone(), dbRole: "agent_brain" }, "uses role agent_analyst"));

  it("grants that differ from the domain table", () => {
    const def = clone();
    def.grants.writes = [...def.grants.writes, "submit_verdict"];
    reject(def, "grants must equal AGENT_TOOL_GRANTS");
  });

  it("a context section read through a tool the agent is not granted", () => {
    const def = clone();
    def.contextSpec.sections[1] = { ...def.contextSpec.sections[1]!, source: "get_draft" };
    reject(def, "not a read tool granted");
  });

  it("a prompt id of another agent", () => reject({ ...clone(), promptIds: ["analyst.explain", "brain.section_builder"] }, "does not belong"));

  it("a missing pinned effort", () => {
    const def = clone();
    delete (def.effort as Record<string, unknown>)["analyst.merge"];
    reject(def, "missing pinned effort");
  });

  it("a never-cut section that has a cut order", () => {
    const def = clone();
    def.contextSpec.sections[0] = { ...def.contextSpec.sections[0]!, cutOrder: 5 };
    reject(def, "never-cut section");
  });

  it("a cuttable section without a cut order", () => {
    const def = clone();
    def.contextSpec.sections[2] = { ...def.contextSpec.sections[2]!, cutOrder: null };
    reject(def, "needs a cutOrder");
  });

  it("a cutFirst list that disagrees with the cut orders", () => {
    const def = clone();
    def.contextSpec.cutFirst = [];
    reject(def, "cutFirst must list");
  });

  it("an unknown extra key", () => reject({ ...clone(), model: "claude-x" }, "Unrecognized key"));
});

describe("ten writer prompts", () => {
  it("cover exactly the writer prompts that have an output schema", () => {
    expect(WRITER_PROMPT_DEFINITIONS.map((def) => def.id).sort()).toEqual([...WRITER_PROMPT_IDS].sort());
    expect(WRITER_PROMPT_DEFINITIONS).toHaveLength(10);
  });

  it("are all active with real text (A3: Brain and Analyst v1.1.0; A4: Orchestrator, Follow-up, Messenger v1.0.0)", () => {
    const a3 = ["brain.section_builder", "analyst.explain", "analyst.merge"];
    for (const def of WRITER_PROMPT_DEFINITIONS) {
      expect(def.outputSchemaRef, def.id).toBe(def.id);
      expect(PromptDefinitionSchema.safeParse(def).success, def.id).toBe(true);
      expect(def.status, def.id).toBe("active");
      expect(def.version, def.id).toBe(
        a3.includes(def.id) || def.id.startsWith("orchestrator.") || def.id === "followup.reply"
          ? "1.1.0"
          : def.id === "messenger.free_line"
            ? "1.1.0"
            : def.id.startsWith("messenger.")
            ? "1.0.1"
            : "1.0.0"
      );
      expect(def.systemBlocks.some((block) => block.text.includes(PLACEHOLDER_PROMPT_TEXT)), def.id).toBe(false);
    }
  });

  it("keeps each superseded placeholder as a registered draft so pinned refs resolve", () => {
    expect(SUPERSEDED_PROMPT_DEFINITIONS.map((def) => `${def.id}@${def.version}`).sort()).toEqual([
      "analyst.explain@0.1.0",
      "analyst.explain@1.0.0",
      "analyst.merge@0.1.0",
      "analyst.merge@1.0.0",
      "brain.section_builder@0.1.0",
      "brain.section_builder@1.0.0",
      "followup.plan@0.1.0",
      "followup.reply@0.1.0",
      "followup.reply@1.0.0",
      "messenger.free_line@0.1.0",
      "messenger.free_line@1.0.1",
      "messenger.template@0.1.0",
      "orchestrator.decide@0.1.0",
      "orchestrator.decide@1.0.0",
      "orchestrator.lesson@0.1.0",
      "orchestrator.lesson@1.0.0",
      "orchestrator.shortlist@0.1.0",
      "orchestrator.shortlist@1.0.0"
    ]);
    for (const def of SUPERSEDED_PROMPT_DEFINITIONS.filter((candidate) => candidate.version === "0.1.0")) {
      expect(def.status, def.id).toBe("draft");
      expect(def.systemBlocks.map((block) => block.text), def.id).toEqual([PLACEHOLDER_PROMPT_TEXT]);
    }
  });

  it("keeps each superseded v1.0.0 prompt active with real text, so the first live eval can be rerun pinned", () => {
    for (const def of SUPERSEDED_PROMPT_DEFINITIONS.filter((candidate) => candidate.version === "1.0.0")) {
      expect(def.status, def.id).toBe("active");
      expect(def.systemBlocks.some((block) => block.text.includes(PLACEHOLDER_PROMPT_TEXT)), def.id).toBe(false);
    }
  });

  it("only the Orchestrator's real-time prompts have a tool loop, capped at 8 calls", () => {
    for (const def of WRITER_PROMPT_DEFINITIONS) {
      if (def.toolLoop === null) continue;
      expect(["orchestrator.shortlist", "orchestrator.decide"], def.id).toContain(def.id);
      expect(def.toolLoop.maxCalls).toBeLessThanOrEqual(8);
      expect(def.toolLoop.allowedReads).toEqual([...AGENT_TOOL_GRANTS.conversion_orchestrator.reads]);
    }
  });
});

describe("PromptDefinitionSchema", () => {
  const base: PromptDefinition = WRITER_PROMPT_DEFINITIONS[0] as PromptDefinition;
  const reject = (def: unknown, message: string) => {
    const result = PromptDefinitionSchema.safeParse(def);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.success ? null : result.error.issues)).toContain(message);
  };

  it("rejects a tool loop above 8 calls", () => {
    reject({ ...base, toolLoop: { allowedReads: ["get_lead"], maxCalls: 9 } }, "less than or equal to 8");
  });

  it("rejects a tool loop over a write tool", () => {
    reject({ ...base, toolLoop: { allowedReads: ["write_finding"], maxCalls: 2 } }, "not a read tool");
  });

  it("rejects system blocks out of layer order", () => {
    reject(
      {
        ...base,
        systemBlocks: [
          { id: "a", layer: "segment", text: "x", cache: false },
          { id: "b", layer: "global", text: "y", cache: false }
        ]
      },
      "global, workspace, segment, item order"
    );
  });

  it("rejects a cached item block and duplicate block ids", () => {
    reject({ ...base, systemBlocks: [{ id: "a", layer: "item", text: "x", cache: true }] }, "never cached");
    reject(
      {
        ...base,
        systemBlocks: [
          { id: "a", layer: "global", text: "x", cache: false },
          { id: "a", layer: "global", text: "y", cache: false }
        ]
      },
      "unique"
    );
  });

  it("rejects a bad semver, an unknown prompt id and an unknown status", () => {
    reject({ ...base, version: "1.0" }, "MAJOR.MINOR.PATCH");
    reject({ ...base, id: "nope.nothing" }, "unknown prompt id");
    reject({ ...base, status: "live" }, "Invalid enum value");
  });
});

describe("draft prompts are refused in live mode", () => {
  const draft = SUPERSEDED_PROMPT_DEFINITIONS.find((def) => def.status === "draft") as PromptDefinition;

  it("throws for draft and retired in live mode, allows draft when explicitly not live", () => {
    expect(() => assertRunnable(draft, { live: true })).toThrow(PromptNotRunnableError);
    expect(() => assertRunnable({ ...draft, status: "retired" }, { live: true })).toThrow(PromptNotRunnableError);
    expect(() => assertRunnable(draft, { live: false })).not.toThrow();
    expect(() => assertRunnable({ ...draft, status: "active" }, { live: true })).not.toThrow();
  });
});