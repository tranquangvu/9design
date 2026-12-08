import { z } from "zod";
import { TOOL_INPUTS, type ScreenshotResult, type ToolName, type Usage } from "@9design/shared";
import { LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "./local-tools";

/**
 * Provider-neutral tool layer shared by every API adapter (Anthropic, OpenAI,
 * Gemini, OpenAI-compatible) and the MCP endpoint: descriptions, JSON
 * schemas and validated execution.
 */

/**
 * Model steps per API turn. Room for research (up to RESEARCH_BROWSER_ACTIONS sequential reference
 * actions, one step each) plus the plan, the drawing and its checks; a turn that is done ends earlier.
 */
export const MAX_STEPS = 40;
/** How much of an invalid input an error repeats back (the call itself is in the transcript). */
const INPUT_ECHO_CHARS = 300;

export const PLUGIN_TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  render:
    "Create a design on the Figma canvas from a flat list of DSL nodes, or replace an existing node in place (replaceId). Returns the Figma ids of created nodes and any warnings.",
  update:
    "Change properties of existing Figma nodes in place (text, colors, spacing, sizing, visibility, component properties) and/or delete nodes. Only the given properties change. Use Figma ids from get_selection or render results.",
  get_selection:
    "Read the currently selected Figma nodes (or the layers given by ids) as HTML + Tailwind (html: one snippet per selected root, data-figma-id on every element, token-bound colors as $names) ready to edit and send back with render_html replaceId, or to change with update by those ids. interactions lists what the layers already do in the prototype (trigger, action, where it leads) — change those with the prototype tool, not by rewriting the HTML. dsl: true also returns the flat DSL, only when you need exact Figma properties.",
  screenshot:
    "Render a PNG of a Figma node (default: the last rendered design, else the selection) so you can visually check the result.",
  get_design_context:
    "List the file's design system: color variables and styles (as $tokens), text styles, number variables (the file's spacing/radius scale) and layout grid styles (the ones 9design wrote itself come back as names: each name is the Tailwind class it stands for, which the design system spells out), components with their properties (icon components are counted, not listed: place an icon by its Iconify id), and the team libraries it uses (library: their variables, which work as $name, and the library components the file already has; libraryCatalog: every component and style of those libraries when a Figma token is set). Library components and styles are placed by their \"lib:<key>\" id (instance componentId, textStyle, $lib:<key> for a paint style). Animation styles come back as names; animation: true adds the props each one takes.",
  get_page_overview:
    "List the file's pages and their top-level frames (names, ids, sizes). Cheap overview of the whole file.",
  prototype:
    "Make designs interactive in Figma prototypes: click/hover/press/drag/after-delay/key triggers that navigate between frames, open overlays, swap, scroll to a layer, change a component variant (hover and pressed states), go back or open a URL, switch a variable mode (set-mode: 'Dark'). Logic with variables: declare state (variables: a cart count, a logged-in flag), bind layers to it (a text shows it, a layer is visible while it is true), change it on interactions (set: to, add, toggle) and branch (if/else), with Smart Animate (layers with the same name morph between frames), dissolve, move, push or slide transitions. Also sets scrolling frames (overflow, fixed headers) and flow starting points. Use Figma ids from render results.",
  motion:
    "Animate layers on a Figma Motion timeline (Beta): keyframe tracks (opacity, x, y, scale, rotation, width, height, radius, fill, gap) with easing, and Figma animation styles (names from get_design_context's animationStyles; call it with animation: true for what each style takes). For entrances, loaders, hero and micro-animations inside one frame. Use prototype for transitions between screens or states.",
  duplicate:
    "Copy a frame next to the original, optionally in another variable mode (e.g. 'Dark' to check dark mode). Returns the copy's id: then edit it with update (states, variants, translations).",
  find_layers:
    "Find layers to change together across screens: like a given layer (same name and type, or instances of the same component), or by name, type, text, component or fill. Returns ids with their screen. Then change them all in one update call (one entry per id). For a change on every screen (the header, every price, all primary buttons), prefer this over editing screen by screen; when the layers are instances, editing their main component changes them all.",
  get_texts:
    "List every text layer inside a frame in reading order (Figma id, text). For copy edits, UX writing and translations: change texts with update.",
  annotate:
    "Add Dev Mode annotations (markdown notes, optional measured properties, a category such as Behavior, Interaction, Accessibility, Content, Spec) to layers, for developer handoff and accessibility notes (focus order, labels, alt text).",
  organize:
    "Organize the file: create pages in a given order (Cover, Flows, Components, Archive, …), move top-level frames or sections onto them, and rename layers. Only for pages the user wants to keep: never create a page for a test or scratch work (pages cannot be deleted by a tool); try things beside the design and delete them with update instead.",
  save_version: "Save a named version in the file's version history (a checkpoint before big changes, or a milestone).",
  audit_design_system:
    "Find design-system drift on a frame or the whole page: colors, text, spacing and radius that match a token but are not bound to it (fix: bind them in place), colors and text outside the system, and drawn layers that should be component instances. Use before handoff or to clean up a file.",
  componentize:
    "Turn repeated frames into a component: the first becomes the main component in place, the others become its instances (keeping their texts, images, nested components such as icons, and sizing). Use audit_design_system's repeated list to find them. Every frame replaced gets a new id: `moved` maps old ids to new.",
  sticky_notes:
    "FigJam only: sticky notes in labeled columns (brainstorms, affinity maps, retros, research findings), optionally inside a titled section.",
  check_design:
    "Measure a design on the real Figma layout and list problems a screenshot hides: text cut off or spilling out, low contrast, tiny text, tight leading, long lines, cards of uneven height or misaligned actions in a row, unbalanced columns, text covered by other layers, blurry (upscaled) or broken images, heavy crops, small tap targets on phones, spacing off the scale, flat type hierarchy, and generic AI-template patterns (gradient text, gradient buttons, gradients on layer after layer). Each finding has a severity (P1 major, P2 minor, P3 polish), the layer's Figma id and a fix. Also lists the root's sections for section-by-section screenshots.",
};

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema (draft 2020-12 subset produced by Zod), without $schema. */
  parameters: Record<string, unknown>;
}

