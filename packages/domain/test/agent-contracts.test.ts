import { describe, expect, it } from "vitest";
import {
  AGENT_OWN_STORE,
  AGENT_TOOL_GRANTS,
  AgentNameSchema,
  BrainSectionSchema,
  ConversionStateSchema,
  DiagnosticIdSchema,
  ErrorCodeSchema,
  FORBIDDEN_TOOL_INPUT_KEYS,
  FROZEN_TOOL_COUNT,
  FROZEN_TOOL_GRANT_COUNT,
  GrantedToolNameSchema,
  LeadTierSchema,
  MissionTypeSchema,
  NUMBER_SLOT_PATTERN,
  PromptRefSchema,
  ReplyCategorySchema,
  SlotBindingSchema,
  TOOL_NAMES,
  TOOL_SPECS,
  VerdictRecordSchema,
  VerdictSubmissionSchema,
  collectSchemaKeys,
  containsUnslottedDigit,
  extractNumberSlots,
  validateContract,
  type AgentName,
  type GrantedToolName
} from "../src/index.js";
import { z } from "zod";

const agents = AgentNameSchema.options;

const WRITE_COUNTS: Record<AgentName, [number, number]> = {
  buyer_brain: [1, 5],
  conversion_analyst: [1, 5],
  conversion_orchestrator: [8, 3],
  lead_followup: [4, 5],
  conversion_messenger: [3, 6],
  critic: [4, 1]
};

const GRANT_COUNTS: Record<AgentName, number> = {
  buyer_brain: 6,
  conversion_analyst: 6,
  conversion_orchestrator: 11,
  lead_followup: 9,
  conversion_messenger: 9,
  critic: 5
};

function grantsOf(agent: AgentName): GrantedToolName[] {
  return [...AGENT_TOOL_GRANTS[agent].reads, ...AGENT_TOOL_GRANTS[agent].writes];
}

