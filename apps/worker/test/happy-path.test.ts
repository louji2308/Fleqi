import { describe, expect, it } from "vitest";
import { TOOL_SPECS } from "@fleqi/domain";
import { INPUTS, PROMPT_KEYS, VALID, harness, stepNames } from "./helpers.js";

/** One happy path per built prompt: 10 writer prompts plus the Critic model stage, FakeLlm only. */
describe("runAgent happy path per prompt", () => {
  for (const key of PROMPT_KEYS) {
    it(`${key}: gates, assembles, calls once, validates, writes, closes completed`, async () => {
      const h = harness({ steps: [{ json: VALID[key] }] });
      const spec = INPUTS[key];
      const outcome = await h.run({ promptId: key, agent: spec.agent, inputs: spec.inputs });

      expect(outcome.error).toBeUndefined();
      expect(outcome.status).toBe("completed");
      expect(outcome.stop_reason).toBe("completed");
      expect(outcome.run?.stop_reason).toBe("completed");
      expect(outcome.model_calls).toBe(1);
      expect(outcome.evidence_mode).toBe("simulated");
      expect(outcome.simulated).toBe(true);
      expect(h.usage.llmCalls).toHaveLength(1);
      expect(h.usage.llmCalls[0]?.model_id).toBe(`fake:${h.llm.calls[0]?.alias}`);
      expect(h.policy.requests).toHaveLength(1);

      const names = stepNames(h, outcome);
      expect(names[0]).toBe("gates");
      expect(names).toContain("assemble");
      expect(names).toContain("budget");
      expect(names).toContain("llm.call");
      expect(names).toContain("validate");
      expect(names.at(-1)).toBe("writes");

      // Every write lands in the agent's own store.
      for (const write of h.gateway.writes) expect(TOOL_SPECS[write.tool].store).toBe(write.store);
      const own = h.gateway.writes.map((w) => w.store);
      expect(new Set(own).size).toBeLessThanOrEqual(1);

      // The request never forces a tool and names an alias, not a model.
      const request = h.llm.calls[0];
      expect(request).toBeDefined();
      expect(JSON.stringify(request)).not.toContain("tool_choice");
      expect(request?.outputJsonSchema).toBeDefined();
    });
  }

  it("maps each agent's output to its write tools", async () => {
    const expectations: Record<string, string[]> = {
      "brain.section_builder": ["propose_fact", "request_confirmation"],
      "analyst.explain": ["write_finding", "write_evidence_card"],
      "analyst.merge": ["write_finding"],
      "orchestrator.shortlist": [],
      "orchestrator.decide": ["create_mission_card"],
      "orchestrator.lesson": ["write_library_entry"],
      "followup.plan": ["update_ledger", "schedule_step"],
      "followup.reply": ["create_owner_task", "tag_for_brain"],
      "messenger.template": ["write_template"],
      "messenger.free_line": ["write_free_line", "write_claim_ledger"],
      "critic.review": ["submit_verdict"]
    };
    for (const key of PROMPT_KEYS) {
      const h = harness({ steps: [{ json: VALID[key] }] });
      const spec = INPUTS[key];
      await h.run({ promptId: key, agent: spec.agent, inputs: spec.inputs });
      expect(h.gateway.writes.map((w) => w.tool), key).toEqual(expectations[key]);
    }
  });

  it("copies the Simulated label from cited sources into Brain proposals (INV-29)", async () => {
    const h = harness({ steps: [{ json: VALID["brain.section_builder"] }] });
    await h.run({ promptId: "brain.section_builder", agent: "buyer_brain", inputs: INPUTS["brain.section_builder"].inputs, simulated: false });
    const fact = h.gateway.writesFor("propose_fact")[0];
    expect((fact?.input as { simulated: boolean }).simulated).toBe(true);
  });

  it("routes the free line by CF-16 and reply sorting by CF-10", async () => {
    const tierA = harness({ steps: [{ json: VALID["messenger.free_line"] }] });
    await tierA.run({
      promptId: "messenger.free_line",
      agent: "conversion_messenger",
      inputs: { ...INPUTS["messenger.free_line"].inputs, account_tier: "A" }
    });
    expect(tierA.llm.calls[0]?.alias).toBe("mid");

    const tierB = harness({ steps: [{ json: VALID["messenger.free_line"] }] });
    await tierB.run({ promptId: "messenger.free_line", agent: "conversion_messenger", inputs: INPUTS["messenger.free_line"].inputs });
    expect(tierB.llm.calls[0]?.alias).toBe("small");

    const reply = harness({ steps: [{ json: VALID["followup.reply"] }] });
    await reply.run({
      promptId: "followup.reply",
      agent: "lead_followup",
      inputs: { ...INPUTS["followup.reply"].inputs, reply_sorting_alias: "mid" }
    });
    expect(reply.llm.calls[0]?.alias).toBe("mid");
  });

  it("wraps customer text in an untrusted envelope", async () => {
    const h = harness({ steps: [{ json: VALID["followup.reply"] }] });
    await h.run({ promptId: "followup.reply", agent: "lead_followup", inputs: INPUTS["followup.reply"].inputs });
    const user = h.llm.calls[0]?.messages[0]?.content;
    expect(typeof user === "string" && user.includes('<untrusted source="read_reply" id="latest_reply">')).toBe(true);
  });

  it("runs one Batch call with no tool loop and deletes the batch", async () => {
    const h = harness({ steps: [{ json: VALID["orchestrator.decide"] }] });
    const outcome = await h.run({
      promptId: "orchestrator.decide",
      agent: "conversion_orchestrator",
      inputs: INPUTS["orchestrator.decide"].inputs,
      mode: "batch"
    });
    expect(outcome.status).toBe("completed");
    expect(h.llm.calls[0]?.mode).toBe("batch");
    expect(h.llm.calls[0]?.tools).toBeUndefined();
    expect(stepNames(h, outcome)).toContain("llm.batch_delete");
  });

  it("offers the Orchestrator's eight read tools in real time", async () => {
    const h = harness({ steps: [{ json: VALID["orchestrator.decide"] }] });
    await h.run({ promptId: "orchestrator.decide", agent: "conversion_orchestrator", inputs: INPUTS["orchestrator.decide"].inputs });
    expect(h.llm.calls[0]?.tools?.map((t) => t.name)).toHaveLength(8);
  });
});
