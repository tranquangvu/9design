import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  BetaMessageParam,
  BetaTextBlockParam,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import { TOOL_INPUTS, type ScreenshotResult, type ToolName, type Usage } from "@9design/shared";
import type { Config } from "./config";
import { LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "./localTools";
import { COMPACT_SYSTEM } from "./prompt";
import type { Session } from "./sessions";

const MAX_STEPS = 20;
const MAX_JSON_RETRIES = 2;

/** On a policy decline, let the API retry the request on its default fallback model. */
const FALLBACK = () => ({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const });

export const PLUGIN_TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  render:
    "Create a design on the Figma canvas from a flat list of DSL nodes, or replace an existing node in place (replaceId). Returns the Figma ids of created nodes and any warnings.",
  update:
    "Change properties of existing Figma nodes in place (text, colors, spacing, sizing, visibility, component properties) and/or delete nodes. Only the given properties change. Use Figma ids from get_selection or render results.",
  get_selection:
    "Read the currently selected Figma nodes as flat DSL (ids are Figma node ids, token-bound colors appear as $names). Use before editing existing work.",
  screenshot:
    "Render a PNG of a Figma node (default: the last rendered design, else the selection) so you can visually check the result.",
  get_design_context:
    "List the file's design system: color variables and styles (as $tokens), text styles and components with their properties.",
  get_page_overview: "List the file's pages and their top-level frames (names, ids, sizes). Cheap overview of the whole file.",
};

function toInputSchema(schema: z.ZodType): BetaTool.InputSchema {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
  return json as BetaTool.InputSchema;
}

const tool = (name: string, description: string, schema: z.ZodType): BetaTool => ({
  name,
  description,
  input_schema: toInputSchema(schema),
  // Stream large inputs as generated; every input is validated with Zod before running.
  eager_input_streaming: true,
});

const PLUGIN_TOOLS = (Object.keys(TOOL_INPUTS) as ToolName[]).map((n) => tool(n, PLUGIN_TOOL_DESCRIPTIONS[n], TOOL_INPUTS[n]));

/** Tool list for a turn. Kept in a fixed order so the cached prefix stays stable. */
export function toolsFor(local: LocalToolName[]): BetaTool[] {
  return [...PLUGIN_TOOLS, ...local.map((n) => tool(n, LOCAL_TOOLS[n].description, LOCAL_TOOLS[n].schema))];
}

export interface TurnIO {
  sendText(delta: string): void;
  /** Ask the plugin to execute a tool on the canvas and wait for the result. */
  callTool(name: ToolName, input: unknown): Promise<unknown>;
}

export interface TurnResult {
  stopReason: string;
  usage: Usage;
}

/**
 * One user turn: stream Claude, execute tool calls (plugin or local), loop until done.
 * Appends to session.messages in place (append-only, content kept verbatim so
 * thinking blocks and prompt caching stay valid).
 */
export async function runTurn(opts: {
  apiKey: string;
  config: Config;
  session: Session;
  system: BetaTextBlockParam[];
  localTools: LocalToolName[];
  localContext: LocalToolContext;
  userText: string;
  io: TurnIO;
  signal: AbortSignal;
}): Promise<TurnResult> {
  const { config, session, system, io, signal } = opts;
  const client = new Anthropic({ apiKey: opts.apiKey });
  const tools = toolsFor(opts.localTools);
  const allowedLocal = new Set<string>(opts.localTools);
  const usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const done = (stopReason: string): TurnResult => ({ stopReason, usage });

  session.messages.push({ role: "user", content: opts.userText });

  let jsonRetries = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    if (signal.aborted) return done("aborted");

    const stream = client.beta.messages.stream(
      {
        model: config.model,
        max_tokens: 64000,
        system,
        tools,
        messages: session.messages,
        thinking: { type: "adaptive" },
        output_config: { effort: config.effort },
        // Cache the growing conversation too, not only the system prefix.
        cache_control: { type: "ephemeral" },
        ...FALLBACK(),
      },
      { signal },
    );
    stream.on("text", (delta) => io.sendText(delta));

    let message: BetaMessage;
    try {
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (err) {
      if (signal.aborted) return done("aborted");
      // Unparseable eager tool input or a dropped connection: re-issue the step.
      if (err instanceof Anthropic.APIError || jsonRetries++ >= MAX_JSON_RETRIES) throw err;
      continue;
    }
    addUsage(usage, message);

    if (message.stop_reason === "refusal") return done("refusal"); // never run tools from a refused turn
    if (message.stop_reason === "pause_turn") {
      session.messages.push({ role: "assistant", content: message.content });
      continue;
    }

    const toolUses = message.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
    if (message.stop_reason === "max_tokens" && toolUses.length > 0) {
      throw new Error("A tool input was cut off at max_tokens. Try asking for a smaller piece of the design.");
    }

    session.messages.push({ role: "assistant", content: message.content });
    if (toolUses.length === 0) return done(message.stop_reason ?? "end_turn");

    // All results of a step go back in a single user message.
    const results: BetaToolResultBlockParam[] = [];
    for (const use of toolUses) results.push(await executeTool(use, io, allowedLocal, opts.localContext, signal));
    session.messages.push({ role: "user", content: results });

    if (signal.aborted) return done("aborted");
  }
  return done("max_steps");
}

