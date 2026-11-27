import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  UnsupportedSchemaError,
  WRITER_OUTPUT_SPECS,
  WRITER_PROMPT_IDS,
  outputJsonSchema,
  zodToJsonSchema,
  type WriterPromptId
} from "../src/index.js";
import { validateJsonSchema } from "./helpers/validate-json-schema.js";

describe("zodToJsonSchema: supported features", () => {
  it("exports a strict object with required and optional members", () => {
    const schema = z.object({ a: z.string(), b: z.number().optional() }).strict();
    expect(zodToJsonSchema(schema)).toEqual({
      type: "object",
      properties: { a: { type: "string" }, b: { type: "number" } },
      required: ["a"],
      additionalProperties: false
    });
  });

  it("exports string min, max and regex", () => {
    expect(zodToJsonSchema(z.string().min(2).max(9).regex(/^[a-z]+$/))).toEqual({
      type: "string",
      minLength: 2,
      maxLength: 9,
      pattern: "^[a-z]+$"
    });
  });

  it("exports integers, bounds, enums and literals", () => {
    expect(zodToJsonSchema(z.number().int().min(0).max(5))).toEqual({ type: "integer", minimum: 0, maximum: 5 });
    expect(zodToJsonSchema(z.enum(["x", "y"]))).toEqual({ type: "string", enum: ["x", "y"] });
    expect(zodToJsonSchema(z.literal("k"))).toEqual({ const: "k" });
  });

  it("exports array bounds, nullable, unions and discriminated unions", () => {
    expect(zodToJsonSchema(z.array(z.string()).min(1).max(3))).toEqual({
      type: "array",
      items: { type: "string" },
      minItems: 1,
      maxItems: 3
    });
    expect(zodToJsonSchema(z.string().nullable())).toEqual({ anyOf: [{ type: "string" }, { type: "null" }] });
    expect(zodToJsonSchema(z.union([z.string(), z.number()]))).toEqual({
      anyOf: [{ type: "string" }, { type: "number" }]
    });
    const du = z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("a") }).strict(),
      z.object({ kind: z.literal("b"), n: z.number() }).strict()
    ]);
    const exported = zodToJsonSchema(du);
    expect(exported.anyOf).toHaveLength(2);
    expect(validateJsonSchema(exported, { kind: "b", n: 1 })).toEqual([]);
    expect(validateJsonSchema(exported, { kind: "b" })).not.toEqual([]);
  });

  it("looks through brands and refinements", () => {
    expect(zodToJsonSchema(z.string().uuid().brand<"X">())).toEqual({ type: "string", format: "uuid" });
    expect(zodToJsonSchema(z.string().refine((s) => s.length > 0))).toEqual({ type: "string" });
  });
});

describe("zodToJsonSchema: unsupported features throw", () => {
  const cases: Array<[string, z.ZodTypeAny]> = [
    ["non-strict object", z.object({ a: z.string() })],
    ["passthrough object", z.object({ a: z.string() }).passthrough()],
    ["transform", z.string().transform((s) => s.length)],
    ["any", z.any()],
    ["date", z.date()],
    ["bigint", z.bigint()],
    ["tuple", z.tuple([z.string()])],
    ["intersection", z.intersection(z.object({}).strict(), z.object({}).strict())],
    ["exclusive number bound", z.number().gt(1)],
    ["toLowerCase string", z.string().toLowerCase()]
  ];
  it.each(cases)("%s", (_label, schema) => {
    expect(() => zodToJsonSchema(schema)).toThrow(UnsupportedSchemaError);
  });

  it("names the path of the offending member", () => {
    const schema = z.object({ outer: z.object({ inner: z.any() }).strict() }).strict();
    expect(() => zodToJsonSchema(schema)).toThrow(/outer\.inner/);
  });
});

describe("every registered writer output schema converts", () => {
  it.each(WRITER_PROMPT_IDS.map((id) => [id] as const))("%s", (id) => {
    const exported = outputJsonSchema(id);
    expect(exported.type).toBe("object");
    expect(exported.additionalProperties).toBe(false);
    expect(Object.keys(WRITER_OUTPUT_SPECS)).toContain(id);
  });

  it("exports a deterministic schema", () => {
    for (const id of WRITER_PROMPT_IDS) {
      expect(JSON.stringify(outputJsonSchema(id))).toBe(JSON.stringify(outputJsonSchema(id)));
    }
  });
});

describe("exported schemas accept the valid fixtures", () => {
  const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const fixtures = ["brain", "analyst", "orchestrator", "followup", "messenger"].flatMap((agent) =>
    readdirSync(join(fixtureRoot, agent))
      .filter((name) => name.startsWith("valid.") && name.endsWith(".json"))
      .map((name) => {
        const body = JSON.parse(readFileSync(join(fixtureRoot, agent, name), "utf8")) as {
          prompt_id: WriterPromptId;
          output: unknown;
        };
        return [`${agent}/${name}`, body] as const;
      })
  );

  it.each(fixtures)("%s", (_label, body) => {
    expect(validateJsonSchema(outputJsonSchema(body.prompt_id), body.output)).toEqual([]);
  });

  it("rejects a forbidden extra key structurally", () => {
    const schema = outputJsonSchema("orchestrator.shortlist");
    expect(
      validateJsonSchema(schema, { shortlisted_finding_ids: [], grounds: "x", recipient: "a" }).some((e) =>
        e.includes("additional property")
      )
    ).toBe(true);
  });
});