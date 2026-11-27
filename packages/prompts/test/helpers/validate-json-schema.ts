import type { JsonSchema } from "../../src/index.js";

/** Minimal validator for the JSON Schema subset the exporter emits. Returns error strings; empty means valid. */
export function validateJsonSchema(schema: JsonSchema, value: unknown, path = "$"): string[] {
  const errors: string[] = [];
  if (schema.anyOf !== undefined) {
    const branches = schema.anyOf.map((option) => validateJsonSchema(option, value, path));
    return branches.some((branch) => branch.length === 0) ? [] : [`${path}: no anyOf branch matched`];
  }
  if (schema.const !== undefined && value !== schema.const) errors.push(`${path}: expected const ${String(schema.const)}`);
  if (schema.enum !== undefined && !schema.enum.includes(value as never)) errors.push(`${path}: not in enum`);
  switch (schema.type) {
    case "null":
      if (value !== null) errors.push(`${path}: expected null`);
      break;
    case "boolean":
      if (typeof value !== "boolean") errors.push(`${path}: expected boolean`);
      break;
    case "string":
      if (typeof value !== "string") return [...errors, `${path}: expected string`];
      if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path}: too short`);
      if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path}: too long`);
      if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: pattern`);
      break;
    case "number":
    case "integer":
      if (typeof value !== "number") return [...errors, `${path}: expected number`];
      if (schema.type === "integer" && !Number.isInteger(value)) errors.push(`${path}: expected integer`);
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum`);
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum`);
      break;
    case "array":
      if (!Array.isArray(value)) return [...errors, `${path}: expected array`];
      if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: too few items`);
      if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: too many items`);
      if (schema.items !== undefined) {
        value.forEach((item, index) => errors.push(...validateJsonSchema(schema.items as JsonSchema, item, `${path}[${index}]`)));
      }
      break;
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) return [...errors, `${path}: expected object`];
      const record = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (!(key in record)) errors.push(`${path}.${key}: required`);
      }
      for (const [key, member] of Object.entries(record)) {
        const known = schema.properties?.[key];
        if (known !== undefined) errors.push(...validateJsonSchema(known, member, `${path}.${key}`));
        else if (schema.additionalProperties === false) errors.push(`${path}.${key}: additional property`);
        else if (typeof schema.additionalProperties === "object") {
          errors.push(...validateJsonSchema(schema.additionalProperties, member, `${path}.${key}`));
        }
      }
      break;
    }
    default:
      break;
  }
  return errors;
}