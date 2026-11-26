import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Minimal scripted Anthropic Messages API: each POST /v1/messages pops the next
 * scripted reply and streams it as SSE. GET /v1/models/* succeeds (key check).
 */

export type Block = { type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown };
export interface Reply {
  blocks: Block[];
  stop?: string;
}

export interface MockAnthropic {
  url: string;
  requests: Record<string, any>[];
  script(...replies: Reply[]): void;
  close(): Promise<void>;
}

export async function startMockAnthropic(): Promise<MockAnthropic> {
  const queue: Reply[] = [];
  const requests: Record<string, any>[] = [];
  let n = 0;

  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.method === "GET" && req.url?.startsWith("/v1/models/")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ id: "claude-opus-5-5", type: "model" }));
      }
      requests.push(JSON.parse(body));
      const reply = queue.shift() ?? { blocks: [{ type: "text", text: "(no script)" }] };
      const events: unknown[] = [
        {
          type: "message_start",
          message: {
            id: `msg_${++n}`,
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [],
            stop_reason: null,
            usage: { input_tokens: 100, output_tokens: 0, cache_read_input_tokens: 40, cache_creation_input_tokens: 0 },
          },
        },
      ];
      reply.blocks.forEach((b, index) => {
        if (b.type === "text") {
          events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
          events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: b.text } });
        } else {
          const json = JSON.stringify(b.input);
          const half = Math.ceil(json.length / 2);
          events.push({ type: "content_block_start", index, content_block: { type: "tool_use", id: `toolu_${n}_${index}`, name: b.name, input: {} } });
          events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: json.slice(0, half) } });
          events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: json.slice(half) } });
        }
        events.push({ type: "content_block_stop", index });
      });
      const stop = reply.stop ?? (reply.blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn");
      events.push({ type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: 20 } });
      events.push({ type: "message_stop" });

      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const e of events) res.write(`event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    script: (...replies) => queue.push(...replies),
    close: () => new Promise((r) => server.close(() => r())),
  };
}
