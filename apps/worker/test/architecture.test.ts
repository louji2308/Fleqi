import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Architecture rules for the agent runtime (agent-build-plan 6, 11; INV-13,
 * CF-02, TT 5.1 r5): no run-start or agent-invocation capability, no model
 * names, no forced tool choice, imports limited to the permitted packages,
 * test doubles and contract kit outside the main export.
 */

const root = fileURLToPath(new URL("../src/agents", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });
}

const sources = files(root).map((path) => ({
  path: relative(root, path).split(sep).join("/"),
  text: readFileSync(path, "utf8")
}));

const imports = (text: string) => Array.from(text.matchAll(/(?:import|export)[^"']*?from\s+["']([^"']+)["']/g), (m) => m[1] as string);

const PERMITTED = new Set(["@fleqi/domain", "@fleqi/llm", "@fleqi/prompts", "@fleqi/critic-prompts", "@fleqi/policy", "zod"]);

describe("agent runtime architecture", () => {
  it("scans every source file", () => {
    expect(sources.length).toBeGreaterThan(10);
    expect(sources.some((s) => s.path === "runtime/runAgent.ts")).toBe(true);
  });

  it("imports only domain, llm, prompts, critic prompts, policy, zod and relative modules", () => {
    for (const { path, text } of sources) {
      for (const spec of imports(text)) {
        if (spec.startsWith("./") || spec.startsWith("../")) continue;
        if (spec === "vitest" && path.startsWith("contract-kit/")) continue;
        expect(PERMITTED.has(spec), `${path} imports ${spec}`).toBe(true);
      }
    }
  });

  it("never imports a workflow client, a run-start API or the FakeLlm test entry", () => {
    for (const { path, text } of sources) {
      for (const spec of imports(text)) {
        expect(/workflow|temporal|@fleqi\/api|\/testing$/i.test(spec), `${path} imports ${spec}`).toBe(false);
      }
    }
  });

  it("declares no function or export that starts a run or calls an agent (INV-13, ND-03)", () => {
    const forbidden = /\b(start[A-Za-z0-9_]*Run|invokeAgent|callAgent)\b/;
    for (const { path, text } of sources) expect(forbidden.test(text), path).toBe(false);
  });

  it("names no model; aliases only (CF-02)", () => {
    const modelName = /\b(claude|opus|sonnet|haiku|gpt-?\d|gemini|titan|mistral|llama)\b/i;
    for (const { path, text } of sources) expect(modelName.test(text), path).toBe(false);
  });

  it("never sets a tool choice (forced tool choice is refused on the strong models)", () => {
    for (const { path, text } of sources) expect(text.includes("tool_choice"), path).toBe(false);
  });

  it("keeps test doubles and the contract kit out of the main export and labels the doubles", () => {
    const index = sources.find((s) => s.path === "index.ts")?.text ?? "";
    expect(imports(index).some((spec) => spec.includes("testing") || spec.includes("contract-kit"))).toBe(false);
    const testing = sources.find((s) => s.path === "testing/index.ts")?.text ?? "";
    expect(testing).toContain("TEST-ONLY");
    const doubles = Array.from(testing.matchAll(/export class (\w+)/g), (m) => m[1]);
    expect(doubles.length).toBeGreaterThan(5);
    expect((testing.match(/readonly testOnly = true/g) ?? []).length).toBe(doubles.length);
    for (const { path, text } of sources) {
      if (path.startsWith("testing/") || path.startsWith("contract-kit/")) continue;
      expect(/from\s+["'][^"']*testing[^"']*["']/.test(text), path).toBe(false);
    }
  });
});