/**
 * A tool's input as JSON Schema, in its shorter form. The DSL's node types repeat the same properties, so
 * writing shared parts once in $defs cut `render` from ~7k tokens to ~4.4k (sent on every step), under
 * names no longer than they need to be; small schemas are shorter inline. Memoized: tool lists are built
 * for every turn.
 */
const schemas = new WeakMap<z.ZodType, Record<string, unknown>>();
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const known = schemas.get(schema);
  if (known) return known;
  const convert = (reused: "ref" | "inline") => {
    const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io: "input", reused }) as Record<string, unknown>;
    return json;
  };
  const shared = shortenDefs(convert("ref"));
  const inline = convert("inline");
  const json = JSON.stringify(shared).length < JSON.stringify(inline).length ? shared : inline;
  schemas.set(schema, json);
  return json;
}

/**
 * Zod names a shared definition "__schema<n>", and `render` mentions eighty of them in a hundred and
 * forty places: the prefix alone is ~500 tokens of a schema sent on every step. The names say nothing
 * either way, so they become "d<n>". A name Zod took from a registered schema is left alone — that one
 * tells the model something — and so is a run that produced no such name (a Zod version that names
 * them differently), which leaves the schema exactly as it was.
 */
const GENERATED_DEF = /^__schema\d+$/;
function shortenDefs(json: Record<string, unknown>): Record<string, unknown> {
  const defs = json.$defs;
  if (!defs || typeof defs !== "object") return json;

  const taken = new Set(Object.keys(defs));
  const renamed = new Map<string, string>();
  for (const name of Object.keys(defs)) {
    if (!GENERATED_DEF.test(name)) continue;
    const short = `d${name.slice("__schema".length)}`;
    if (taken.has(short)) continue;
    taken.add(short);
    renamed.set(name, short);
  }
  if (!renamed.size) return json;

  const rewrite = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(rewrite);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") {
        const to = renamed.get(value.slice("#/$defs/".length));
        out[key] = value.startsWith("#/$defs/") && to ? `#/$defs/${to}` : value;
      } else if (key === "$defs" && value === defs) {
        out[key] = Object.fromEntries(
          Object.entries(value as Record<string, unknown>).map(([n, v]) => [renamed.get(n) ?? n, rewrite(v)]),
        );
      } else out[key] = rewrite(value);
    }
    return out;
  };
  return rewrite(json) as Record<string, unknown>;
}

