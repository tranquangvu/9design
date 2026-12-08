import { createHash } from "node:crypto";
import OpenAI from "openai";
import type {
  ChatCompletionChunk,
  ChatCompletionContentPart,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageFunctionToolCall,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import type { ModelInfo } from "@9design/shared";
import { executeTool, MAX_STEPS, parseArgs, zeroUsage, type ToolSpec } from "../tools";
import type { ApiAdapter, ApiTurnParams, TurnResult } from "./types";

/**
 * OpenAI and every OpenAI-compatible endpoint (OpenRouter, DeepSeek, Groq,
 * Together, Mistral, Ollama, LM Studio, vLLM, …) through Chat Completions,
 * the one API they all share. Streaming, function tools, screenshots sent
 * back as image parts.
 */

const toTool = (t: ToolSpec): ChatCompletionTool => ({
  type: "function",
  function: { name: t.name, description: t.description, parameters: t.parameters },
});

interface Options {
  /** Send reasoning_effort (OpenAI reasoning models). Dropped automatically if the model rejects it. */
  reasoning: boolean;
  /** Send prompt_cache_key (OpenAI itself; other endpoints may refuse unknown parameters). */
  cacheKey: boolean;
}

function makeAdapter(opts: Options): ApiAdapter {
  return async (p) => {
    const client = new OpenAI({
      apiKey: p.apiKey || "not-needed",
      ...(p.baseUrl ? { baseURL: p.baseUrl } : {}),
      maxRetries: 2,
    });
    const messages = p.messages as ChatCompletionMessageParam[];
    // System prompt lives at the start of the thread (stable prefix for automatic prompt caching).
    if (messages.length === 0) {
      messages.push({ role: "system", content: [p.system.base, p.system.workspace].filter(Boolean).join("\n\n") });
    }
    const tools = p.tools.map(toTool);
    const usage = zeroUsage();
    let contextTokens = 0;
    const done = (stopReason: string): TurnResult => ({
      stopReason,
      usage,
      ...(contextTokens ? { contextTokens } : {}),
    });
    let extras: Partial<ChatCompletionCreateParamsStreaming> = {
      stream_options: { include_usage: true },
      ...(opts.reasoning ? { reasoning_effort: p.effort } : {}),
      // Requests with the same key go to the same cache: every thread of a project starts with the same
      // system prompt, so the key follows it. Without one, OpenAI's automatic caching hits far less often.
      ...(opts.cacheKey
        ? {
            prompt_cache_key: createHash("sha256")
              .update(`${p.model}\n${String(messages[0]?.content ?? "")}`)
              .digest("hex")
              .slice(0, 32),
          }
        : {}),
    };

    messages.push({ role: "user", content: p.userText });

    for (let step = 0; step < MAX_STEPS; step++) {
      if (p.signal.aborted) return done("aborted");
      let streamed: StepResult;
      try {
        streamed = await streamStep(client, { model: p.model, messages, tools, stream: true, ...extras }, p);
      } catch (err) {
        if (p.signal.aborted) return done("aborted");
        // Some models/endpoints reject optional params: retry once with the bare request.
        if (
          err instanceof OpenAI.BadRequestError &&
          Object.keys(extras).length &&
          /reasoning|stream_options|prompt_cache_key|unsupported|unrecognized/i.test(err.message)
        ) {
          extras = {};
          step--;
          continue;
        }
        throw err;
      }
      usage.inputTokens += streamed.usage.input;
      usage.cacheReadTokens += streamed.usage.cached;
      usage.outputTokens += streamed.usage.output;
      contextTokens = streamed.usage.input + streamed.usage.cached + streamed.usage.output;

      if (streamed.finish === "content_filter") return done("refusal");
      if (streamed.finish === "length" && streamed.toolCalls.length) {
        throw new Error("A tool input was cut off at the output limit. Try asking for a smaller piece of the design.");
      }
      messages.push({
        role: "assistant",
        content: streamed.text || null,
        ...(streamed.toolCalls.length ? { tool_calls: streamed.toolCalls } : {}),
      });
      if (!streamed.toolCalls.length) return done(streamed.finish === "length" ? "max_tokens" : "end_turn");

      // Tool messages can only hold text, so screenshots follow in one user message.
      const images: ChatCompletionContentPart[] = [];
      for (const call of streamed.toolCalls) {
        const out = await executeTool(call.function.name, parseArgs(call.function.arguments), p.toolContext);
        messages.push({ role: "tool", tool_call_id: call.id, content: out.ok ? out.text : `ERROR: ${out.error}` });
        if (out.ok && out.image) {
          images.push({ type: "text", text: `Screenshot from ${call.function.name} (call ${call.id}):` });
          images.push({
            type: "image_url",
            image_url: { url: `data:${out.image.mediaType};base64,${out.image.base64}` },
          });
        }
      }
      if (images.length) messages.push({ role: "user", content: images });
      if (p.signal.aborted) return done("aborted");
      if (p.contextLimit && contextTokens > p.contextLimit) return done("context_limit");
    }
    return done("max_steps");
  };
}

interface StepResult {
  text: string;
  toolCalls: ChatCompletionMessageFunctionToolCall[];
  finish: string | null;
  usage: { input: number; cached: number; output: number };
}

async function streamStep(
  client: OpenAI,
  body: ChatCompletionCreateParamsStreaming,
  p: ApiTurnParams,
): Promise<StepResult> {
  const stream = await client.chat.completions.create(body, { signal: p.signal });
  const result: StepResult = { text: "", toolCalls: [], finish: null, usage: { input: 0, cached: 0, output: 0 } };
  const calls = new Map<number, { id: string; name: string; args: string }>();
  for await (const chunk of stream as AsyncIterable<ChatCompletionChunk>) {
    if (chunk.usage) {
      const cached = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
      result.usage = { input: chunk.usage.prompt_tokens - cached, cached, output: chunk.usage.completion_tokens };
    }
    const choice = chunk.choices[0];
    if (!choice) continue;
    if (choice.delta.content) {
      result.text += choice.delta.content;
      p.sendText(choice.delta.content);
    }
    for (const tc of choice.delta.tool_calls ?? []) {
      const entry = calls.get(tc.index) ?? { id: "", name: "", args: "" };
      if (tc.id) entry.id = tc.id;
      if (tc.function?.name) entry.name += tc.function.name;
      if (tc.function?.arguments) entry.args += tc.function.arguments;
      calls.set(tc.index, entry);
    }
    if (choice.finish_reason) result.finish = choice.finish_reason;
  }
  result.toolCalls = [...calls.entries()]
    .sort(([a], [b]) => a - b)
    .map(([i, c]): ChatCompletionMessageFunctionToolCall => ({
      id: c.id || `call_${i}`,
      type: "function",
      function: { name: c.name, arguments: c.args },
    }));
  return result;
}

export const runOpenAITurn = makeAdapter({ reasoning: true, cacheKey: true });
export const runCompatibleTurn = makeAdapter({ reasoning: false, cacheKey: false });

// ---------- models ----------

/** Ids that are not chat models (audio, images, embeddings, moderation, legacy completions). */
const NOT_CHAT =
  /(embed|whisper|tts|audio|realtime|transcribe|dall-e|image|moderation|davinci|babbage|search|computer-use|sora)/i;

/** List chat models (also verifies the key). */
export async function listOpenAIModels(
  apiKey: string,
  baseUrl: string | undefined,
  filterChat: boolean,
): Promise<ModelInfo[]> {
  const client = new OpenAI({
    apiKey: apiKey || "not-needed",
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    maxRetries: 1,
    timeout: 15_000,
  });
  const windows = new Map<string, number | undefined>();
  for await (const m of client.models.list()) windows.set(m.id, reportedWindow(m));
  return [...windows.keys()]
    .filter((id) => !filterChat || (/^(gpt|o\d|chatgpt)/i.test(id) && !NOT_CHAT.test(id)))
    .sort(newestFirst)
    .map((id) => ({ id, label: id, ...(windows.get(id) ? { contextWindow: windows.get(id)! } : {}) }));
}

/** OpenAI does not list a model's context window; several compatible endpoints do (OpenRouter, Groq, Together). */
function reportedWindow(model: object): number | undefined {
  const m = model as Record<string, unknown>;
  const value = [m.context_length, m.context_window, m.max_context_length].find((v) => typeof v === "number" && v > 0);
  return value as number | undefined;
}

/** Higher version numbers first, then shorter (base) ids before variants. */
export function newestFirst(a: string, b: string): number {
  const c = b.localeCompare(a, undefined, { numeric: true });
  return c !== 0 ? c : a.length - b.length;
}
