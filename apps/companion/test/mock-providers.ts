import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Scripted OpenAI Chat Completions and Gemini streamGenerateContent servers.
 * Each POST pops the next scripted reply and streams it as SSE; requests are recorded.
 */

export type MockStep = { text?: string; tool?: { name: string; args: unknown } };

export interface MockProvider {
  url: string;
  requests: Record<string, any>[];
  script(...steps: MockStep[]): void;
  close(): Promise<void>;
}

function serve(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void,
): Promise<{ url: string; close(): Promise<void> }> {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => handler(req, body, res));
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        close: () => new Promise<void>((r) => server.close(() => r())),
      }),
    ),
  );
}

const sse = (res: http.ServerResponse, events: unknown[], done?: string) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`);
  if (done) res.write(`data: ${done}\n\n`);
  res.end();
};

export async function startMockOpenAI(
  models = ["gpt-test-2", "gpt-test-1", "text-embedding-3", "dall-e-3"],
): Promise<MockProvider> {
  const queue: MockStep[] = [];
  const requests: Record<string, any>[] = [];
  const s = await serve((req, body, res) => {
    if (req.headers.authorization !== "Bearer sk-openai-test") {
      res.writeHead(401, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({ error: { message: "Incorrect API key provided", type: "invalid_request_error" } }),
      );
    }
    if (req.method === "GET" && req.url?.startsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          object: "list",
          data: models.map((id) => ({
            id,
            object: "model",
            created: 0,
            owned_by: "x",
            ...(id === "gpt-test-1" ? { context_length: 131072 } : {}),
          })),
        }),
      );
    }
    requests.push(JSON.parse(body));
    const step = queue.shift() ?? { text: "(no script)" };
    const chunk = (delta: unknown, finish: string | null = null) => ({
      id: "c1",
      object: "chat.completion.chunk",
      created: 0,
      model: "m",
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    const events: unknown[] = [];
    if (step.text) events.push(chunk({ role: "assistant", content: step.text }));
    if (step.tool) {
      const args = JSON.stringify(step.tool.args);
      events.push(
        chunk({
          tool_calls: [
            {
              index: 0,
              id: `call_${requests.length}`,
              type: "function",
              function: { name: step.tool.name, arguments: args.slice(0, 5) },
            },
          ],
        }),
      );
      events.push(chunk({ tool_calls: [{ index: 0, function: { arguments: args.slice(5) } }] }));
    }
    events.push(chunk({}, step.tool ? "tool_calls" : "stop"));
    events.push({
      id: "c1",
      object: "chat.completion.chunk",
      created: 0,
      model: "m",
      choices: [],
      usage: {
        prompt_tokens: 50,
        completion_tokens: 7,
        total_tokens: 57,
        prompt_tokens_details: { cached_tokens: 20 },
      },
    });
    sse(res, events, "[DONE]");
  });
  return { url: s.url, requests, script: (...steps) => queue.push(...steps), close: s.close };
}

export async function startMockGemini(): Promise<MockProvider> {
  const queue: MockStep[] = [];
  const requests: Record<string, any>[] = [];
  const s = await serve((req, body, res) => {
    if (req.headers["x-goog-api-key"] !== "gemini-test-key") {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" },
        }),
      );
    }
    if (req.method === "GET" && req.url?.includes("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          models: [
            {
              name: "models/gemini-test-pro",
              displayName: "Gemini Test Pro",
              inputTokenLimit: 1048576,
              supportedGenerationMethods: ["generateContent"],
              supportedActions: ["generateContent"],
            },
            { name: "models/text-embedding-004", displayName: "Embedding", supportedActions: ["embedContent"] },
          ],
        }),
      );
    }
    requests.push({ url: req.url, ...JSON.parse(body) });
    const step = queue.shift() ?? { text: "(no script)" };
    const parts: unknown[] = [];
    if (step.text) parts.push({ text: step.text });
    if (step.tool)
      parts.push({ functionCall: { name: step.tool.name, args: step.tool.args }, thoughtSignature: "sig-123" });
    sse(res, [
      {
        candidates: [{ content: { role: "model", parts }, finishReason: "STOP", index: 0 }],
        usageMetadata: {
          promptTokenCount: 30,
          candidatesTokenCount: 4,
          cachedContentTokenCount: 10,
          totalTokenCount: 34,
        },
      },
    ]);
  });
  return { url: s.url, requests, script: (...steps) => queue.push(...steps), close: s.close };
}
