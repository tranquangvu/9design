import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Usage } from "@9design/shared";
import { executeTool, MAX_STEPS, zeroUsage, type ToolSpec } from "../tools";
import type { ApiAdapter, TurnResult } from "./types";

const MAX_JSON_RETRIES = 2;

/** On a policy decline, let the API retry the request on its default fallback model. */
const FALLBACK = () => ({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const });

const toTool = (t: ToolSpec): BetaTool => ({
  name: t.name,
  description: t.description,
  input_schema: t.parameters as BetaTool.InputSchema,
  // Stream large inputs as generated; every input is validated with Zod before running.
  eager_input_streaming: true,
});

/**
 * Claude via the Messages API: adaptive thinking, effort, prompt caching
 * (2 system breakpoints + the growing conversation) and server-side fallback.
 * The transcript keeps content verbatim (thinking blocks included).
 */
export const runAnthropicTurn: ApiAdapter = async (p) => {
  const client = new Anthropic({ apiKey: p.apiKey, ...(p.baseUrl ? { baseURL: p.baseUrl } : {}) });
  const messages = p.messages as BetaMessageParam[];
  const tools = p.tools.map(toTool);
  const system = [
    { type: "text" as const, text: p.system.base, cache_control: { type: "ephemeral" as const } },
    ...(p.system.workspace ? [{ type: "text" as const, text: p.system.workspace, cache_control: { type: "ephemeral" as const } }] : []),
  ];
  const usage = zeroUsage();
  const done = (stopReason: string): TurnResult => ({ stopReason, usage });

  messages.push({ role: "user", content: p.userText });

  let jsonRetries = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    if (p.signal.aborted) return done("aborted");
    const stream = client.beta.messages.stream(
      {
        model: p.model,
        max_tokens: 64000,
        system,
        tools,
        messages,
        thinking: { type: "adaptive" },
        output_config: { effort: p.effort },
        cache_control: { type: "ephemeral" },
        ...FALLBACK(),
      },
      { signal: p.signal },
    );
    stream.on("text", (delta) => p.sendText(delta));

    let message: BetaMessage;
    try {
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (err) {
      if (p.signal.aborted) return done("aborted");
      // Unparseable eager tool input or a dropped connection: re-issue the step.
      if (err instanceof Anthropic.APIError || jsonRetries++ >= MAX_JSON_RETRIES) throw err;
      continue;
    }
    addUsage(usage, message);

    if (message.stop_reason === "refusal") return done("refusal"); // never run tools from a refused turn
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }
    const toolUses = message.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
    if (message.stop_reason === "max_tokens" && toolUses.length > 0) {
      throw new Error("A tool input was cut off at max_tokens. Try asking for a smaller piece of the design.");
    }
    messages.push({ role: "assistant", content: message.content });
    if (toolUses.length === 0) return done(message.stop_reason ?? "end_turn");

    // All results of a step go back in a single user message.
    const results: BetaToolResultBlockParam[] = [];
    for (const use of toolUses) {
      const out = await executeTool(use.name, use.input, p.toolContext);
      if (!out.ok) {
        results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: out.error });
        continue;
      }
      const content: BetaToolResultBlockParam["content"] = out.image
        ? [
            { type: "image", source: { type: "base64", media_type: out.image.mediaType, data: out.image.base64 } },
            { type: "text", text: out.text },
          ]
        : out.text;
      results.push({ type: "tool_result", tool_use_id: use.id, content });
    }
    messages.push({ role: "user", content: results as BetaContentBlockParam[] });
    if (p.signal.aborted) return done("aborted");
  }
  return done("max_steps");
};

function addUsage(usage: Usage, message: BetaMessage) {
  usage.inputTokens += message.usage.input_tokens;
  usage.outputTokens += message.usage.output_tokens;
  usage.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
  usage.cacheWriteTokens += message.usage.cache_creation_input_tokens ?? 0;
}

export const ANTHROPIC_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "best quality" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "fast, strong" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "fastest, cheapest" },
];

export async function verifyAnthropicKey(apiKey: string, model: string, baseUrl?: string): Promise<void> {
  const client = new Anthropic({ apiKey, ...(baseUrl ? { baseURL: baseUrl } : {}) });
  await client.models.retrieve(model);
}
