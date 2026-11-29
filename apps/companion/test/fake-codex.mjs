#!/usr/bin/env node
// Stand-in for the `codex` CLI in tests (NINEDESIGN_CODEX_BIN points here).
// Speaks `codex exec --json` and calls the MCP server from the -c overrides
// with the bearer token from NINEDESIGN_MCP_TOKEN, like the real Codex.
//   FAKE_CODEX_LOG: append { args, prompt, tokenInEnv, sawApiKey } per run
//   Prompt containing "DRAW" → one render call
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("codex-cli 9.1.0");
  process.exit(0);
}
if (args[0] === "login" && args[1] === "status") {
  console.error("Logged in using ChatGPT");
  process.exit(0);
}
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const prompt = readFileSync(0, "utf8");
const cfg = (key) => {
  const kv = args.find((a) => a.startsWith(`${key}=`));
  return kv ? JSON.parse(kv.slice(key.length + 1)) : undefined;
};
const url = cfg("mcp_servers.ninedesign.url");
const resumeAt = args.indexOf("resume");
const threadId = resumeAt >= 0 ? args[resumeAt + 1] : "thread-abc";
if (process.env.FAKE_CODEX_LOG) {
  appendFileSync(
    process.env.FAKE_CODEX_LOG,
    JSON.stringify({
      args,
      prompt,
      tokenInEnv: !!process.env.NINEDESIGN_MCP_TOKEN,
      sawApiKey: "OPENAI_API_KEY" in process.env,
    }) + "\n",
  );
}
out({ type: "thread.started", thread_id: threadId });
out({ type: "turn.started" });
if (prompt.includes("DRAW")) {
  out({
    type: "item.started",
    item: { id: "i0", type: "mcp_tool_call", server: "ninedesign", tool: "render", status: "in_progress" },
  });
  await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.NINEDESIGN_MCP_TOKEN}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "render", arguments: { nodes: [{ id: "root", type: "frame", width: 390 }] } },
    }),
  });
  out({
    type: "item.completed",
    item: { id: "i0", type: "mcp_tool_call", server: "ninedesign", tool: "render", status: "completed" },
  });
}
out({ type: "item.completed", item: { id: "i1", type: "agent_message", text: "Codex made it." } });
out({ type: "turn.completed", usage: { input_tokens: 40, cached_input_tokens: 30, output_tokens: 6 } });
