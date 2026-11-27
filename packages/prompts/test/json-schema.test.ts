import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  STRUCTURED_OUTPUT_FORMATS,
  UnsupportedSchemaError,
  WRITER_OUTPUT_SPECS,
  WRITER_PROMPT_IDS,
  outputJsonSchema,
  structuredOutputJsonSchema,
  toStructuredOutputSchema,
  validateAgentOutput,
  zodToJsonSchema,
  type JsonSchema,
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
/** Every schema object in an exported schema, with its path (property names are not keywords). */
function schemaNodes(schema: JsonSchema, path = "$", out: Array<[string, JsonSchema]> = []): Array<[string, JsonSchema]> {
  out.push([path, schema]);
  for (const [key, child] of Object.entries(schema.properties ?? {})) schemaNodes(child, `${path}.${key}`, out);
  if (schema.items !== undefined) schemaNodes(schema.items, `${path}[]`, out);
  if (typeof schema.additionalProperties === "object") schemaNodes(schema.additionalProperties, `${path}{}`, out);
  (schema.anyOf ?? []).forEach((option, index) => schemaNodes(option, `${path}|${index}`, out));
  return out;
}

/** Keywords the API's structured-output schema accepts (docs "JSON Schema limitations"; same list as the worker stop-gap). */
const API_KEYWORDS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "enum",
  "const",
  "anyOf",
  "default",
  "format",
  "pattern"
]);

describe("toStructuredOutputSchema: keywords the structured-output API accepts", () => {
  it("drops length, numeric and maxItems bounds, caps minItems at one and keeps the shape", () => {
    const schema = z
      .object({
        name: z.string().min(2).max(9).regex(/^[a-z]+$/),
        count: z.number().int().min(0).max(5).multipleOf(1),
        tags: z.array(z.string().uuid()).min(2).max(4),
        maybe: z.array(z.string()).max(3).optional(),
        mode: z.enum(["a", "b"]).nullable()
      })
      .strict();
    expect(toStructuredOutputSchema(zodToJsonSchema(schema))).toEqual({
      type: "object",
      properties: {
        name: { type: "string", pattern: "^[a-z]+$" },
        count: { type: "integer" },
        tags: { type: "array", items: { type: "string", format: "uuid" }, minItems: 1 },
        maybe: { type: "array", items: { type: "string" } },
        mode: { anyOf: [{ type: "string", enum: ["a", "b"] }, { type: "null" }] }
      },
      required: ["name", "count", "tags", "mode"],
      additionalProperties: false
    });
  });

  it("keeps a property whose name is a dropped keyword, and does not mutate its input", () => {
    const full = zodToJsonSchema(z.object({ maxItems: z.number().max(3), minimum: z.string().max(2) }).strict());
    const before = JSON.stringify(full);
    expect(toStructuredOutputSchema(full).properties).toEqual({ maxItems: { type: "number" }, minimum: { type: "string" } });
    expect(JSON.stringify(full)).toBe(before);
  });

  it("drops an unsupported format and a pattern with lookaround, backreference or word boundary", () => {
    expect(toStructuredOutputSchema({ type: "string", format: "regex" })).toEqual({ type: "string" });
    for (const pattern of ["^(?=a)a$", "^(?!a).$", "^(a)\\1$", "\\bword\\b"]) {
      expect(toStructuredOutputSchema({ type: "string", pattern }), pattern).toEqual({ type: "string" });
    }
    expect(toStructuredOutputSchema({ type: "string", pattern: "^[0-9a-f]{64}$" })).toEqual({
      type: "string",
      pattern: "^[0-9a-f]{64}$"
    });
  });

  it("refuses additionalProperties other than false (a record cannot be expressed)", () => {
    expect(() => toStructuredOutputSchema(zodToJsonSchema(z.record(z.string(), z.number())))).toThrow(UnsupportedSchemaError);
  });

  it.each(WRITER_PROMPT_IDS.map((id) => [id] as const))("%s: only accepted keywords, minItems 0 or 1, objects closed", (id) => {
    const nodes = schemaNodes(structuredOutputJsonSchema(id));
    for (const [path, node] of nodes) {
      expect(Object.keys(node).filter((key) => !API_KEYWORDS.has(key)), path).toEqual([]);
      if (node.minItems !== undefined) expect([0, 1], path).toContain(node.minItems);
      if (node.type === "object") expect(node.additionalProperties, path).toBe(false);
      if (node.format !== undefined) expect(STRUCTURED_OUTPUT_FORMATS as readonly string[], path).toContain(node.format);
      if (node.anyOf !== undefined) expect(node.type, path).toBeUndefined();
    }
    expect(structuredOutputJsonSchema(id)).toEqual(toStructuredOutputSchema(outputJsonSchema(id)));
  });

  it("is idempotent", () => {
    for (const id of WRITER_PROMPT_IDS) {
      const once = structuredOutputJsonSchema(id);
      expect(toStructuredOutputSchema(once), id).toEqual(once);
    }
  });
});

describe("structured-output schema is looser; zod validation stays full", () => {
  const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const load = (path: string) =>
    JSON.parse(readFileSync(join(fixtureRoot, path), "utf8")) as {
      prompt_id: WriterPromptId;
      context: Parameters<typeof validateAgentOutput>[2];
      output: { proposals: unknown[] };
    };

  it("accepts every valid fixture", () => {
    for (const agent of ["brain", "analyst", "orchestrator", "followup", "messenger"]) {
      for (const name of readdirSync(join(fixtureRoot, agent)).filter((n) => n.startsWith("valid.") && n.endsWith(".json"))) {
        const body = load(join(agent, name));
        expect(validateJsonSchema(structuredOutputJsonSchema(body.prompt_id), body.output), `${agent}/${name}`).toEqual([]);
      }
    }
  });

  it("a bound only zod holds (fifty-one proposals) passes the API schema but fails validateAgentOutput", () => {
    const body = load("brain/valid.facts-and-trust-fact.json");
    const first = body.output.proposals[0];
    const tooMany = { proposals: Array.from({ length: 51 }, () => first) };
    expect(validateJsonSchema(structuredOutputJsonSchema("brain.section_builder"), tooMany)).toEqual([]);
    expect(validateJsonSchema(outputJsonSchema("brain.section_builder"), tooMany)).not.toEqual([]);
    expect(validateAgentOutput("brain.section_builder", tooMany, body.context).ok).toBe(false);
    expect(validateAgentOutput("brain.section_builder", body.output, body.context).ok).toBe(true);
  });
});
