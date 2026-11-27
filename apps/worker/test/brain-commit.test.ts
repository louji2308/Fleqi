import { describe, expect, it } from "vitest";
import { commitBrainVersion, type BuilderRunSummary } from "../src/agents/index.js";
import { InMemoryToolGateway } from "../src/agents/testing/index.js";
import { hex, u } from "./helpers.js";

const builders = (statuses: string[]): BuilderRunSummary[] =>
  statuses.map((status, i) => ({ run_id: u(1000 + i), status, stop_reason: status === "completed" ? "completed" : "refusal" }));

describe("commitBrainVersion (INV-21: barrier then one committer)", () => {
  it("commits once all five builders completed", async () => {
    const gateway = new InMemoryToolGateway();
    const result = await commitBrainVersion(
      { token: gateway.mint({ agent: "buyer_brain" }), builders: builders(Array(5).fill("completed")), inputsHash: hex("d") },
      { gateway }
    );
    expect(result.ok && result.value.committed).toBe(true);
    expect(gateway.writesFor("commit_version")).toHaveLength(1);
  });

  it("does not commit when one builder failed; the prior version stands", async () => {
    const gateway = new InMemoryToolGateway();
    const result = await commitBrainVersion(
      {
        token: gateway.mint({ agent: "buyer_brain" }),
        builders: builders(["completed", "completed", "failed", "completed", "completed"]),
        inputsHash: hex("d")
      },
      { gateway }
    );
    expect(result.ok && result.value.committed).toBe(false);
    expect(gateway.calls).toHaveLength(0);
  });

  it("does not commit with fewer than five or duplicate builder runs", async () => {
    const gateway = new InMemoryToolGateway();
    const token = gateway.mint({ agent: "buyer_brain" });
    const four = await commitBrainVersion({ token, builders: builders(Array(4).fill("completed")), inputsHash: hex("d") }, { gateway });
    expect(four.ok && four.value.committed).toBe(false);
    const dup = builders(Array(5).fill("completed")).map((b) => ({ ...b, run_id: u(1000) }));
    const duplicate = await commitBrainVersion({ token, builders: dup, inputsHash: hex("d") }, { gateway });
    expect(duplicate.ok && duplicate.value.committed).toBe(false);
    expect(gateway.calls).toHaveLength(0);
  });

  it("refuses a token of another agent", async () => {
    const gateway = new InMemoryToolGateway();
    const result = await commitBrainVersion(
      { token: gateway.mint({ agent: "critic" }), builders: builders(Array(5).fill("completed")), inputsHash: hex("d") },
      { gateway }
    );
    expect(result.ok).toBe(false);
  });
});