async function executeTool(
  use: BetaToolUseBlock,
  io: TurnIO,
  allowedLocal: Set<string>,
  localContext: LocalToolContext,
  signal: AbortSignal,
): Promise<BetaToolResultBlockParam> {
  const error = (content: string): BetaToolResultBlockParam => ({ type: "tool_result", tool_use_id: use.id, is_error: true, content });
  if (signal.aborted) return error("Aborted by the user.");

  const local = allowedLocal.has(use.name) ? LOCAL_TOOLS[use.name as LocalToolName] : undefined;
  const schema: z.ZodType | undefined = local?.schema ?? TOOL_INPUTS[use.name as ToolName];
  if (!schema) return error(`Unknown tool: ${use.name}`);

  // Eager streaming skips server-side validation, so validate before running.
  const parsed = schema.safeParse(use.input);
  if (!parsed.success) {
    return error(JSON.stringify({ INVALID_INPUT: z.prettifyError(parsed.error), input: use.input }));
  }

  try {
    const result = local
      ? await (local.run as (input: unknown, ctx: LocalToolContext) => Promise<unknown>)(parsed.data, localContext)
      : await io.callTool(use.name as ToolName, parsed.data);
    if (isScreenshot(result)) {
      return {
        type: "tool_result",
        tool_use_id: use.id,
        content: [
          { type: "image", source: { type: "base64", media_type: result.mediaType, data: result.base64 } },
          { type: "text", text: `Screenshot ${result.width}x${result.height}px` },
        ],
      };
    }
    return { type: "tool_result", tool_use_id: use.id, content: typeof result === "string" ? result : JSON.stringify(result) };
  } catch (err) {
    return error(err instanceof Error ? err.message : String(err));
  }
}

/** Summarize a session for /compact. Runs without tools at low effort. */
export async function summarizeSession(apiKey: string, config: Config, messages: BetaMessageParam[]): Promise<string> {
  const client = new Anthropic({ apiKey });
  const message = await client.beta.messages
    .stream({
      model: config.model,
      max_tokens: 8000,
      system: COMPACT_SYSTEM,
      messages: [{ role: "user", content: `<transcript>\n${transcriptText(messages)}\n</transcript>` }],
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      ...FALLBACK(),
    })
    .finalMessage();
  if (message.stop_reason === "refusal") throw new Error("The model declined to summarize this session.");
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
  if (!text) throw new Error("Empty summary");
  return text;
}

/** Plain-text transcript: user/assistant text, tool calls with short inputs and results; images dropped. */
export function transcriptText(messages: BetaMessageParam[], maxChars = 400): string {
  const clip = (s: string) => (s.length > maxChars ? `${s.slice(0, maxChars)}…` : s);
  const lines: string[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      lines.push(`${m.role.toUpperCase()}: ${m.content}`);
      continue;
    }
    for (const b of m.content ?? []) {
      if (b.type === "text" && b.text.trim()) lines.push(`${m.role.toUpperCase()}: ${b.text}`);
      else if (b.type === "tool_use") lines.push(`TOOL CALL ${b.name}: ${clip(JSON.stringify(b.input))}`);
      else if (b.type === "tool_result") {
        const content = typeof b.content === "string" ? b.content : (b.content ?? []).flatMap((c) => (c.type === "text" ? [c.text] : ["[image]"])).join(" ");
        lines.push(`TOOL RESULT${b.is_error ? " (error)" : ""}: ${clip(content)}`);
      }
    }
  }
  return lines.join("\n");
}

function isScreenshot(value: unknown): value is ScreenshotResult {
  return typeof value === "object" && value !== null && (value as ScreenshotResult).kind === "image";
}

function addUsage(usage: Usage, message: BetaMessage) {
  usage.inputTokens += message.usage.input_tokens;
  usage.outputTokens += message.usage.output_tokens;
  usage.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
  usage.cacheWriteTokens += message.usage.cache_creation_input_tokens ?? 0;
}

export async function validateApiKey(apiKey: string, model: string): Promise<void> {
  const client = new Anthropic({ apiKey });
  await client.models.retrieve(model);
}
