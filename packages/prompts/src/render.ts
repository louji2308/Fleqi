import type { Effort, ModelAlias, PromptRef } from "@fleqi/domain";
import { AGENT_DEFINITIONS } from "./agents/index.js";
import {
  CONTEXT_LAYERS,
  assertRunnable,
  type ContextLayer,
  type PromptDefinition,
  type ToolLoop
} from "./definition.js";
import { outputJsonSchema, type JsonSchema } from "./json-schema.js";
import type { WriterPromptId } from "./prompt-ids.js";
import { PROMPTS } from "./registry.js";

/**
 * Request rendering (agent-build-plan 8.1 step 2 and 4, ARCH 6.5).
 *
 * System blocks follow the fixed order global, workspace, segment, item. A
 * cache breakpoint sits on the last block of each of the first three layers
 * (a breakpoint covers everything before it), so at most three are used.
 * Customer text is wrapped in `<untrusted source="..." id="...">` and any tag
 * inside the content is neutralised so it cannot close the envelope.
 */

export interface UntrustedSource {
  source: string;
  id: string;
}

export interface RenderPart {
  text: string;
  /** Present when the text is customer-authored; the part is then wrapped and escaped. */
  untrusted?: UntrustedSource;
}

export interface ContextSection extends RenderPart {
  name: string;
  layer: ContextLayer;
}

export interface RenderedSystemBlock {
  text: string;
  cache: boolean;
}

export interface RenderedRequest {
  promptRef: PromptRef;
  alias: ModelAlias;
  effort: Effort;
  maxTokens: number;
  system: RenderedSystemBlock[];
  messages: Array<{ role: "user"; content: string }>;
  outputJsonSchema: JsonSchema;
  toolLoop: ToolLoop | null;
}

export interface RenderOptions {
  /** Defaults to true (fail closed): a `draft` prompt is refused unless the caller says it is not live. */
  live?: boolean;
}

export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RenderError";
  }
}

const ATTRIBUTE = /^[A-Za-z0-9_.:/-]{1,120}$/;
const ENVELOPE_TAG = /<\s*\/?\s*(?:untrusted|context)\b/i;

/** Neutralise any `<untrusted` or `<context` tag, opening or closing, inside content. */
export function escapeUntrusted(text: string): string {
  return text.replace(/<(\s*\/?\s*(?:untrusted|context)\b)/gi, "&lt;$1");
}

export function wrapUntrusted(text: string, origin: UntrustedSource): string {
  if (!ATTRIBUTE.test(origin.source)) throw new RenderError(`invalid untrusted source attribute ${JSON.stringify(origin.source)}`);
  if (!ATTRIBUTE.test(origin.id)) throw new RenderError(`invalid untrusted id attribute ${JSON.stringify(origin.id)}`);
  return `<untrusted source="${origin.source}" id="${origin.id}">${escapeUntrusted(text)}</untrusted>`;
}

function renderPart(part: RenderPart, label: string, untrustedAllowed: boolean): string {
  if (part.text.length === 0) throw new RenderError(`${label} is empty`);
  if (part.untrusted !== undefined) {
    if (!untrustedAllowed) throw new RenderError(`${label} carries untrusted text, which this agent never receives`);
    return wrapUntrusted(part.text, part.untrusted);
  }
  if (ENVELOPE_TAG.test(part.text)) {
    throw new RenderError(`${label} is trusted text but contains an envelope tag; wrap customer text as untrusted`);
  }
  return part.text;
}

/**
 * Render one model request. `contextSections` come from the assembler in any
 * order; `item` is the single item the run is about.
 */
export function renderRequest(
  promptDef: PromptDefinition,
  contextSections: readonly ContextSection[],
  item: readonly RenderPart[],
  options: RenderOptions = {}
): RenderedRequest {
  assertRunnable(promptDef, { live: options.live ?? true });
  const agent = AGENT_DEFINITIONS[promptDef.owner];
  const spec = agent.contextSpec;

  const seen = new Set<string>();
  for (const section of contextSections) {
    if (seen.has(section.name)) throw new RenderError(`context section ${section.name} supplied twice`);
    seen.add(section.name);
    const declared = spec.sections.find((candidate) => candidate.name === section.name);
    if (declared !== undefined && declared.layer !== section.layer) {
      throw new RenderError(`context section ${section.name} belongs to layer ${declared.layer}, got ${section.layer}`);
    }
  }
  for (const declared of spec.sections) {
    if (declared.required && !seen.has(declared.name)) {
      throw new RenderError(`required context section ${declared.name} is missing`);
    }
  }
  if (item.length === 0) throw new RenderError("item is empty");

  type Block = { layer: ContextLayer; text: string; cache: boolean };
  const blocks: Block[] = [
    ...promptDef.systemBlocks.map((block) => ({ layer: block.layer, text: block.text, cache: block.cache })),
    ...contextSections
      .filter((section) => section.layer !== "item")
      .map((section) => ({
        layer: section.layer,
        text: `<context name="${section.name}">\n${renderPart(section, `context section ${section.name}`, spec.untrustedAllowed)}\n</context>`,
        cache: true
      }))
  ];

  const system: RenderedSystemBlock[] = [];
  for (const layer of CONTEXT_LAYERS) {
    const inLayer = blocks.filter((block) => block.layer === layer);
    const breakpoint = layer !== "item" && inLayer.some((block) => block.cache);
    inLayer.forEach((block, index) => {
      system.push({ text: block.text, cache: breakpoint && index === inLayer.length - 1 });
    });
  }

  const userParts = [
    ...contextSections
      .filter((section) => section.layer === "item")
      .map(
        (section) =>
          `<context name="${section.name}">\n${renderPart(section, `context section ${section.name}`, spec.untrustedAllowed)}\n</context>`
      ),
    ...item.map((part, index) => renderPart(part, `item part ${index}`, spec.untrustedAllowed))
  ];

  return {
    promptRef: PROMPTS.ref(promptDef),
    alias: promptDef.alias,
    effort: promptDef.effort,
    maxTokens: promptDef.maxTokens,
    system,
    messages: [{ role: "user", content: userParts.join("\n\n") }],
    outputJsonSchema: outputJsonSchema(promptDef.outputSchemaRef as WriterPromptId),
    toolLoop: promptDef.toolLoop
  };
}