const PLUGIN_SPECS: ToolSpec[] = (Object.keys(TOOL_INPUTS) as ToolName[]).map((name) => ({
  name,
  description: PLUGIN_TOOL_DESCRIPTIONS[name],
  parameters: jsonSchema(TOOL_INPUTS[name]),
}));

/** Tool list for a turn. Fixed order so cached prompt prefixes stay stable. */
export function toolSpecs(local: readonly LocalToolName[], canvas?: readonly ToolName[]): ToolSpec[] {
  return [
    ...(canvas ? PLUGIN_SPECS.filter((s) => canvas.includes(s.name as ToolName)) : PLUGIN_SPECS),
    ...local.map((name) => ({
      name,
      description: LOCAL_TOOLS[name].description,
      parameters: jsonSchema(LOCAL_TOOLS[name].schema),
    })),
  ];
}

export interface ToolContext {
  /** Run a canvas tool in the plugin and wait for the result. */
  callTool(name: ToolName, input: unknown): Promise<unknown>;
  local: LocalToolContext;
  allowedLocal: readonly LocalToolName[];
  /** Canvas tools this turn may use (default: all). */
  allowedCanvas?: readonly ToolName[];
  signal: AbortSignal;
  /** Called for every validated tool call (session log). */
  onTool?: (name: string) => void;
  /** Answer every tool call with this error instead of running it (a request that must not act, like a summary). */
  refuse?: string;
}

export type ToolOutcome = { ok: true; text: string; image?: ScreenshotResult } | { ok: false; error: string };

/** Validate (models may stream incomplete or invented input) and run one tool call. */
/**
 * A canvas tool's result as the model gets it. get_selection reads the layers twice (DSL and HTML); the DSL
 * is 2-3x longer and stays in the conversation for every later step, so it goes only when asked for.
 * Companion-internal reads (edit tracking, self-test) call the plugin directly and keep it.
 */
export function forModel(name: string, input: unknown, result: unknown): unknown {
  if (name === "render") return capCreated(result);
  if (name !== "get_selection" || (input as { dsl?: boolean } | null)?.dsl === true) return result;
  const { nodes: _dsl, ...rest } = (result ?? {}) as { nodes?: unknown; html?: unknown };
  return Array.isArray(rest.html) && rest.html.length ? { ...rest, ...capHtml(rest.html) } : result;
}

/** Ids a direct render reports to the model: a 1,000-node render maps ~28k chars of DSL id → Figma id. */
export const MAX_CREATED_IDS = 60;

/** The first ids of a render (the root and the top of the tree come first), and how many more there are. */
function capCreated(result: unknown): unknown {
  const created = (result as { created?: Record<string, string> } | null)?.created;
  if (!created) return result;
  const entries = Object.entries(created);
  if (entries.length <= MAX_CREATED_IDS) return result;
  return {
    ...(result as object),
    created: Object.fromEntries(entries.slice(0, MAX_CREATED_IDS)),
    createdMore: `${entries.length - MAX_CREATED_IDS} more layers; find_layers or get_selection on the root gives their ids`,
  };
}

/** The most selection HTML one get_selection result hands the model (400 layers can be 80k chars). */
export const MAX_SELECTION_RESULT_CHARS = 40_000;

/** Whole layers while they fit, then the rest by id only: the model asks for those by ids. */
function capHtml(html: { id: string; html: string }[]): { html: { id: string; html: string }[]; omitted?: string } {
  let used = 0;
  const kept: { id: string; html: string }[] = [];
  const left: string[] = [];
  for (const h of html) {
    if (!left.length && used + h.html.length <= MAX_SELECTION_RESULT_CHARS) {
      kept.push(h);
      used += h.html.length;
    } else left.push(h.id);
  }
  // One layer larger than the whole budget: its head, marked, rather than nothing.
  if (!kept.length && html[0]) {
    kept.push({
      id: html[0].id,
      html: `${html[0].html.slice(0, MAX_SELECTION_RESULT_CHARS)}\n<!-- truncated: select a smaller part, or pass its children's ids -->`,
    });
    left.shift();
  }
  return left.length
    ? {
        html: kept,
        omitted: `${left.length} more layer(s) left out to save context: call get_selection with ids ${left.slice(0, 10).join(", ")}${left.length > 10 ? " (then the rest, 10 at a time)" : ""}`,
      }
    : { html: kept };
}

