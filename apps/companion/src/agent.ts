import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  BetaTextBlockParam,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import { TOOL_INPUTS, type ScreenshotResult, type ToolName, type Usage } from "@9design/shared";
import type { Config } from "./config";
import type { Session } from "./sessions";

const MAX_STEPS = 16;
const MAX_JSON_RETRIES = 2;

const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  render:
    "Create a design on the Figma canvas from a flat list of DSL nodes, or replace an existing node in place (replaceId). Returns the Figma ids of created nodes and any warnings.",
  get_selection:
    "Read the currently selected Figma nodes as flat DSL (ids are Figma node ids). Use before editing existing work.",
  screenshot:
    "Render a PNG of a Figma node (default: the last rendered design, else the selection) so you can visually check the result.",
  get_design_context:
    "List the file's local color and text styles so new designs can reuse them.",
};

function toInputSchema(schema: z.ZodType): BetaTool.InputSchema {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema) as Record<string, unknown>;
  return json as BetaTool.InputSchema;
}

export const TOOLS: BetaTool[] = (Object.keys(TOOL_INPUTS) as ToolName[]).map((name) => ({
  name,
  description: TOOL_DESCRIPTIONS[name],
  input_schema: toInputSchema(TOOL_INPUTS[name]),
  // Stream large render inputs as generated; inputs are validated with Zod below.
  eager_input_streaming: true,
}));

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
 * One user turn: stream Claude, execute tool calls in the plugin, loop until done.
 * Appends to session.messages in place (append-only, content kept verbatim so
 * thinking blocks and prompt caching stay valid).
 */
export async function runTurn(opts: {
  apiKey: string;
  config: Config;
  session: Session;
  system: BetaTextBlockParam[];
  userText: string;
  io: TurnIO;
  signal: AbortSignal;
}): Promise<TurnResult> {
  const { config, session, system, io, signal } = opts;
  const client = new Anthropic({ apiKey: opts.apiKey });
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
        tools: TOOLS,
        messages: session.messages,
        thinking: { type: "adaptive" },
        output_config: { effort: config.effort },
        // Cache the growing conversation too, not only the system prefix.
        cache_control: { type: "ephemeral" },
        // On a policy decline, let the API retry on its default fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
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

    // All results go back in a single user message.
    const results: BetaToolResultBlockParam[] = [];
    for (const tool of toolUses) results.push(await executeTool(tool, io, signal));
    session.messages.push({ role: "user", content: results });

    if (signal.aborted) return done("aborted");
  }
  return done("max_steps");
}

async function executeTool(tool: BetaToolUseBlock, io: TurnIO, signal: AbortSignal): Promise<BetaToolResultBlockParam> {
  const error = (content: string): BetaToolResultBlockParam => ({
    type: "tool_result",
    tool_use_id: tool.id,
    is_error: true,
    content,
  });

  if (signal.aborted) return error("Aborted by the user.");
  const schema = TOOL_INPUTS[tool.name as ToolName];
  if (!schema) return error(`Unknown tool: ${tool.name}`);

  // Eager streaming skips server-side validation, so validate before running.
  const parsed = schema.safeParse(tool.input);
  if (!parsed.success) {
    return error(JSON.stringify({ INVALID_INPUT: z.prettifyError(parsed.error), input: tool.input }));
  }

  try {
    const result = await io.callTool(tool.name as ToolName, parsed.data);
    if (isScreenshot(result)) {
      return {
        type: "tool_result",
        tool_use_id: tool.id,
        content: [
          { type: "image", source: { type: "base64", media_type: result.mediaType, data: result.base64 } },
          { type: "text", text: `Screenshot ${result.width}x${result.height}px` },
        ],
      };
    }
    return { type: "tool_result", tool_use_id: tool.id, content: JSON.stringify(result) };
  } catch (err) {
    return error(err instanceof Error ? err.message : String(err));
  }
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
