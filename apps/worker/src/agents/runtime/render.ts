import {
  CONTEXT_LAYERS,
  RenderError,
  assertRunnable,
  renderRequest,
  wrapUntrusted,
  type AgentDefinition,
  type ContextSection,
  type JsonSchema,
  type PromptDefinition,
  type RenderPart,
  type RenderedRequest
} from "@fleqi/prompts";
import { PromptRefSchema } from "@fleqi/domain";
import { containsEnvelopeTag } from "./context.js";

/**
 * Writer prompts render through `@fleqi/prompts` `renderRequest`. The Critic's
 * output schema lives in its own package, so `critic.review` renders here with
 * the same rules: live mode refuses a non-active prompt, fixed layer order,
 * a cache breakpoint on the last block of each cached layer, required sections
 * present, customer text wrapped, envelope tags in trusted text refused.
 */
export function renderForAgent(
  agent: AgentDefinition,
  prompt: PromptDefinition,
  sections: readonly ContextSection[],
  item: readonly RenderPart[],
  options: { live: boolean; outputJsonSchema?: JsonSchema }
): RenderedRequest {
  const rendered =
    options.outputJsonSchema === undefined
      ? renderRequest(prompt, sections, item, { live: options.live })
      : renderWithSchema(agent, prompt, sections, item, options.live, options.outputJsonSchema);
  return { ...rendered, outputJsonSchema: forStructuredOutput(rendered.outputJsonSchema) as JsonSchema };
}

/** Keywords the API's structured-output schema rejects; the full zod schema still runs on the answer (8.1 step 5). */
const API_UNSUPPORTED = ["minLength", "maxLength", "minimum", "maximum", "multipleOf", "maxItems"] as const;

/**
 * The schema sent to the model, reduced to what `output_config.format` accepts
 * (live: `maxItems` is a 400). Bounds are enforced by code after the answer.
 */
export function forStructuredOutput(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(forStructuredOutput);
  if (typeof node !== "object" || node === null) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if ((API_UNSUPPORTED as readonly string[]).includes(key) && typeof value === "number") continue;
    if (key === "minItems" && typeof value === "number") {
      if (value > 0) out[key] = 1;
      continue;
    }
    out[key] = forStructuredOutput(value);
  }
  return out;
}

function part(p: RenderPart, label: string, untrustedAllowed: boolean): string {
  if (p.text.length === 0) throw new RenderError(`${label} is empty`);
  if (p.untrusted !== undefined) {
    if (!untrustedAllowed) throw new RenderError(`${label} carries untrusted text, which this agent never receives`);
    return wrapUntrusted(p.text, p.untrusted);
  }
  if (containsEnvelopeTag(p.text)) {
    throw new RenderError(`${label} is trusted text but contains an envelope tag; wrap customer text as untrusted`);
  }
  return p.text;
}

function renderWithSchema(
  agent: AgentDefinition,
  prompt: PromptDefinition,
  sections: readonly ContextSection[],
  item: readonly RenderPart[],
  live: boolean,
  schema: JsonSchema
): RenderedRequest {
  assertRunnable(prompt, { live });
  const spec = agent.contextSpec;
  const seen = new Set<string>();
  for (const s of sections) {
    if (seen.has(s.name)) throw new RenderError(`context section ${s.name} supplied twice`);
    seen.add(s.name);
    const declared = spec.sections.find((candidate) => candidate.name === s.name);
    if (declared !== undefined && declared.layer !== s.layer) {
      throw new RenderError(`context section ${s.name} belongs to layer ${declared.layer}, got ${s.layer}`);
    }
  }
  for (const declared of spec.sections) {
    if (declared.required && !seen.has(declared.name)) {
      throw new RenderError(`required context section ${declared.name} is missing`);
    }
  }
  if (item.length === 0) throw new RenderError("item is empty");

  const wrap = (s: ContextSection) =>
    `<context name="${s.name}">\n${part(s, `context section ${s.name}`, spec.untrustedAllowed)}\n</context>`;
  const blocks = [
    ...prompt.systemBlocks.map((b) => ({ layer: b.layer, text: b.text, cache: b.cache })),
    ...sections.filter((s) => s.layer !== "item").map((s) => ({ layer: s.layer, text: wrap(s), cache: true }))
  ];
  const system: RenderedRequest["system"] = [];
  for (const layer of CONTEXT_LAYERS) {
    const inLayer = blocks.filter((b) => b.layer === layer);
    const breakpoint = layer !== "item" && inLayer.some((b) => b.cache);
    inLayer.forEach((b, index) => system.push({ text: b.text, cache: breakpoint && index === inLayer.length - 1 }));
  }
  const user = [
    ...sections.filter((s) => s.layer === "item").map(wrap),
    ...item.map((p, index) => part(p, `item part ${index}`, spec.untrustedAllowed))
  ];
  return {
    promptRef: PromptRefSchema.parse(`${prompt.id}@${prompt.version}`),
    alias: prompt.alias,
    effort: prompt.effort,
    maxTokens: prompt.maxTokens,
    system,
    messages: [{ role: "user", content: user.join("\n\n") }],
    outputJsonSchema: schema,
    toolLoop: prompt.toolLoop
  };
}
