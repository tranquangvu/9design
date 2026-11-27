import { z } from "zod";
import { TOOL_INPUTS, type ScreenshotResult, type ToolName, type Usage } from "@9design/shared";
import { LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "./localTools";

/**
 * Provider-neutral tool layer shared by every API adapter (Anthropic, OpenAI,
 * Gemini, OpenAI-compatible) and the MCP endpoint: descriptions, JSON
 * schemas and validated execution.
 */

export const MAX_STEPS = 20;

export const PLUGIN_TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  render:
    "Create a design on the Figma canvas from a flat list of DSL nodes, or replace an existing node in place (replaceId). Returns the Figma ids of created nodes and any warnings.",
  update:
    "Change properties of existing Figma nodes in place (text, colors, spacing, sizing, visibility, component properties) and/or delete nodes. Only the given properties change. Use Figma ids from get_selection or render results.",
  get_selection:
    "Read the currently selected Figma nodes as flat DSL (ids are Figma node ids, token-bound colors appear as $names) and as HTML + Tailwind (html: one snippet per selected root, data-figma-id on every element) ready to edit and send back with render_html replaceId.",
  screenshot:
    "Render a PNG of a Figma node (default: the last rendered design, else the selection) so you can visually check the result.",
  get_design_context:
    "List the file's design system: color variables and styles (as $tokens), text styles and components with their properties.",
  get_page_overview: "List the file's pages and their top-level frames (names, ids, sizes). Cheap overview of the whole file.",
};

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema (draft 2020-12 subset produced by Zod), without $schema. */
  parameters: Record<string, unknown>;
}

export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
  return json;
}

const PLUGIN_SPECS: ToolSpec[] = (Object.keys(TOOL_INPUTS) as ToolName[]).map((name) => ({
  name,
  description: PLUGIN_TOOL_DESCRIPTIONS[name],
  parameters: jsonSchema(TOOL_INPUTS[name]),
}));

/** Tool list for a turn. Fixed order so cached prompt prefixes stay stable. */
export function toolSpecs(local: readonly LocalToolName[]): ToolSpec[] {
  return [
    ...PLUGIN_SPECS,
    ...local.map((name) => ({ name, description: LOCAL_TOOLS[name].description, parameters: jsonSchema(LOCAL_TOOLS[name].schema) })),
  ];
}

export interface ToolContext {
  /** Run a canvas tool in the plugin and wait for the result. */
  callTool(name: ToolName, input: unknown): Promise<unknown>;
  local: LocalToolContext;
  allowedLocal: readonly LocalToolName[];
  signal: AbortSignal;
  /** Called for every validated tool call (session log). */
  onTool?: (name: string) => void;
}

export type ToolOutcome =
  | { ok: true; text: string; image?: ScreenshotResult }
  | { ok: false; error: string };

/** Validate (models may stream incomplete or invented input) and run one tool call. */
export async function executeTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (ctx.signal.aborted) return { ok: false, error: "Aborted by the user." };
  const local = (ctx.allowedLocal as readonly string[]).includes(name) ? LOCAL_TOOLS[name as LocalToolName] : undefined;
  const schema: z.ZodType | undefined = local?.schema ?? TOOL_INPUTS[name as ToolName];
  if (!schema) return { ok: false, error: `Unknown tool: ${name}` };

  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: JSON.stringify({ INVALID_INPUT: z.prettifyError(parsed.error), input }) };

  ctx.onTool?.(name);
  try {
    const result = local
      ? await (local.run as (input: unknown, c: LocalToolContext) => Promise<unknown>)(parsed.data, { ...ctx.local, signal: ctx.signal })
      : await ctx.callTool(name as ToolName, parsed.data);
    if (isScreenshot(result)) return { ok: true, text: `Screenshot ${result.width}x${result.height}px`, image: result };
    return { ok: true, text: typeof result === "string" ? result : JSON.stringify(result) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function isScreenshot(value: unknown): value is ScreenshotResult {
  return typeof value === "object" && value !== null && (value as ScreenshotResult).kind === "image";
}

/** Parse streamed tool arguments. Invalid JSON becomes undefined (reported to the model as invalid input). */
export function parseArgs(json: string): unknown {
  if (!json.trim()) return {};
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

export const zeroUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
