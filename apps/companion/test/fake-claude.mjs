#!/usr/bin/env node
// Stand-in for the `claude` CLI in tests (NINEDESIGN_CLAUDE_BIN points here).
// It speaks the headless stream-json protocol and, like the real Claude Code,
// calls the 9design MCP server from --mcp-config.
//
// Behaviour knobs (env, read at spawn time):
//   FAKE_CLAUDE_LOG        append one JSON line per run: { args, prompt, cwd, system }
//   FAKE_CLAUDE_LOGGED_OUT "1" → `auth status` reports logged out and -p fails like Claude Code does
//   Prompt containing "DRAW" → calls mcp__9design__render once before answering
//   Prompt containing "HANG" → waits until killed (tests abort)
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const out = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const loggedOut = process.env.FAKE_CLAUDE_LOGGED_OUT === "1";

if (args[0] === "--version") {
  console.log("9.9.9 (Claude Code)");
  process.exit(0);
}
if (args[0] === "auth" && args[1] === "status") {
  // Includes account details on purpose: the companion must drop them.
  console.log(
    JSON.stringify({
      loggedIn: !loggedOut,
      authMethod: "claude.ai",
      subscriptionType: "max",
      email: "someone@example.com",
      orgId: "org-1",
    }),
  );
  process.exit(loggedOut ? 1 : 0);
}

const stdin = readFileSync(0, "utf8")
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const prompt = stdin[0]?.message?.content?.[0]?.text ?? "";
const systemPath = flag("--system-prompt-file");
const mcpPath = flag("--mcp-config");
const sessionId = flag("--session-id") ?? flag("--resume");

if (process.env.FAKE_CLAUDE_LOG) {
  appendFileSync(
    process.env.FAKE_CLAUDE_LOG,
    JSON.stringify({
      args,
      prompt,
      cwd: process.cwd(),
      sawApiKey: ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"].some((k) => k in process.env),
      system: systemPath ? readFileSync(systemPath, "utf8") : null,
      mcp: mcpPath ? JSON.parse(readFileSync(mcpPath, "utf8")) : null,
    }) + "\n",
  );
}

if (loggedOut) {
  out({
    type: "result",
    subtype: "success",
    is_error: true,
    result: "Not logged in · Please run /login",
    session_id: sessionId,
  });
  process.exit(1);
}

out({ type: "system", subtype: "init", session_id: sessionId, tools: [], mcp_servers: [] });

if (prompt.includes("HANG")) {
  setInterval(() => {}, 1000);
} else {
  await main();
}

async function main() {
  if (prompt.includes("DRAW")) {
    out({
      type: "assistant",
      session_id: sessionId,
      parent_tool_use_id: null,
      message: { content: [{ type: "tool_use", id: "t1", name: "mcp__9design__render", input: {} }] },
    });
    const result = await callTool("render", { nodes: [{ id: "root", type: "frame", name: "Card", width: 320 }] });
    out({
      type: "user",
      session_id: sessionId,
      message: { content: [{ type: "tool_result", tool_use_id: "t1", content: JSON.stringify(result) }] },
    });
  }
  const text = prompt.includes("Summarize") ? "SUMMARY: a card was designed." : "Done: made a card.";
  for (const chunk of [text.slice(0, 5), text.slice(5)]) {
    out({
      type: "stream_event",
      session_id: sessionId,
      parent_tool_use_id: null,
      event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: chunk } },
    });
  }
  out({
    type: "assistant",
    session_id: sessionId,
    parent_tool_use_id: null,
    message: { content: [{ type: "text", text }] },
  });
  out({
    type: "result",
    subtype: "success",
    is_error: false,
    result: text,
    stop_reason: "end_turn",
    session_id: sessionId,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 },
  });
}

/** Minimal MCP Streamable HTTP client: the server is stateless with JSON responses. */
async function callTool(name, input) {
  const server = JSON.parse(readFileSync(mcpPath, "utf8")).mcpServers["9design"];
  const res = await fetch(server.url, {
    method: "POST",
    headers: { ...server.headers, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }),
  });
  return res.json();
}
