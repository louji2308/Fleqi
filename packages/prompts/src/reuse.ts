import { z } from "zod";
import { TOOL_SPECS, type GrantedToolName, type ToolInput } from "@fleqi/domain";

/**
 * Reuse of the frozen tool input schemas (contract v0.2.0). Writer outputs are
 * built from these schemas so a field is defined once, in `@fleqi/domain`.
 * Parsed values are typed as the tool input (unbranded IDs).
 */

function innerObject(schema: z.ZodTypeAny): z.AnyZodObject {
  let node = schema;
  while ((node._def as { typeName?: string }).typeName === z.ZodFirstPartyTypeKind.ZodEffects) {
    node = (node._def as { schema: z.ZodTypeAny }).schema;
  }
  if ((node._def as { typeName?: string }).typeName !== z.ZodFirstPartyTypeKind.ZodObject) {
    throw new Error("expected a tool input that is an object schema");
  }
  return node as z.AnyZodObject;
}

/** The whole input schema of a tool, rules and refinements included. */
export function toolInput<N extends GrantedToolName>(tool: N): z.ZodType<ToolInput<N>, z.ZodTypeDef, unknown> {
  return TOOL_SPECS[tool].input as unknown as z.ZodType<ToolInput<N>, z.ZodTypeDef, unknown>;
}

/** One field schema of a tool input (looks through refinements on the tool schema). */
export function toolField<N extends GrantedToolName, K extends keyof ToolInput<N> & string>(
  tool: N,
  key: K
): z.ZodType<ToolInput<N>[K], z.ZodTypeDef, unknown> {
  const field = innerObject(TOOL_SPECS[tool].input).shape[key] as z.ZodTypeAny | undefined;
  if (field === undefined) {
    throw new Error(`tool ${tool} has no input field ${key}`);
  }
  return field as unknown as z.ZodType<ToolInput<N>[K], z.ZodTypeDef, unknown>;
}
