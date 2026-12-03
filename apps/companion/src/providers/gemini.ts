import { GoogleGenAI, ThinkingLevel, type Content, type FunctionCall, type Part } from "@google/genai";
import type { Effort, ModelInfo } from "@9design/shared";
import { executeTool, MAX_STEPS, zeroUsage, type ToolSpec } from "../tools";
import { newestFirst } from "./openai";
import type { ApiAdapter, TurnResult } from "./types";

/**
 * Google Gemini via the Gen AI SDK (Gemini API with an API key). The model's
 * parts are pushed back verbatim, so thought signatures survive between
 * steps. Screenshots go back as multimodal function responses.
 */

const client = (apiKey: string, baseUrl?: string) =>
  new GoogleGenAI({ apiKey, ...(baseUrl ? { httpOptions: { baseUrl } } : {}) });

const declarations = (tools: ToolSpec[]) => [
  {
    functionDeclarations: tools.map((t) => ({
      name: t.name,
      description: t.description,
      parametersJsonSchema: t.parameters,
    })),
  },
];

/** Gemini 3 takes a thinking level; Gemini 2.5 a token budget. */
function thinkingFor(model: string, effort: Effort) {
  if (/gemini-2\.5/.test(model)) return { thinkingBudget: effort === "low" ? 1024 : 24_576 };
  return { thinkingLevel: effort === "low" ? ThinkingLevel.LOW : ThinkingLevel.HIGH };
}

export const runGeminiTurn: ApiAdapter = async (p) => {
  const ai = client(p.apiKey, p.baseUrl ?? process.env.NINEDESIGN_GEMINI_BASE_URL);
  const contents = p.messages as Content[];
  const usage = zeroUsage();
  let contextTokens = 0;
  const done = (stopReason: string): TurnResult => ({ stopReason, usage, ...(contextTokens ? { contextTokens } : {}) });
  const config = {
    systemInstruction: [p.system.base, p.system.workspace].filter(Boolean).join("\n\n"),
    tools: declarations(p.tools),
    abortSignal: p.signal,
    // Only an effort the user chose for this model: Gemini's own default thinking is dynamic.
    ...(p.explicitEffort ? { thinkingConfig: thinkingFor(p.model, p.explicitEffort) } : {}),
  };

  contents.push({ role: "user", parts: [{ text: p.userText }] });

  for (let step = 0; step < MAX_STEPS; step++) {
    if (p.signal.aborted) return done("aborted");
    const parts: Part[] = [];
    let finish: string | undefined;
    let stepUsage = { input: 0, cached: 0, output: 0 };
    try {
      const stream = await ai.models.generateContentStream({ model: p.model, contents, config });
      for await (const chunk of stream) {
        const candidate = chunk.candidates?.[0];
        for (const part of candidate?.content?.parts ?? []) {
          parts.push(part);
          if (part.text && !part.thought) p.sendText(part.text);
        }
        if (candidate?.finishReason) finish = candidate.finishReason;
        const u = chunk.usageMetadata;
        if (u) {
          // Usage is cumulative per request: keep the latest value of this step.
          const cached = u.cachedContentTokenCount ?? 0;
          stepUsage = {
            input: (u.promptTokenCount ?? 0) - cached,
            cached,
            output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
          };
        }
      }
    } catch (err) {
      if (p.signal.aborted) return done("aborted");
      throw err;
    }
    usage.inputTokens += stepUsage.input;
    usage.cacheReadTokens += stepUsage.cached;
    usage.outputTokens += stepUsage.output;
    contextTokens = stepUsage.input + stepUsage.cached + stepUsage.output;

    if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT" || finish === "BLOCKLIST") return done("refusal");
    const calls = parts.flatMap((part) => (part.functionCall ? [part.functionCall] : []));
    if (finish === "MAX_TOKENS" && calls.length) {
      throw new Error("A tool input was cut off at the output limit. Try asking for a smaller piece of the design.");
    }
    if (parts.length) contents.push({ role: "model", parts });
    if (!calls.length) return done(finish === "MAX_TOKENS" ? "max_tokens" : "end_turn");

    const responses: Part[] = [];
    for (const call of calls) responses.push(await functionResponse(call, p));
    contents.push({ role: "user", parts: responses });
    if (p.signal.aborted) return done("aborted");
    if (p.contextLimit && contextTokens > p.contextLimit) return done("context_limit");
  }
  return done("max_steps");
};

async function functionResponse(call: FunctionCall, p: Parameters<ApiAdapter>[0]): Promise<Part> {
  const name = call.name ?? "";
  const out = await executeTool(name, call.args ?? {}, p.toolContext);
  const base = { ...(call.id ? { id: call.id } : {}), name };
  if (!out.ok) return { functionResponse: { ...base, response: { error: out.error } } };
  if (out.image) {
    return {
      functionResponse: {
        ...base,
        response: { output: out.text },
        parts: [{ inlineData: { mimeType: out.image.mediaType, data: out.image.base64 } }],
      },
    };
  }
  return { functionResponse: { ...base, response: { output: out.text } } };
}

/** Models that can generate content (also verifies the key). */
export async function listGeminiModels(apiKey: string): Promise<ModelInfo[]> {
  const ai = client(apiKey, process.env.NINEDESIGN_GEMINI_BASE_URL);
  const out: ModelInfo[] = [];
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  for await (const m of pager) {
    const id = (m.name ?? "").replace(/^models\//, "");
    if (!id.startsWith("gemini") || !(m.supportedActions ?? []).includes("generateContent")) continue;
    if (/(embedding|image|tts|audio|live|robotics)/i.test(id)) continue;
    out.push({ id, label: m.displayName || id, ...(m.inputTokenLimit ? { contextWindow: m.inputTokenLimit } : {}) });
  }
  return out.sort((a, b) => newestFirst(a.id, b.id));
}
