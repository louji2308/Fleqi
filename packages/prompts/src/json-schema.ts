import { z } from "zod";
import { WRITER_OUTPUT_SPECS } from "./output-registry.js";
import type { WriterPromptId } from "./prompt-ids.js";

/**
 * Small internal zod to JSON Schema converter (no dependency).
 *
 * It exports the shape of an output schema for `output_config.format`. It
 * supports exactly the zod features the writer output schemas use and throws
 * on anything else, so a new feature fails a test rather than silently
 * weakening the schema. Refinements (`refine`, `superRefine`) cannot be
 * expressed and are dropped here: the runtime still runs the full zod schema
 * and the domain validators after the model answers (plan 8.1 step 5).
 * Objects must be `.strict()`; the exported schema forbids additional
 * properties.
 */

export type JsonSchema = {
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  enum?: Array<string | number | boolean | null>;
  const?: string | number | boolean | null;
  anyOf?: JsonSchema[];
  default?: unknown;
};

export class UnsupportedSchemaError extends Error {
  constructor(
    readonly schemaPath: string,
    reason: string
  ) {
    super(`cannot export JSON schema at ${schemaPath || "<root>"}: ${reason}`);
    this.name = "UnsupportedSchemaError";
  }
}

const KIND = z.ZodFirstPartyTypeKind;

function typeName(schema: z.ZodTypeAny): string {
  return (schema._def as { typeName: string }).typeName;
}

function convert(schema: z.ZodTypeAny, path: string): JsonSchema {
  const def = schema._def as Record<string, unknown>;
  const fail = (reason: string): never => {
    throw new UnsupportedSchemaError(path, reason);
  };

  switch (typeName(schema)) {
    case KIND.ZodString:
      return convertString(def as unknown as z.ZodStringDef, path);
    case KIND.ZodNumber:
      return convertNumber(def as unknown as z.ZodNumberDef, path);
    case KIND.ZodBoolean:
      return { type: "boolean" };
    case KIND.ZodNull:
      return { type: "null" };
    case KIND.ZodLiteral: {
      const value = (def as unknown as z.ZodLiteralDef).value;
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean" && value !== null) {
        return fail(`unsupported literal type ${typeof value}`);
      }
      return { const: value };
    }
    case KIND.ZodEnum:
      return { type: "string", enum: [...(def as unknown as z.ZodEnumDef).values] };
    case KIND.ZodArray: {
      const arrayDef = def as unknown as z.ZodArrayDef;
      const out: JsonSchema = { type: "array", items: convert(arrayDef.type, `${path}[]`) };
      if (arrayDef.minLength !== null) out.minItems = arrayDef.minLength.value;
      if (arrayDef.maxLength !== null) out.maxItems = arrayDef.maxLength.value;
      if (arrayDef.exactLength !== null) {
        out.minItems = arrayDef.exactLength.value;
        out.maxItems = arrayDef.exactLength.value;
      }
      return out;
    }
    case KIND.ZodObject:
      return convertObject(schema as z.AnyZodObject, path);
    case KIND.ZodRecord: {
      const recordDef = def as unknown as z.ZodRecordDef;
      if (typeName(recordDef.keyType) !== KIND.ZodString) return fail("record keys must be strings");
      return { type: "object", additionalProperties: convert(recordDef.valueType, `${path}{}`) };
    }
    case KIND.ZodNullable:
      return { anyOf: [convert((def as unknown as z.ZodNullableDef).innerType, path), { type: "null" }] };
    case KIND.ZodOptional:
      return convert((def as unknown as z.ZodOptionalDef).innerType, path);
    case KIND.ZodDefault: {
      const defaultDef = def as unknown as z.ZodDefaultDef;
      return { ...convert(defaultDef.innerType, path), default: defaultDef.defaultValue() };
    }
    case KIND.ZodBranded:
      return convert((def as unknown as z.ZodBrandedDef<z.ZodTypeAny>).type, path);
    case KIND.ZodReadonly:
      return convert((def as unknown as z.ZodReadonlyDef).innerType, path);
    case KIND.ZodEffects: {
      const effects = def as unknown as z.ZodEffectsDef;
      if (effects.effect.type !== "refinement") return fail(`${effects.effect.type} cannot be exported`);
      return convert(effects.schema, path);
    }
    case KIND.ZodUnion: {
      const options = (def as unknown as z.ZodUnionDef).options as readonly z.ZodTypeAny[];
      return { anyOf: options.map((option, index) => convert(option, `${path}|${index}`)) };
    }
    case KIND.ZodDiscriminatedUnion: {
      const options = [...(def as unknown as z.ZodDiscriminatedUnionDef<string>).options.values()] as z.ZodTypeAny[];
      return { anyOf: options.map((option, index) => convert(option, `${path}|${index}`)) };
    }
    default:
      return fail(`unsupported zod type ${typeName(schema)}`);
  }
}

function convertString(def: z.ZodStringDef, path: string): JsonSchema {
  const out: JsonSchema = { type: "string" };
  for (const check of def.checks) {
    switch (check.kind) {
      case "min":
        out.minLength = Math.max(out.minLength ?? 0, check.value);
        break;
      case "max":
        out.maxLength = Math.min(out.maxLength ?? Number.POSITIVE_INFINITY, check.value);
        break;
      case "length":
        out.minLength = check.value;
        out.maxLength = check.value;
        break;
      case "regex":
        if (out.pattern !== undefined) throw new UnsupportedSchemaError(path, "more than one regex on a string");
        out.pattern = check.regex.source;
        break;
      case "uuid":
        out.format = "uuid";
        break;
      case "email":
        out.format = "email";
        break;
      case "url":
        out.format = "uri";
        break;
      case "datetime":
        out.format = "date-time";
        break;
      case "trim":
        break;
      default:
        throw new UnsupportedSchemaError(path, `unsupported string check ${check.kind}`);
    }
  }
  return out;
}