describe("tool names and grants (ARCH A4.3, A16.6)", () => {
  it("has exactly 44 unique tool names matching the frozen count", () => {
    expect(TOOL_NAMES).toHaveLength(44);
    expect(new Set(TOOL_NAMES).size).toBe(44);
    expect(FROZEN_TOOL_COUNT).toBe(TOOL_NAMES.length);
    expect(GrantedToolNameSchema.options).toEqual([...TOOL_NAMES]);
  });

  it("has exactly 46 grants and the per-agent counts from ARCH A4.3", () => {
    const all = agents.flatMap((agent) => grantsOf(agent));
    expect(all).toHaveLength(46);
    expect(FROZEN_TOOL_GRANT_COUNT).toBe(all.length);
    for (const agent of agents) {
      expect(grantsOf(agent), agent).toHaveLength(GRANT_COUNTS[agent]);
      expect(AGENT_TOOL_GRANTS[agent].reads, `${agent} reads`).toHaveLength(WRITE_COUNTS[agent][0]);
      expect(AGENT_TOOL_GRANTS[agent].writes, `${agent} writes`).toHaveLength(WRITE_COUNTS[agent][1]);
      expect(new Set(grantsOf(agent)).size, `${agent} grants unique`).toBe(grantsOf(agent).length);
    }
  });

  it("grants every tool name at least once, and only get_offer_menu and get_evidence_card twice", () => {
    const counts = new Map<string, number>();
    for (const agent of agents) {
      for (const tool of grantsOf(agent)) counts.set(tool, (counts.get(tool) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([...TOOL_NAMES].sort());
    const shared = [...counts.entries()].filter(([, n]) => n > 1);
    expect(shared.map(([name]) => name).sort()).toEqual(["get_evidence_card", "get_offer_menu"]);
    for (const [, n] of shared) expect(n).toBe(2);
  });

  it("matches the ARCH A4.3 cards name for name", () => {
    expect(AGENT_TOOL_GRANTS).toEqual({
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
    });
  });

  it("closes F4: every agent has exactly one own store", () => {
    expect(AGENT_OWN_STORE).toEqual({
      buyer_brain: "brain",
      conversion_analyst: "diagnostics",
      conversion_orchestrator: "missions_library",
      lead_followup: "ledger",
      conversion_messenger: "templates_drafts",
      critic: "verdict"
    });
    expect(Object.keys(AGENT_OWN_STORE).sort()).toEqual([...agents].sort());
  });
});

describe("tool specs", () => {
  it("has a spec for every tool name, keyed by its own name", () => {
    expect(Object.keys(TOOL_SPECS).sort()).toEqual([...TOOL_NAMES].sort());
    for (const name of TOOL_NAMES) {
      expect(TOOL_SPECS[name].name).toBe(name);
      expect(TOOL_SPECS[name].input).toBeInstanceOf(z.ZodType);
      expect(TOOL_SPECS[name].output).toBeInstanceOf(z.ZodType);
    }
  });

  it("marks reads and writes consistently with the grants", () => {
    for (const agent of agents) {
      for (const name of AGENT_TOOL_GRANTS[agent].reads) expect(TOOL_SPECS[name].kind, name).toBe("read");
      for (const name of AGENT_TOOL_GRANTS[agent].writes) expect(TOOL_SPECS[name].kind, name).toBe("write");
    }
  });

  it("writes only to the granted agent's own store (INV-02, F4)", () => {
    for (const agent of agents) {
      for (const name of AGENT_TOOL_GRANTS[agent].writes) {
        expect(TOOL_SPECS[name].store, `${agent}/${name}`).toBe(AGENT_OWN_STORE[agent]);
      }
    }
  });

  it("never names an agent, run start or invocation (ND-03, INV-13)", () => {
    const banned = /(start|invoke|call|spawn).*(run|agent)|agent/;
    for (const name of TOOL_NAMES) expect(name, name).not.toMatch(banned);
    for (const name of TOOL_NAMES) {
      const keys = [...collectSchemaKeys(TOOL_SPECS[name].input)];
      for (const key of keys) expect(key, `${name} input key`).not.toMatch(banned);
    }
  });

  it("carries no forbidden key anywhere in any input schema (INV-23)", () => {
    expect(FORBIDDEN_TOOL_INPUT_KEYS).toEqual([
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
    ]);
    for (const name of TOOL_NAMES) {
      const keys = collectSchemaKeys(TOOL_SPECS[name].input);
      for (const forbidden of FORBIDDEN_TOOL_INPUT_KEYS) {
        expect(keys.includes(forbidden), `${name} input has ${forbidden}`).toBe(false);
      }
    }
  });

  it("the key walker really descends: nested, array, union, effects, optional", () => {
    const inner = z.object({ recipient: z.string() }).strict();
    const schema = z
      .object({
        a: z.array(inner).optional(),
        b: z.union([z.object({ x: z.string() }), z.object({ y: z.string() })]),
        c: z.discriminatedUnion("k", [z.object({ k: z.literal("p"), deep: z.string() })]),
        d: z.object({ e: z.string() }).superRefine(() => undefined).nullable()
      })
      .strict();
    const keys = collectSchemaKeys(schema);
    for (const expected of ["a", "b", "c", "d", "recipient", "x", "y", "k", "deep", "e"]) {
      expect(keys, expected).toContain(expected);
    }
  });

  it("create_mission_card carries no holdout share and no numeric forecast (CF-29, DL-107)", () => {
    const input = TOOL_SPECS.create_mission_card.input;
    const keys = collectSchemaKeys(input);
    expect(keys.filter((key) => /holdout/.test(key))).toEqual([]);
    expect(keys.filter((key) => /forecast/.test(key))).toEqual(["forecast_band_id"]);
    expect(keys.filter((key) => /(low|high|midpoint|lift|p0|mde)/.test(key))).toEqual([]);
    expect(keys).toContain("runs_planned");
  });

  it("schedule_step has no time field (Workflow Engine computes due times)", () => {
    const keys = collectSchemaKeys(TOOL_SPECS.schedule_step.input);
    expect([...keys].sort()).toEqual(["lead_id", "step_id"]);
    expect(keys.filter((key) => /(time|_at$|due|delay|when|date)/.test(key))).toEqual([]);
  });

  it("read list outputs are paged with total and next_cursor (ARCH A6.4)", () => {
    const paged: GrantedToolName[] = [
      "search_sources",
      "get_ranked_findings",
      "get_library",
      "get_lead",
      "get_facts"
    ];
    for (const name of paged) {
      const keys = collectSchemaKeys(TOOL_SPECS[name].output);
      for (const key of ["items", "total", "next_cursor"]) expect(keys, `${name} ${key}`).toContain(key);
      const input = collectSchemaKeys(TOOL_SPECS[name].input);
      expect(input, `${name} cursor`).toContain("cursor");
      expect(input, `${name} limit`).toContain("limit");
    }
  });

  it("totals tools expose totals only (no per-lead fields)", () => {
    for (const name of ["get_ledger_totals", "get_verdict_totals"] as const) {
      const keys = collectSchemaKeys(TOOL_SPECS[name].output);
      expect(keys.filter((key) => /(lead|account|email|reply)/.test(key)), name).toEqual([]);
    }
  });

  it("get_lead output has no email or address field (holdout-filtered by producer)", () => {
    const keys = collectSchemaKeys(TOOL_SPECS.get_lead.output);
    expect(keys.filter((key) => /(email|address|recipient|holdout)/.test(key))).toEqual([]);
  });
});

describe("tool input refinements", () => {
  const uuid = (n: number) => `018f4c1e-0000-7000-8000-${String(n).padStart(12, "0")}`;

  it("propose_fact requires trust_source_document_id for trust facts (INV-22)", () => {
    const base = {
      section: "trust_facts",
      kind: "trust_fact",
      statement: "Customer data is not used to train models.",
      citations: [{ source_document_id: uuid(10), chunk_id: uuid(11), quote_start: 0, quote_end: 40 }],
      from_third_party_text: false,
      simulated: true
    };
    const rejected = validateContract(TOOL_SPECS.propose_fact.input, base);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.issues?.map((i) => i.path)).toContain("trust_source_document_id");
    const accepted = validateContract(TOOL_SPECS.propose_fact.input, {
      ...base,
      trust_source_document_id: uuid(10)
    });
    expect(accepted.ok, JSON.stringify(accepted)).toBe(true);
  });

  it("write_template requires exactly one free_line block", () => {
    const fixed = { kind: "fixed", text: "A short note" };
    const free = { kind: "free_line" };
    const base = { play_id: "activation_nudge", step_id: "step_1", subject: "Next step" };
    const none = validateContract(TOOL_SPECS.write_template.input, { ...base, blocks: [fixed] });
    expect(none.ok).toBe(false);
    const two = validateContract(TOOL_SPECS.write_template.input, { ...base, blocks: [free, fixed, free] });
    expect(two.ok).toBe(false);
    const one = validateContract(TOOL_SPECS.write_template.input, {
      ...base,
      blocks: [fixed, { kind: "slot", slot_id: "first_step" }, free]
    });
    expect(one.ok, JSON.stringify(one)).toBe(true);
  });

  it("write_claim_ledger needs exactly one of fact_version_id and query_id per entry (INV-10)", () => {
    const q = "a".repeat(64);
    const make = (entry: Record<string, unknown>) => ({ draft_id: uuid(20), entries: [entry] });
    const neither = validateContract(TOOL_SPECS.write_claim_ledger.input, make({ claim_text: "x" }));
    const both = validateContract(
      TOOL_SPECS.write_claim_ledger.input,
      make({ claim_text: "x", fact_version_id: uuid(21), query_id: q })
    );
    const factOnly = validateContract(
      TOOL_SPECS.write_claim_ledger.input,
      make({ claim_text: "x", fact_version_id: uuid(21) })
    );
    const queryOnly = validateContract(TOOL_SPECS.write_claim_ledger.input, make({ claim_text: "x", query_id: q }));
    expect(neither.ok).toBe(false);
    expect(both.ok).toBe(false);
    expect(factOnly.ok).toBe(true);
    expect(queryOnly.ok).toBe(true);
  });

  it("commit_version needs exactly five builder runs", () => {
    const hash = "b".repeat(64);
    const runs = (n: number) => Array.from({ length: n }, (_, i) => uuid(30 + i));
    expect(
      validateContract(TOOL_SPECS.commit_version.input, { builder_run_ids: runs(4), inputs_hash: hash }).ok
    ).toBe(false);
    expect(
      validateContract(TOOL_SPECS.commit_version.input, { builder_run_ids: runs(5), inputs_hash: hash }).ok
    ).toBe(true);
  });

  it("create_mission_card plan is either runs_planned or directional_by_design", () => {
    const card = {
      type: "execute",
      finding_id: uuid(40),
      hypothesis: "Accounts that sign up but do not activate need one clear next step.",
      conversion_state: "activated_not_paying",
      play_id: "activation_nudge",
      offer_id: null,
      metric_id: "paid_conversion",
      segment_id: "signed_up_not_activated",
      forecast_band_id: "band_mid",
      skip_reason: null,
      grounds: { judgement: "Largest paid-rate gap among findings.", receipt_ids: [uuid(41)] }
    };
    const parse = (plan: unknown) => validateContract(TOOL_SPECS.create_mission_card.input, { ...card, plan });
    expect(parse({ runs_planned: 2 }).ok).toBe(true);
    expect(parse({ directional_by_design: true }).ok).toBe(true);
    expect(parse({ runs_planned: 0 }).ok).toBe(false);
    expect(parse({ directional_by_design: false }).ok).toBe(false);
    expect(parse({}).ok).toBe(false);
    expect(
      validateContract(TOOL_SPECS.create_mission_card.input, { ...card, plan: { runs_planned: 1 }, holdout_share: 0.2 })
        .ok
    ).toBe(false);
  });
});

describe("verdict contracts (INV-15)", () => {
  const submission = {
    draft_id: "018f4c1e-0000-7000-8000-000000000501",
    review_round: 1,
    decision: "revise",
    rule_id: "ai_claims_01",
    offending_span: { start: 4, end: 19 },
    reason: "The sentence claims a data use no confirmed trust fact supports."
  };
  const record = {
    ...submission,
    contract_version: "0.2.0",
    verdict_id: "018f4c1e-0000-7000-8000-000000000502",
    writer_alias: "small",
    writer_model_id: "claude-haiku-5-5",
    reviewer_alias: "critic",
    reviewer_model_id: "claude-sonnet-5-5",
    independence_level: "tier",
    prompt_ref: "critic.review@1.0.0",
    decided_at: "2026-11-27T09:00:00.000Z"
  };

  const issuePaths = (schema: z.ZodTypeAny, value: unknown): string[] => {
    const result = validateContract(schema, value);
    return result.ok ? [] : (result.error.issues?.map((issue) => issue.path) ?? []);
  };

  it("accepts revise and block with rule and span; pass with neither", () => {
    expect(validateContract(VerdictSubmissionSchema, submission).ok).toBe(true);
    expect(validateContract(VerdictSubmissionSchema, { ...submission, decision: "block" }).ok).toBe(true);
    expect(
      validateContract(VerdictSubmissionSchema, {
        ...submission,
        decision: "pass",
        rule_id: null,
        offending_span: null,
        reason: "All claims resolve."
      }).ok
    ).toBe(true);
  });

  it("rejects revise or block without a rule id or span", () => {
    expect(issuePaths(VerdictSubmissionSchema, { ...submission, rule_id: null })).toContain("rule_id");
    expect(issuePaths(VerdictSubmissionSchema, { ...submission, offending_span: null })).toContain("offending_span");
    expect(issuePaths(VerdictSubmissionSchema, { ...submission, decision: "block", rule_id: null })).toContain(
      "rule_id"
    );
  });

  it("rejects pass that carries a rule or span", () => {
    expect(issuePaths(VerdictSubmissionSchema, { ...submission, decision: "pass" })).toEqual(
      expect.arrayContaining(["rule_id", "offending_span"])
    );
  });

  it("rejects an empty or inverted span and a bad review round", () => {
    expect(
      issuePaths(VerdictSubmissionSchema, { ...submission, offending_span: { start: 5, end: 5 } })
    ).toContain("offending_span.end");
    expect(issuePaths(VerdictSubmissionSchema, { ...submission, review_round: 4 })).toContain("review_round");
    expect(issuePaths(VerdictSubmissionSchema, { ...submission, review_round: 0 })).toContain("review_round");
  });

  it("the model-facing submission rejects independence fields (handler-set only)", () => {
    for (const field of ["writer_alias", "writer_model_id", "reviewer_alias", "reviewer_model_id", "independence_level"]) {
      const keys = collectSchemaKeys(VerdictSubmissionSchema);
      expect(keys, field).not.toContain(field);
      expect(validateContract(VerdictSubmissionSchema, { ...submission, [field]: "tier" }).ok, field).toBe(false);
    }
    expect(TOOL_SPECS.submit_verdict.input).toBe(VerdictSubmissionSchema);
  });

  it("the stored record accepts a tiered writer/reviewer pair", () => {
    expect(validateContract(VerdictRecordSchema, record).ok).toBe(true);
    expect(
      validateContract(VerdictRecordSchema, {
        ...record,
        writer_alias: "mid",
        reviewer_alias: "critic-strong",
        reviewer_model_id: "claude-opus-5-5"
      }).ok
    ).toBe(true);
  });

  it("the stored record refuses a non-critic reviewer, a non-writer writer, family level and same-model review", () => {
    expect(issuePaths(VerdictRecordSchema, { ...record, reviewer_alias: "mid" })).toContain("reviewer_alias");
    expect(issuePaths(VerdictRecordSchema, { ...record, writer_alias: "strong" })).toContain("writer_alias");
    expect(issuePaths(VerdictRecordSchema, { ...record, writer_alias: "critic" })).toContain("writer_alias");
    expect(issuePaths(VerdictRecordSchema, { ...record, independence_level: "family" })).toContain(
      "independence_level"
    );
    expect(issuePaths(VerdictRecordSchema, { ...record, reviewer_model_id: "claude-haiku-5-5" })).toContain(
      "reviewer_model_id"
    );
  });
});

describe("number slots (INV-11, AD-25)", () => {
  it("exports the slot pattern", () => {
    expect(NUMBER_SLOT_PATTERN.source).toBe("\\{\\{n:([a-z0-9_]{1,64})\\}\\}");
    expect(NUMBER_SLOT_PATTERN.global).toBe(false);
  });

  it("extracts slot ids in order", () => {
    expect(extractNumberSlots("Hi {{n:a1}} there, {{n:rate_pct}} and {{n:a1}}")).toEqual(["a1", "rate_pct", "a1"]);
    expect(extractNumberSlots("no slots here")).toEqual([]);
    expect(extractNumberSlots("{{n:Bad}} {{n: x}} {{x:y}}")).toEqual([]);
  });

  it("is stable across repeated calls (no shared regex state)", () => {
    const text = "{{n:a}} {{n:b}}";
    expect(extractNumberSlots(text)).toEqual(["a", "b"]);
    expect(extractNumberSlots(text)).toEqual(["a", "b"]);
    expect(containsUnslottedDigit(text)).toBe(false);
    expect(containsUnslottedDigit(text)).toBe(false);
  });

  it("flags digits outside a slot and ignores digits inside one", () => {
    expect(containsUnslottedDigit("Hi {{n:a1}} there")).toBe(false);
    expect(containsUnslottedDigit("Pro costs 20")).toBe(true);
    expect(containsUnslottedDigit("Pro costs {{n:price}} per seat")).toBe(false);
    expect(containsUnslottedDigit("{{n:a1}} then 7")).toBe(true);
    expect(containsUnslottedDigit("Malformed {{n:A1}} token")).toBe(true);
    expect(containsUnslottedDigit("")).toBe(false);
    expect(containsUnslottedDigit("Arabic-Indic \u0662\u0660 digits")).toBe(true);
  });

  it("binds a slot to a query cell or a fact field", () => {
    const query = {
      slot_id: "rate_pct",
      source: { kind: "query_cell", query_id: "c".repeat(64), row: 0, column: "rate" }
    };
    const fact = {
      slot_id: "price",
      source: { kind: "fact_field", fact_version_id: "018f4c1e-0000-7000-8000-000000000601", field: "price" }
    };
    expect(validateContract(SlotBindingSchema, query).ok).toBe(true);
    expect(validateContract(SlotBindingSchema, fact).ok).toBe(true);
    expect(validateContract(SlotBindingSchema, { ...query, source: { ...query.source, row: -1 } }).ok).toBe(false);
    expect(validateContract(SlotBindingSchema, { ...query, source: { kind: "other" } }).ok).toBe(false);
  });
});

describe("agent enums and ids", () => {
  it("has the OF A7 catalogs", () => {
    expect(ReplyCategorySchema.options).toEqual([
      "hand_raise",
      "question",
      "objection",
      "not_now",
      "not_interested",
      "wrong_person",
      "out_of_office",
      "unsubscribe_request",
      "says_something_is_wrong"
    ]);
    expect(ConversionStateSchema.options).toEqual([
      "new",
      "activated_not_paying",
      "at_free_limit",
      "trial_ending",
      "gone_quiet"
    ]);
    expect(BrainSectionSchema.options).toEqual(["facts", "trust_facts", "proof", "objections", "company_settings"]);
    expect(MissionTypeSchema.options).toEqual(["execute", "advise", "instrument"]);
    expect(LeadTierSchema.options).toEqual(["A", "B", "C", "D"]);
  });

  it("accepts only C01 to C14 as diagnostic ids", () => {
    for (const ok of ["C01", "C09", "C10", "C14"]) expect(DiagnosticIdSchema.safeParse(ok).success, ok).toBe(true);
    for (const bad of ["C00", "C15", "c01", "C1", "D01", "C011"]) {
      expect(DiagnosticIdSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("adds the four ARCH Appendix D error codes", () => {
    for (const code of ["E_AI_BUDGET_EXHAUSTED", "E_PLAN_ENTITLEMENT", "E_RATE_LIMITED", "E_MATCH_RATE_LOW"]) {
      expect(ErrorCodeSchema.options, code).toContain(code);
    }
  });

  it("checks the prompt ref shape", () => {
    expect(PromptRefSchema.safeParse("brain.section_builder@1.0.0").success).toBe(true);
    expect(PromptRefSchema.safeParse("critic.review@10.2.30").success).toBe(true);
    expect(PromptRefSchema.safeParse("brain.section_builder@1.0").success).toBe(false);
    expect(PromptRefSchema.safeParse("Brain.review@1.0.0").success).toBe(false);
    expect(PromptRefSchema.safeParse("review@1.0.0").success).toBe(false);
  });
});
