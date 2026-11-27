import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import * as main from "../src/index.js";
import { FakeLlm } from "../src/testing/fake.js";
import { makeRequest } from "./helpers.js";

describe("FakeLlm (testing entry only)", () => {
  it("serves scripted replies labelled as fake and simulated, at zero cost", async () => {
    const fake = new FakeLlm([{ json: { ok: 1 } }, { kind: "cut_off" }, { refusal: true }]);
    const first = await fake.complete(makeRequest({ outputJsonSchema: { type: "object" } }));
    expect(first.ok && first.value).toMatchObject({
      origin: "fake",
      evidenceMode: "simulated",
      costUsdEstimate: 0,
      modelId: "fake:mid",
      parsedJson: { ok: 1 }
    });
    const second = await fake.complete(makeRequest());
    expect(second.ok && second.value).toMatchObject({ kind: "cut_off", stopReason: "max_tokens" });
    const third = await fake.complete(makeRequest());
    expect(!third.ok && third.error.code).toBe("E_REFUSAL");
    const exhausted = await fake.complete(makeRequest());
    expect(!exhausted.ok && exhausted.error.what_failed).toBe("FakeLlm script exhausted");
    expect(fake.calls).toHaveLength(4);
  });

  it("is not exported from the main entry and is exposed through the ./testing subpath", async () => {
    expect(Object.keys(main)).not.toContain("FakeLlm");
    const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as {
      exports: Record<string, { default: string }>;
    };
    expect(manifest.exports["./testing"]?.default).toBe("./dist/testing/fake.js");
  });
});