function convertNumber(def: z.ZodNumberDef, path: string): JsonSchema {
  const out: JsonSchema = { type: "number" };
  for (const check of def.checks) {
    switch (check.kind) {
      case "int":
        out.type = "integer";
        break;
      case "min":
        if (!check.inclusive) throw new UnsupportedSchemaError(path, "exclusive minimum");
        out.minimum = check.value;
        break;
      case "max":
        if (!check.inclusive) throw new UnsupportedSchemaError(path, "exclusive maximum");
        out.maximum = check.value;
        break;
      case "multipleOf":
        out.multipleOf = check.value;
        break;
      case "finite":
        break;
      default:
        throw new UnsupportedSchemaError(path, `unsupported number check ${(check as { kind: string }).kind}`);
    }
  }
  return out;
}

function convertObject(schema: z.AnyZodObject, path: string): JsonSchema {
  const def = schema._def as z.ZodObjectDef;
  if (def.unknownKeys !== "strict" || !(def.catchall instanceof z.ZodNever)) {
    throw new UnsupportedSchemaError(path, "object must be .strict()");
  }
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const [key, value] of Object.entries(def.shape() as Record<string, z.ZodTypeAny>)) {
    properties[key] = convert(value, path === "" ? key : `${path}.${key}`);
    if (!value.isOptional()) required.push(key);
  }
  const out: JsonSchema = { type: "object", properties, additionalProperties: false };
  if (required.length > 0) out.required = required;
  return out;
}

/** JSON Schema of a zod schema; throws `UnsupportedSchemaError` on a feature outside the supported set. */
export function zodToJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  return convert(schema, "");
}

/** JSON Schema of a writer prompt's output schema, for `output_config.format`. */
export function outputJsonSchema(outputSchemaRef: WriterPromptId): JsonSchema {
  const spec = WRITER_OUTPUT_SPECS[outputSchemaRef];
  if (spec === undefined) throw new Error(`no output schema for ${String(outputSchemaRef)}`);
  return zodToJsonSchema(spec.schema);
}

/**
 * String formats the structured-output API accepts (structured-outputs docs,
 * "JSON Schema limitations"; packages/llm/SPIKES.md).
 */
export const STRUCTURED_OUTPUT_FORMATS = [
  "date-time",
  "time",
  "date",
  "duration",
  "email",
  "hostname",
  "uri",
  "ipv4",
  "ipv6",
  "uuid"
] as const;

/** Regex features the API rejects in `pattern`: lookaround, backreferences and word boundaries. */
const UNSUPPORTED_PATTERN = /\(\?<?[=!]|\\[1-9]|\\[bB]/;

/**
 * The schema to send in `output_config.format`, reduced to the keywords the
 * API accepts: a 400 otherwise (live A3 run: `maxItems`). It drops
 * minLength, maxLength, minimum, maximum, multipleOf and maxItems, caps
 * minItems at 1, keeps only supported formats and simple patterns, and keeps
 * type, properties, required, additionalProperties (false only), items, enum,
 * const, anyOf and default. Mirrors the A3.3 worker stop-gap
 * `forStructuredOutput` (apps/worker/src/agents/runtime/render.ts).
 *
 * Bounds dropped here are still enforced: the runtime validates every answer
 * against the full zod schema and the output rules, and the prompt-lock hash
 * stays on the full `outputJsonSchema` export.
 */
export function toStructuredOutputSchema(schema: JsonSchema): JsonSchema {
  return reduceForApi(schema, "");
}

function reduceForApi(schema: JsonSchema, path: string): JsonSchema {
  const out: JsonSchema = {};
  if (schema.type !== undefined) out.type = schema.type;
  if (schema.properties !== undefined) {
    const properties: Record<string, JsonSchema> = {};
    for (const [key, child] of Object.entries(schema.properties)) {
      properties[key] = reduceForApi(child, path === "" ? key : `${path}.${key}`);
    }
    out.properties = properties;
  }
  if (schema.required !== undefined) out.required = [...schema.required];
  if (schema.additionalProperties !== undefined) {
    if (schema.additionalProperties !== false) {
      throw new UnsupportedSchemaError(path, "structured output accepts additionalProperties false only");
    }
    out.additionalProperties = false;
  }
  if (schema.items !== undefined) out.items = reduceForApi(schema.items, `${path}[]`);
  if (schema.minItems !== undefined && schema.minItems > 0) out.minItems = 1;
  if (schema.enum !== undefined) out.enum = [...schema.enum];
  if (schema.const !== undefined) out.const = schema.const;
  if (schema.anyOf !== undefined) {
    out.anyOf = schema.anyOf.map((option, index) => reduceForApi(option, `${path}|${index}`));
  }
  if (schema.default !== undefined) out.default = schema.default;
  if (schema.format !== undefined && (STRUCTURED_OUTPUT_FORMATS as readonly string[]).includes(schema.format)) {
    out.format = schema.format;
  }
  if (schema.pattern !== undefined && !UNSUPPORTED_PATTERN.test(schema.pattern)) out.pattern = schema.pattern;
  return out;
}

/** The structured-output form of a writer prompt's output schema; zod validation of the answer stays full. */
export function structuredOutputJsonSchema(outputSchemaRef: WriterPromptId): JsonSchema {
  return toStructuredOutputSchema(outputJsonSchema(outputSchemaRef));
}