export async function executeTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (ctx.signal.aborted) return { ok: false, error: "Aborted by the user." };
  if (ctx.refuse) return { ok: false, error: ctx.refuse };
  const local = (ctx.allowedLocal as readonly string[]).includes(name) ? LOCAL_TOOLS[name as LocalToolName] : undefined;
  const canvasAllowed = !ctx.allowedCanvas || ctx.allowedCanvas.includes(name as ToolName);
  const schema: z.ZodType | undefined = local?.schema ?? (canvasAllowed ? TOOL_INPUTS[name as ToolName] : undefined);
  if (!schema) {
    // A turn with a scope (a flow page, the reviewer) is sent only its own tools: say which it is,
    // so the model works with what it has instead of retrying a name it thinks it saw.
    const exists = Object.hasOwn(TOOL_INPUTS, name) || Object.hasOwn(LOCAL_TOOLS, name);
    return {
      ok: false,
      error: exists ? `${name} is not one of this turn's tools.` : `Unknown tool: ${name}`,
    };
  }

  const parsed = schema.safeParse(input);
  // The full input is already in the transcript as the tool call: echoing a 50k-char render_html back
  // would add it a second time for every later step. The error names the paths; a short head is enough.
  if (!parsed.success) {
    const head = JSON.stringify(input) ?? "";
    const inputHead = head.length > INPUT_ECHO_CHARS ? `${head.slice(0, INPUT_ECHO_CHARS)}…` : head;
    return { ok: false, error: JSON.stringify({ INVALID_INPUT: z.prettifyError(parsed.error), inputHead }) };
  }

  // A plan waiting for the user's approval: the turn that made it may look but not draw.
  const blocked = ctx.local.blocked?.(name, parsed.data);
  if (blocked) return { ok: false, error: blocked };

  ctx.onTool?.(name);
  const dropped = droppedKeys(input, parsed.data);
  try {
    const result = local
      ? await (local.run as (input: unknown, c: LocalToolContext) => Promise<unknown>)(parsed.data, {
          ...ctx.local,
          signal: ctx.signal,
        })
      : forModel(name, parsed.data, await ctx.callTool(name as ToolName, parsed.data));
    if (isScreenshot(result))
      return { ok: true, text: result.text ?? `Screenshot ${result.width}x${result.height}px`, image: result };
    const text = typeof result === "string" ? result : JSON.stringify(result);
    return { ok: true, text: dropped ? `${text}\n${dropped}` : text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

const MAX_DROPPED = 6;

/**
 * Fields the input had and the schema does not. Zod drops unknown keys silently, so a misspelt
 * property (`size` for `fontSize`) used to produce a design that was quietly wrong: the call
 * succeeded, nothing warned, and the model had no way to see what was ignored. Rejecting the call
 * would be worse — one typo would throw away a whole render — so the call goes through and the
 * result says what was left out.
 */
export function droppedKeys(input: unknown, parsed: unknown): string | null {
  const paths: string[] = [];
  walkDropped(input, parsed, "", paths);
  if (!paths.length) return null;
  const shown = paths.slice(0, MAX_DROPPED).join(", ");
  const rest = paths.length > MAX_DROPPED ? `, and ${paths.length - MAX_DROPPED} more` : "";
  return `NOTE: these fields are not in the tool's schema and were ignored: ${shown}${rest}. Check the spelling against the tool's input schema.`;
}

function walkDropped(input: unknown, parsed: unknown, path: string, out: string[]): void {
  if (out.length > MAX_DROPPED * 4) return;
  if (Array.isArray(input)) {
    if (!Array.isArray(parsed)) return;
    for (let i = 0; i < input.length; i++) walkDropped(input[i], parsed[i], `${path}[${i}]`, out);
    return;
  }
  if (!isPlainObject(input) || !isPlainObject(parsed)) return;
  for (const [key, value] of Object.entries(input)) {
    const where = path ? `${path}.${key}` : key;
    // `undefined` is how a model writes "not set": the schema dropping it is not a mistake.
    if (!(key in parsed)) {
      if (value !== undefined) out.push(where);
      continue;
    }
    walkDropped(value, parsed[key], where, out);
  }
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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
