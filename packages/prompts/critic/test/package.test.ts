import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "../src/index.js";

describe("package", () => {
  it("exposes its name", () => {
    expect(PACKAGE_NAME).toBe("@fleqi/critic-prompts");
  });
});
