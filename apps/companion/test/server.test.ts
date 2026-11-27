import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebSocket } from "ws";
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "@9design/shared";
import { loadConfig, type Config } from "../src/config";
import { readMemory } from "../src/memory";
import { startServer } from "../src/server";
import { startMockAnthropic, type MockAnthropic } from "./mockAnthropic";

/** End-to-end: fake plugin (WebSocket client) ⇄ companion ⇄ scripted Anthropic API. */

let api: MockAnthropic;
let wss: Server;
let config: Config;
let url: string;

beforeAll(async () => {
  api = await startMockAnthropic();
  process.env.ANTHROPIC_BASE_URL = api.url;
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
  config = await loadConfig();
  wss = await listen(config);
  url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`;
});

afterAll(async () => {
  wss.close();
  await api.close();
});

async function listen(cfg: Config): Promise<Server> {
  const server = startServer({ ...cfg, port: 0 });
  await new Promise<void>((r) => server.once("listening", () => r()));
  return server;
}

/** A scripted plugin: records every message and answers tool calls with `onTool`. */
class FakePlugin {
  ws: WebSocket;
  received: ServerMessage[] = [];
  private waiters: { pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] = [];

  constructor(
    origin = "null",
    private onTool: (name: string, input: any, source: string) => unknown = () => ({ ok: true }),
    target = url,
  ) {
    this.ws = new WebSocket(target, { origin });
    this.ws.on("message", (d) => {
      const msg = JSON.parse(d.toString()) as ServerMessage;
      this.received.push(msg);
      if (msg.type === "tool_call") {
        this.send({ type: "tool_result", callId: msg.callId, ok: true, result: this.onTool(msg.name, msg.input, msg.source) });
      }
      for (const w of [...this.waiters]) {
        if (w.pred(msg)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          w.resolve(msg);
        }
      }
    });
  }
  open() {
    return new Promise<void>((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) return resolve();
      this.ws.once("open", () => resolve());
      this.ws.once("error", reject);
    });
  }
  send(msg: ClientMessage) {
    this.ws.send(JSON.stringify(msg));
  }
  next<T extends ServerMessage["type"]>(type: T): Promise<Extract<ServerMessage, { type: T }>> {
    const found = this.received.find((m) => m.type === type);
    if (found) {
      this.received.splice(this.received.indexOf(found), 1);
      return Promise.resolve(found as Extract<ServerMessage, { type: T }>);
    }
    return new Promise((resolve) =>
      this.waiters.push({
        pred: (m) => m.type === type,
        resolve: (m) => {
          this.received.splice(this.received.indexOf(m), 1);
          resolve(m as Extract<ServerMessage, { type: T }>);
        },
      }),
    );
  }
  async pair(projectId = "proj-e2e") {
    await this.open();
    this.send({ type: "hello", token: config.token, projectId, protocol: PROTOCOL_VERSION });
    return this.next("hello_ok");
  }
  prompt(text: string, sessionId: string | null = null) {
    this.send({ type: "prompt", sessionId, text, context: { fileName: "Demo", pageName: "Page 1", selection: [] } });
  }
  close() {
    this.ws.close();
  }
}

describe("pairing", () => {
  it("rejects browser origins at the handshake", async () => {
    const p = new FakePlugin("https://evil.example");
    await expect(p.open()).rejects.toThrow(/401/);
  });

  it("rejects a wrong token and an old protocol", async () => {
    const p = new FakePlugin();
    await p.open();
    p.send({ type: "hello", token: "wrong", projectId: "proj", protocol: PROTOCOL_VERSION });
    expect((await p.next("auth_error")).message).toMatch(/token/i);

    const q = new FakePlugin();
    await q.open();
    q.send({ type: "hello", token: config.token, projectId: "proj", protocol: PROTOCOL_VERSION - 1 });
    expect((await q.next("auth_error")).message).toMatch(/Protocol mismatch/);
  });

  it("accepts the right token", async () => {
    const p = new FakePlugin();
    expect(await p.pair()).toMatchObject({ hasApiKey: true, protocol: PROTOCOL_VERSION, mcpUrl: expect.stringMatching(/^http:\/\/localhost:\d+\/mcp$/) });
    p.close();
  });
});

describe("agent turn", () => {
  it("streams text, runs canvas tools with downloaded assets and persists the session", async () => {
    const toolCalls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => {
      toolCalls.push({ name, input });
      return { rootId: "1:2", created: { card: "1:2" }, warnings: [] };
    });
    await p.pair();

    api.script(
      {
        blocks: [
          { type: "text", text: "Drawing." },
          { type: "tool_use", name: "render", input: { nodes: [{ id: "card", type: "frame", width: 320, fill: "$color/surface" }] } },
        ],
      },
      { blocks: [{ type: "text", text: " Done." }] },
    );
    p.prompt("a card");

    const session = await p.next("session");
    const end = await p.next("turn_end");
    expect(end.stopReason).toBe("end_turn");
    expect(end.usage.inputTokens).toBe(200);
    expect(toolCalls).toEqual([{ name: "render", input: { nodes: [{ id: "card", type: "frame", width: 320, fill: "$color/surface" }] } }]);

    // Request shape: model settings, cache breakpoints, fallback, eager tool streaming.
    const req = api.requests.at(-2)!;
    expect(req).toMatchObject({ model: "claude-opus-5-5", thinking: { type: "adaptive" }, fallbacks: "default", cache_control: { type: "ephemeral" } });
    expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(req.tools.map((t: any) => t.name)).toEqual(["render", "update", "get_selection", "screenshot", "get_design_context", "get_page_overview", "load_skill", "remember"]);
    expect(req.tools.every((t: any) => t.eager_input_streaming)).toBe(true);
    expect(req.system[1].text).toContain("- mobile-app:");

    // Second request carries the tool result, appended after the assistant turn.
    const followUp = api.requests.at(-1)!;
    expect(followUp.messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(followUp.messages[2].content[0]).toMatchObject({ type: "tool_result", content: expect.stringContaining("1:2") });

    p.send({ type: "load_session", sessionId: session.session.id });
    const history = await p.next("history");
    expect(history.items.map((i) => i.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    p.close();
  });

  it("returns invalid tool input to the model as an error instead of running it", async () => {
    let ran = false;
    const p = new FakePlugin("null", () => (ran = true));
    await p.pair();
    api.script({ blocks: [{ type: "tool_use", name: "render", input: { nodes: [] } }] }, { blocks: [{ type: "text", text: "ok" }] });
    p.prompt("bad");
    await p.next("turn_end");
    expect(ran).toBe(false);
    const result = api.requests.at(-1)!.messages.at(-1).content[0];
    expect(result).toMatchObject({ type: "tool_result", is_error: true, content: expect.stringContaining("INVALID_INPUT") });
    p.close();
  });

  it("runs local tools: load_skill and remember", async () => {
    const p = new FakePlugin();
    await p.pair("proj-local");
    api.script(
      {
        blocks: [
          { type: "tool_use", name: "load_skill", input: { name: "mobile-app" } },
          { type: "tool_use", name: "remember", input: { scope: "project", text: "Primary color is teal" } },
        ],
      },
      { blocks: [{ type: "text", text: "Noted." }] },
    );
    p.prompt("Our brand is teal, remember that");
    expect((await p.next("notice")).text).toMatch(/Remembered \(project\)/);
    await p.next("turn_end");

    const results = api.requests.at(-1)!.messages.at(-1).content;
    expect(results[0].content).toContain("# Skill: mobile-app");
    expect(await readMemory("project", "proj-local")).toEqual([expect.stringMatching(/^Primary color is teal/)]);

    // Memory now appears in the system prompt of the next turn.
    api.script({ blocks: [{ type: "text", text: "hi" }] });
    p.prompt("next");
    await p.next("turn_end");
    expect(api.requests.at(-1)!.system[1].text).toContain("Primary color is teal");
    p.close();
  });
});

describe("commands and workspace", () => {
  it("/remember writes project memory without calling the model", async () => {
    const p = new FakePlugin();
    await p.pair("proj-cmd");
    const before = api.requests.length;
    p.prompt("/remember Buttons use sentence case");
    expect((await p.next("notice")).text).toContain("Buttons use sentence case");
    expect((await p.next("workspace")).workspace.memory.project[0]).toMatch(/^Buttons use sentence case/);
    expect((await p.next("turn_end")).stopReason).toBe("command");
    expect(api.requests.length).toBe(before);
    p.close();
  });

  it("/init exposes write_project_brief and saves PROJECT.md", async () => {
    const p = new FakePlugin("null", () => ({ pages: [] }));
    await p.pair("proj-init");
    api.script(
      { blocks: [{ type: "tool_use", name: "write_project_brief", input: { markdown: "# Demo app\nA note-taking app for students." } }] },
      { blocks: [{ type: "text", text: "Brief written." }] },
    );
    p.prompt("/init");
    await p.next("turn_end");
    expect(api.requests.at(-2)!.tools.map((t: any) => t.name)).toContain("write_project_brief");

    p.send({ type: "get_workspace" });
    let ws = await p.next("workspace");
    while (!ws.workspace.brief) ws = await p.next("workspace");
    expect(ws.workspace.brief).toContain("note-taking app for students");
    p.close();
  });

  it("/compact summarizes into a new session", async () => {
    const p = new FakePlugin();
    await p.pair("proj-compact");
    api.script({ blocks: [{ type: "text", text: "Made a hero section." }] });
    p.prompt("hero section");
    const first = (await p.next("session")).session;
    await p.next("turn_end");

    api.script({ blocks: [{ type: "text", text: "Goal: landing page. Done: hero." }] });
    p.prompt("/compact", first.id);
    const next = (await p.next("session")).session;
    expect(next.id).not.toBe(first.id);
    expect((await p.next("history")).items[0]!.text).toContain("Goal: landing page");
    expect(api.requests.at(-1)!.tools).toBeUndefined();
    p.close();
  });

  it("rejects unknown commands", async () => {
    const p = new FakePlugin();
    await p.pair();
    p.prompt("/nope");
    expect((await p.next("error")).message).toMatch(/Unknown command/);
    p.close();
  });
});

describe("MCP endpoint (external agents such as Claude Code)", () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = await listen(config); // separate server: no plugin connected yet
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => void server.close());

  async function mcpClient(token = config.token) {
    const client = new Client({ name: "test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    return client;
  }

  it("requires the bearer token and rejects browser origins", async () => {
    const init = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" };
    expect((await fetch(`${base}/mcp`, init)).status).toBe(401);
    const wrong = await fetch(`${base}/mcp`, { ...init, headers: { ...init.headers, authorization: "Bearer nope" } });
    expect(wrong.status).toBe(401);
    const browser = await fetch(`${base}/mcp`, { ...init, headers: { ...init.headers, authorization: `Bearer ${config.token}`, origin: "https://evil.example" } });
    expect(browser.status).toBe(403);
    await expect(mcpClient("wrong-token")).rejects.toThrow();
  });

  it("lists canvas and workspace tools with instructions", async () => {
    const client = await mcpClient();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["render", "update", "screenshot", "get_project_context", "load_skill", "remember", "write_project_brief"]));
    expect(client.getInstructions()).toContain("get_project_context");
    await client.close();
  });

  it("explains when no Figma file is connected", async () => {
    const client = await mcpClient();
    const res = await client.callTool({ name: "get_selection", arguments: {} });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toContain("open the 9design plugin");
    await client.close();
  });

  it("routes tool calls to the plugin the user worked in last", async () => {
    const wsUrl = base.replace("http", "ws");
    const calls: string[] = [];
    const a = new FakePlugin("null", (name, _i, source) => (calls.push(`a:${name}:${source}`), { rootId: "1:1" }), wsUrl);
    const b = new FakePlugin("null", (name, _i, source) => (calls.push(`b:${name}:${source}`), { rootId: "2:2" }), wsUrl);
    await a.pair("proj-mcp-a");
    await b.pair("proj-mcp-b");
    a.send({ type: "focus", context: { fileName: "File A", pageName: "Home", selection: [{ id: "1:5", name: "Hero", type: "FRAME" }] } });
    await new Promise((r) => setTimeout(r, 50));

    const client = await mcpClient();
    const ctx = await client.callTool({ name: "get_project_context", arguments: {} });
    expect(JSON.stringify(ctx.content)).toContain("File A");
    expect(JSON.stringify(ctx.content)).toContain("Hero (FRAME, id 1:5)");

    const res = await client.callTool({ name: "render", arguments: { nodes: [{ id: "root", type: "frame", width: 390 }] } });
    expect(res.isError).toBeFalsy();
    expect(JSON.stringify(res.content)).toContain("1:1");
    expect(calls).toEqual(["a:render:mcp"]);

    const bad = await client.callTool({ name: "render", arguments: { nodes: [] } });
    expect(bad.isError).toBe(true);
    expect(calls).toHaveLength(1);

    const remembered = await client.callTool({ name: "remember", arguments: { scope: "project", text: "Use 12px radius on cards" } });
    expect(remembered.isError).toBeFalsy();
    expect((await a.next("notice")).text).toContain("12px radius");
    expect(await readMemory("project", "proj-mcp-a")).toEqual([expect.stringMatching(/^Use 12px radius on cards/)]);

    await client.close();
    a.close();
    b.close();
  });
});

describe("claude-code engine (the user's own Claude Code, run headless)", () => {
  let server: Server;
  let wsUrl: string;
  let logFile: string;
  const saved = { bin: process.env.NINEDESIGN_CLAUDE_BIN, log: process.env.FAKE_CLAUDE_LOG };

  beforeAll(async () => {
    process.env.NINEDESIGN_CLAUDE_BIN = fileURLToPath(new URL("./fakeClaude.mjs", import.meta.url));
    logFile = join(mkdtempSync(join(tmpdir(), "fake-claude-")), "runs.jsonl");
    process.env.FAKE_CLAUDE_LOG = logFile;
    server = await listen(config);
    wsUrl = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.close();
    process.env.NINEDESIGN_CLAUDE_BIN = saved.bin;
    process.env.FAKE_CLAUDE_LOG = saved.log;
    delete process.env.FAKE_CLAUDE_LOGGED_OUT;
  });

  const runs = (): { args: string[]; prompt: string; cwd: string; system: string | null; mcp: any }[] =>
    existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];

  async function plugin(onTool?: (name: string, input: any, source: string) => unknown) {
    const p = new FakePlugin("null", onTool, wsUrl);
    await p.pair("proj-cc");
    p.send({ type: "set_engine", engine: "claude-code" });
    const engine = await p.next("engine");
    expect(engine).toMatchObject({ engine: "claude-code", claudeCode: { installed: true, loggedIn: true, version: "9.9.9", plan: "max" } });
    // Account details from `claude auth status` never leave the companion.
    expect(JSON.stringify(engine)).not.toMatch(/someone@example\.com|org-1/);
    return p;
  }

  it("runs a turn through Claude Code, which draws via a turn-scoped MCP token", async () => {
    const calls: string[] = [];
    const p = await plugin((name, _i, source) => (calls.push(`${name}:${source}`), { rootId: "9:9" }));
    p.prompt("DRAW a pricing card");
    const end = await p.next("turn_end");
    expect(end).toMatchObject({ stopReason: "end_turn", usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 100 } });
    // The tool call counts as this turn's own work, not as an external MCP client.
    expect(calls).toEqual(["render:agent"]);
    const text = p.received.filter((m) => m.type === "text_delta").map((m: any) => m.text).join("");
    expect(text).toBe("Done: made a card.");

    const [run] = runs();
    expect(run!.args).toEqual(expect.arrayContaining(["-p", "--strict-mcp-config", "--permission-mode", "dontAsk", "--allowedTools", "mcp__9design"]));
    expect(run!.args[run!.args.indexOf("--tools") + 1]).toBe(""); // no Bash, no file tools
    expect(run!.args).toContain("--session-id");
    expect(run!.args).not.toContain("--resume");
    expect(run!.cwd).toContain(join("projects", "proj-cc"));
    expect((run as any).sawApiKey).toBe(false); // the companion's API key never reaches Claude Code
    expect(run!.system).toContain("You are 9design");
    expect(run!.prompt).toContain("<context>");
    const auth = run!.mcp.mcpServers["9design"].headers.Authorization as string;
    expect(auth).not.toContain(config.token); // never the long-lived pairing token
    expect(readdirSync(join(process.env.NINEDESIGN_HOME!, "run"))).toEqual([]); // per-turn files removed

    // The turn token is dead once the turn is over.
    const late = await fetch(run!.mcp.mcpServers["9design"].url, {
      method: "POST",
      headers: { authorization: auth, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(late.status).toBe(401);

    // Second turn resumes the same Claude Code session; history shows both turns.
    const { session } = await p.next("session");
    p.prompt("Make it blue", session.id);
    await p.next("turn_end");
    const second = runs()[1]!;
    expect(second.args[second.args.indexOf("--resume") + 1]).toBe(session.id);
    p.send({ type: "load_session", sessionId: session.id });
    const history = await p.next("history");
    expect(history.items).toEqual([
      { role: "user", text: "DRAW a pricing card" },
      { role: "tool", name: "render" },
      { role: "assistant", text: "Done: made a card." },
      { role: "user", text: "Make it blue" },
      { role: "assistant", text: "Done: made a card." },
    ]);

    // /compact asks Claude Code for a summary (no tools) and starts a new session with it.
    p.send({ type: "prompt", sessionId: session.id, text: "/compact", context: { fileName: "Demo", pageName: "Page 1", selection: [] } });
    expect((await p.next("turn_end")).stopReason).toBe("command");
    const summaryRun = runs()[2]!;
    expect(summaryRun.mcp).toBeNull();
    const compacted = (await p.next("history")).items[0] as { text: string };
    expect(compacted.text).toContain("SUMMARY");
    p.close();
  });

  it("stops Claude Code when the user aborts", async () => {
    const p = await plugin();
    p.prompt("HANG forever");
    await new Promise((r) => setTimeout(r, 300));
    p.send({ type: "abort" });
    expect((await p.next("turn_end")).stopReason).toBe("aborted");
    p.close();
  });

  it("explains when Claude Code is not signed in", async () => {
    const p = await plugin();
    process.env.FAKE_CLAUDE_LOGGED_OUT = "1";
    p.send({ type: "check_claude_code" });
    expect((await p.next("engine")).claudeCode.loggedIn).toBe(false);
    p.prompt("A login screen");
    expect((await p.next("error")).message).toMatch(/not signed in/);
    expect((await p.next("turn_end")).stopReason).toBe("error");
    delete process.env.FAKE_CLAUDE_LOGGED_OUT;
    p.close();
  });
});
