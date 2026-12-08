import { claudeProcesses } from "../src/cli/claude-process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebSocket } from "ws";
import {
  DEFAULT_DESIGN_SYSTEM,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ModelRef,
  type ServerMessage,
} from "@9design/shared";
import { loadConfig, type Config } from "../src/config";
import { browserPool, findBrowser } from "../src/html/browser";
import { loadDesignSystem } from "../src/design/system";
import { readExample } from "../src/examples";
import { readMemory } from "../src/memory";
import { workspaceSections } from "../src/prompt";
import { loadGroups, saveGroup } from "../src/responsive";
import { startServer, type ServerOptions } from "../src/server";
import { startMockAnthropic, type MockAnthropic } from "./mock-anthropic";
import { startMockGemini, startMockOpenAI, type MockProvider } from "./mock-providers";

/** End-to-end: fake plugin (WebSocket client) ⇄ companion ⇄ scripted Anthropic API. */

/** render_html tests need a local Chrome-family browser; they are skipped without one. */
const chrome = await findBrowser();
/** A plugin answer to render: Figma ids for every DSL id. */
const rendered = (input: any) => ({
  rootId: "9:1",
  created: Object.fromEntries(input.nodes.map((n: any, i: number) => [n.id, `9:${i + 1}`])),
  warnings: [],
});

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
  await browserPool.close();
});

async function listen(cfg: Config, opts?: ServerOptions): Promise<Server> {
  const server = startServer({ ...cfg, port: 0 }, opts);
  await new Promise<void>((r) => server.once("listening", () => r()));
  return server;
}

/** A scripted plugin: records every message and answers tool calls with `onTool`. */
/** A reply long enough to count as a compaction summary. */
const SUMMARY = `**Goal**: a landing page for a note-taking app for students, desktop 1440. The user wants it "calm, not corporate".
**Canvas**: Frame 12:40 Hero (done), Frame 12:88 Pricing (done, three plans).
**Design decisions**: warm neutral palette, one serif for headings, 8px radius. A dark hero was tried and rejected.
**Feedback**: none open.
**Latest**: pricing was added and accepted.`;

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
        // A throwing onTool is the plugin failing the call (Figma refused it); a promise is a slow call.
        void Promise.resolve()
          .then(() => this.onTool(msg.name, msg.input, msg.source))
          .then(
            (result) => this.send({ type: "tool_result", callId: msg.callId, ok: true, result }),
            (err) => this.send({ type: "tool_result", callId: msg.callId, ok: false, error: (err as Error).message }),
          );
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
  prompt(text: string, sessionId: string | null = null, model: ModelRef | null = null) {
    this.send({
      type: "prompt",
      sessionId,
      text,
      model,
      context: { fileName: "Demo", pageName: "Page 1", selection: [] },
    });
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
    expect(await p.next("auth_error")).toMatchObject({ reason: "token", message: /token/i });

    const q = new FakePlugin();
    await q.open();
    q.send({ type: "hello", token: config.token, projectId: "proj", protocol: PROTOCOL_VERSION - 1 });
    expect((await q.next("auth_error")).message).toMatch(/Protocol mismatch/);
  });

  it("refuses a pairing request when there is nowhere to show a code", async () => {
    const p = new FakePlugin();
    await p.open();
    p.send({ type: "pair_request", protocol: PROTOCOL_VERSION });
    expect(await p.next("auth_error")).toMatchObject({ reason: "unavailable", message: /9design token/ });
    expect(p.received.some((m) => m.type === "pair_pending")).toBe(false);
  });

  describe("pairing with a code shown on the companion's side", () => {
    let shown: { code: string; signal: AbortSignal }[] = [];
    let server: Server;
    let target: string;

    beforeAll(async () => {
      server = await listen(config, {
        showPairingCode: (code, _ms, signal) => void shown.push({ code, signal }),
        pairingCooldownMs: 0,
      });
      target = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => void server.close());

    const request = async () => {
      const p = new FakePlugin("null", undefined, target);
      await p.open();
      p.send({ type: "pair_request", protocol: PROTOCOL_VERSION });
      return p;
    };

    it("never sends the code, and sends the token once the plugin sends the code back", async () => {
      shown = [];
      const p = await request();
      expect(await p.next("pair_pending")).toMatchObject({ codeLength: 6, attempts: 3 });
      const code = shown[0]!.code;
      expect(JSON.stringify(p.received)).not.toContain(code);

      p.send({ type: "pair_code", code });
      const { token } = await p.next("paired");
      expect(token).toBe(config.token);
      expect(shown[0]!.signal.aborted).toBe(true); // the card or dialog comes down
      p.send({ type: "hello", token, projectId: "proj", protocol: PROTOCOL_VERSION });
      expect(await p.next("hello_ok")).toMatchObject({ protocol: PROTOCOL_VERSION });
      p.close();
    });

    it("counts wrong codes down, then refuses", async () => {
      shown = [];
      const p = await request();
      await p.next("pair_pending");
      const wrong = shown[0]!.code === "000000" ? "111111" : "000000";
      p.send({ type: "pair_code", code: wrong });
      expect(await p.next("pair_wrong")).toEqual({ type: "pair_wrong", attemptsLeft: 2 });
      p.send({ type: "pair_code", code: wrong });
      await p.next("pair_wrong");
      p.send({ type: "pair_code", code: wrong });
      expect(await p.next("auth_error")).toMatchObject({ reason: "denied", message: /too many times/ });
      expect(p.received.some((m) => m.type === "paired")).toBe(false);
    });

    it("refuses a code before any request, and both of two requests at the same time", async () => {
      const early = new FakePlugin("null", undefined, target);
      await early.open();
      early.send({ type: "pair_code", code: "123456" });
      expect(await early.next("auth_error")).toMatchObject({ reason: "unpaired" });

      shown = [];
      const a = await request();
      await a.next("pair_pending");
      const b = await request();
      expect(await a.next("auth_error")).toMatchObject({ reason: "denied", message: /same time/ });
      expect(await b.next("auth_error")).toMatchObject({ reason: "denied", message: /same time/ });
      expect(shown).toHaveLength(1);
      expect(shown[0]!.signal.aborted).toBe(true);
    });
  });

  it("accepts the right token", async () => {
    const p = new FakePlugin();
    const hello = await p.pair();
    expect(hello).toMatchObject({
      protocol: PROTOCOL_VERSION,
      mcpUrl: expect.stringMatching(/^http:\/\/localhost:\d+\/mcp$/),
      defaultModel: { provider: "anthropic", model: "claude-opus-5-5" },
    });
    // With a key, the models the API lists, a model newer than the built-in list included.
    const anthropic = hello.providers.find((x) => x.id === "anthropic")!;
    expect(anthropic).toMatchObject({ ready: true, status: "Key saved · 3 models" });
    expect(anthropic.models.map((m) => m.id)).toEqual(["claude-opus-6-0", "claude-opus-5-5", "claude-sonnet-5-5"]);
    expect(anthropic.models[0]).toMatchObject({ label: "Opus 6" });
    expect(anthropic.models[1]).toMatchObject({ label: "Opus 5.5", note: "best quality" });
    // Claude Code offers its aliases (they follow the newest models), then the exact models the key lists.
    expect(hello.providers.find((x) => x.id === "claude-code")!.models.map((m) => m.id)).toEqual([
      "default",
      "opus",
      "fable",
      "sonnet",
      "haiku",
      "claude-opus-6-0",
      "claude-opus-5-5",
      "claude-sonnet-5-5",
    ]);
    expect(hello.providers.find((x) => x.id === "openai")).toMatchObject({ ready: false });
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
          {
            type: "tool_use",
            name: "render",
            input: { nodes: [{ id: "card", type: "frame", width: 320, fill: "$color/surface" }] },
          },
        ],
      },
      { blocks: [{ type: "text", text: " Done." }] },
    );
    p.prompt("a card");

    const session = await p.next("session");
    const end = await p.next("turn_end");
    expect(end.stopReason).toBe("end_turn");
    expect(end.usage.inputTokens).toBe(200);
    expect(toolCalls).toEqual([
      { name: "render", input: { nodes: [{ id: "card", type: "frame", width: 320, fill: "$color/surface" }] } },
    ]);

    // Request shape: model settings, cache breakpoints, fallback, eager tool streaming.
    const req = api.requests.at(-2)!;
    expect(req).toMatchObject({
      model: "claude-opus-5-5",
      thinking: { type: "adaptive" },
      fallbacks: "default",
      cache_control: { type: "ephemeral" },
    });
    expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(req.tools.map((t: any) => t.name)).toEqual([
      "render",
      "update",
      "get_selection",
      "screenshot",
      "get_design_context",
      "get_page_overview",
      "check_design",
      "prototype",
      "motion",
      "duplicate",
      "get_texts",
      "annotate",
      "organize",
      "save_version",
      "audit_design_system",
      "componentize",
      "find_layers",
      "render_html",
      "plan_flow",
      "plan_variants",
      "export_code",
      "export_tokens",
      "draw_diagram",
      "make_chart",
      "view_attachment",
      "read_attachment",
      "read_data",
      "save_brand_asset",
      "brand_from_url",
      "browse_reference",
      "set_design_system",
      "import_tokens",
      "load_skill",
      "read_skill_file",
      "remember",
      "save_example",
      "load_example",
      "write_project_brief",
      "set_stock_photos",
      "plan_design",
    ]);
    // sticky_notes is FigJam-only and refuses in a design file: its schema is not sent here.
    expect(req.tools.map((t: any) => t.name)).not.toContain("sticky_notes");
    expect(req.tools.every((t: any) => t.eager_input_streaming)).toBe(true);
    expect(req.system[1].text).toContain("- mobile-app:");

    // Second request carries the tool result, appended after the assistant turn.
    const followUp = api.requests.at(-1)!;
    expect(followUp.messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(followUp.messages[2].content[0]).toMatchObject({
      type: "tool_result",
      content: expect.stringContaining("1:2"),
    });

    p.send({ type: "load_session", sessionId: session.session.id });
    const history = await p.next("history");
    // The turn drew a frame: its recap ends the session's log.
    expect(history.items.map((i) => i.role)).toEqual(["user", "assistant", "tool", "assistant", "summary"]);
    p.close();
  });

  it("returns invalid tool input to the model as an error instead of running it", async () => {
    let ran = false;
    const p = new FakePlugin("null", () => (ran = true));
    await p.pair();
    api.script(
      { blocks: [{ type: "tool_use", name: "render", input: { nodes: [] } }] },
      { blocks: [{ type: "text", text: "ok" }] },
    );
    p.prompt("bad");
    await p.next("turn_end");
    expect(ran).toBe(false);
    const result = api.requests.at(-1)!.messages.at(-1).content[0];
    expect(result).toMatchObject({
      type: "tool_result",
      is_error: true,
      content: expect.stringContaining("INVALID_INPUT"),
    });
    // The call is already in the transcript: the error repeats only a short head of it.
    expect(result.content).toContain('"inputHead"');
    expect(result.content.length).toBeLessThan(2000);
    p.close();
  });

  it.skipIf(!chrome)("render_html lays HTML out in Chrome and draws it with the render tool", async () => {
    const calls: { name: string; input: any; source: string }[] = [];
    const p = new FakePlugin("null", (name, input, source) => (calls.push({ name, input, source }), rendered(input)));
    await p.pair();
    const html = `<div class="p-6 flex items-center gap-4 bg-white"><span class="text-sm">Total</span><button id="buy" class="px-4 py-2 rounded-lg bg-black text-white">Buy</button></div>`;
    api.script(
      { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 390 } }] },
      { blocks: [{ type: "text", text: "Done." }] },
    );
    p.prompt("a checkout bar");
    await p.next("turn_end");

    expect(calls.map((c) => `${c.name}:${c.source}`)).toEqual(["render:agent"]);
    const nodes = calls[0]!.input.nodes;
    expect(nodes[0]).toMatchObject({
      type: "frame",
      layout: "horizontal",
      width: 390,
      padding: 24,
      gap: 16,
      crossAlign: "center",
      fill: "#FFFFFF",
    });
    expect(nodes.find((n: any) => n.id === "buy")).toMatchObject({ type: "frame", fill: "#000000", radius: 8 });
    const result = api.requests.at(-1)!.messages.at(-1).content[0];
    expect(JSON.parse(result.content)).toEqual({
      rootId: "9:1",
      layers: nodes.length,
      ids: { buy: expect.stringMatching(/^9:/) },
    });
    p.close();
  });

  it.skipIf(!chrome)("draws instead of using stock photos when the user says so", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => (calls.push({ name, input }), rendered(input)));
    await p.pair();
    const photo = `<div class="p-6"><img data-photo="team at a whiteboard" alt="" class="h-40 w-64 object-cover"></div>`;
    const stock = `<div class="p-6"><img src="https://images.unsplash.com/photo-1.jpg" alt="" class="h-40 w-64"></div>`;
    const drawn = `<div class="p-6"><svg data-illustration="team at a whiteboard" viewBox="0 0 64 40" class="h-40 w-64"><rect width="64" height="40" rx="4" fill="#E0E7FF"/></svg></div>`;
    api.script(
      { blocks: [{ type: "tool_use", name: "set_stock_photos", input: { allowed: false } }] },
      { blocks: [{ type: "tool_use", name: "render_html", input: { html: photo, width: 390 } }] },
      { blocks: [{ type: "tool_use", name: "render_html", input: { html: stock, width: 390 } }] },
      { blocks: [{ type: "tool_use", name: "render_html", input: { html: drawn, width: 390 } }] },
      { blocks: [{ type: "text", text: "Done." }] },
    );
    p.prompt("an about section, no Unsplash: draw the images yourself");
    await p.next("turn_end");

    // Only the drawn version reached the canvas.
    expect(calls.map((c) => c.name)).toEqual(["render"]);
    expect(JSON.stringify(calls[0]!.input.nodes)).not.toMatch(/photo\.9design|unsplash/);
    const results = api.requests.slice(-4).map((r: any) => r.messages.at(-1).content[0]);
    expect(results[1]).toMatchObject({
      is_error: true,
      content: expect.stringMatching(/no stock photos.*data-photo "team at a whiteboard"/s),
    });
    expect(results[2]).toMatchObject({ is_error: true, content: expect.stringContaining("images.unsplash.com") });

    // A prompt-scoped rule ends with the user's next message; a project one shows in every turn's context.
    api.script(
      { blocks: [{ type: "tool_use", name: "set_stock_photos", input: { allowed: false, scope: "project" } }] },
      { blocks: [{ type: "text", text: "Noted." }] },
    );
    p.prompt("keep it drawn everywhere");
    await p.next("turn_end");
    const firstMessage = (r: any) => JSON.stringify(r.messages.at(-1).content);
    expect(firstMessage(api.requests.at(-2)!)).not.toContain("Stock photos: off");

    api.script({ blocks: [{ type: "text", text: "Ok." }] });
    p.prompt("next screen");
    await p.next("turn_end");
    expect(firstMessage(api.requests.at(-1)!)).toContain("Stock photos: off for this project");
    p.close();
  });

  it.skipIf(!chrome)("render_html with breakpoints draws one frame per width, side by side", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => (calls.push({ name, input }), rendered(input)));
    await p.pair();
    const html = `<div data-name="Pricing" class="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6">${'<div class="h-40 rounded-xl bg-slate-200"></div>'.repeat(3)}</div>`;
    api.script(
      { blocks: [{ type: "tool_use", name: "render_html", input: { html, breakpoints: [1440, 768, 390] } }] },
      { blocks: [{ type: "text", text: "Done." }] },
    );
    p.prompt("a responsive pricing section");
    await p.next("turn_end");
    expect(calls.map((c) => [c.input.nodes[0].name, c.input.nodes[0].width, c.input.beside?.side])).toEqual([
      ["Pricing · Desktop", 1440, undefined],
      ["Pricing · Tablet", 768, "right"],
      ["Pricing · Mobile", 390, "right"],
    ]);
    expect(calls[2]!.input.beside.id).toBe("9:1");
    const result = JSON.parse(api.requests.at(-1)!.messages.at(-1).content[0].content);
    expect(result.versions).toEqual([
      { width: 1440, rootId: "9:1" },
      { width: 768, rootId: "9:1" },
      { width: 390, rootId: "9:1" },
    ]);
    p.close();
  });

  it.skipIf(!chrome)(
    "redraws a responsive group in place and gives the model its source when a version is selected",
    async () => {
      const calls: { name: string; input: any }[] = [];
      let next = 0;
      const p = new FakePlugin("null", (name, input) => {
        calls.push({ name, input });
        if (name === "nodes_exist") return { existing: input.ids };
        if (name === "get_selection") return { nodes: [], html: [{ id: "20:2", html: "<div>edited</div>" }] };
        return { ...rendered(input), rootId: `20:${++next}` };
      });
      await p.pair("proj-group");
      const html = `<div data-name="Hero" class="p-6 lg:p-16"><h1 class="text-3xl lg:text-6xl">Calm</h1></div>`;
      api.script(
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, breakpoints: [1440, 390] } }] },
        { blocks: [{ type: "text", text: "Done." }] },
        {
          blocks: [
            {
              type: "tool_use",
              name: "render_html",
              input: { html: html.replace("Calm", "Calmer"), breakpoints: [1440, 390], replaceId: "20:2" },
            },
          ],
        },
        { blocks: [{ type: "text", text: "Done." }] },
      );
      p.prompt("a hero");
      await p.next("turn_end");
      p.send({
        type: "prompt",
        sessionId: null,
        text: "make it calmer",
        model: null,
        context: {
          fileName: "Demo",
          pageName: "Page 1",
          selection: [{ id: "20:2", name: "Hero · Mobile", type: "FRAME" }],
        },
      });
      await p.next("turn_end");
      const renders = calls.filter((c) => c.name === "render");
      expect(renders.map((r) => [r.input.replaceId, r.input.beside?.id])).toEqual([
        [undefined, undefined],
        [undefined, "20:1"],
        ["20:1", undefined],
        ["20:2", undefined],
      ]);
      // The second prompt carried the shared source for the selected version.
      const prompt = api.requests
        .map((r: any) => JSON.stringify(r.messages.at(-1).content))
        .find((t: string) => t.includes("make it calmer"))!;
      expect(prompt).toContain('<responsive_source frame=\\"20:2\\">');
      expect(prompt).toContain("breakpoints [1440, 390]");
      p.close();
    },
  );

  it.skipIf(!chrome)("render_html on a device draws the system bars as fixed layers", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => (calls.push({ name, input }), rendered(input)));
    await p.pair();
    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "render_html",
            input: {
              html: `<div class="pt-(--safe-top) px-4"><h1 class="text-3xl font-bold">Today</h1></div>`,
              device: "android",
            },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Done." }] },
    );
    p.prompt("an android home screen");
    await p.next("turn_end");
    const nodes = calls[0]!.input.nodes;
    expect(nodes[0]).toMatchObject({ width: 412, height: 917 });
    expect(nodes.filter((n: any) => n.fixed).map((n: any) => n.name)).toEqual(["Status bar", "Gesture handle"]);
    expect(JSON.parse(api.requests.at(-1)!.messages.at(-1).content[0].content).device).toMatch(
      /Android \(Pixel\) 412×917/,
    );
    p.close();
  });

  it("edits a selection: the prompt carries its HTML, and render_html replaces it at its own width", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "get_selection") {
        return {
          nodes: [
            {
              id: "5:1",
              parent: null,
              name: "Hero",
              type: "frame",
              layout: "vertical",
              gap: 24,
              padding: 48,
              width: 960,
              height: "hug",
              fill: "#FFFFFF",
            },
            {
              id: "5:2",
              parent: "5:1",
              name: "Title",
              type: "text",
              text: "Ship faster",
              fontSize: 48,
              fontWeight: 700,
              width: "hug",
            },
          ],
          truncated: false,
          // What the selection already does when the prototype runs: the HTML cannot carry a Figma
          // reaction, so it comes with the selection and the model keeps or changes it on purpose.
          interactions: [
            { nodeId: "5:3", layer: "Cta", trigger: "click", action: "navigate", targetId: "6:1", target: "Checkout" },
          ],
        };
      }
      if (name === "node_info") return { nodes: [{ id: "5:1", name: "Hero", type: "FRAME", width: 960, height: 300 }] };
      return rendered(input);
    });
    await p.pair("proj-select");
    const tools = chrome
      ? [
          {
            type: "tool_use",
            name: "render_html",
            input: {
              html: `<div class="p-12"><h1 class="text-5xl font-bold">Ship faster</h1></div>`,
              replaceId: "5:1",
            },
          },
        ]
      : [{ type: "tool_use", name: "update", input: { changes: [{ id: "5:2", set: { text: "Ship much faster" } }] } }];
    api.script({ blocks: tools }, { blocks: [{ type: "text", text: "Done." }] });
    p.send({
      type: "prompt",
      sessionId: null,
      text: "make the title bolder",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "5:1", name: "Hero", type: "FRAME" }] },
    });
    const { session } = await p.next("session");
    await p.next("turn_end");

    expect(calls[0]).toMatchObject({ name: "get_selection" });
    const first = api.requests.at(-2)!.messages[0].content;
    const text = typeof first === "string" ? first : first.map((b: any) => b.text ?? "").join("");
    expect(text).toContain("<selected_layers>");
    expect(text).toContain(
      '<div class="flex flex-col items-start gap-6 p-12 w-[960px] bg-[#FFFFFF]" data-figma-id="5:1" data-name="Hero">',
    );
    expect(text).toContain('data-figma-id="5:2">Ship faster</p>');
    expect(text).toContain('<!-- "Cta" 5:3: click → navigate to "Checkout" (6:1) -->');
    expect(text).toContain("change them with the prototype tool");
    if (chrome) {
      expect(calls.map((c) => c.name)).toEqual(["get_selection", "node_info", "render"]);
      expect(calls[2]!.input.replaceId).toBe("5:1");
      expect(calls[2]!.input.nodes[0]).toMatchObject({ width: 960, name: "Hero" });
    }

    // The next prompt on the same selection, unchanged: the thread has its HTML already.
    api.script({ blocks: [{ type: "text", text: "Sure." }] });
    p.send({
      type: "prompt",
      sessionId: session.id,
      text: "and the subtitle?",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "5:1", name: "Hero", type: "FRAME" }] },
    });
    await p.next("turn_end");
    const again = JSON.stringify(api.requests.at(-1)!.messages.at(-1));
    expect(again).toContain("Unchanged since the <selected_layers>");
    expect(again).not.toContain("Ship faster");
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
          // Loaded again in the same conversation: not its text a second time.
          { type: "tool_use", name: "load_skill", input: { name: "mobile-app" } },
        ],
      },
      { blocks: [{ type: "text", text: "Noted." }] },
    );
    p.prompt("Our brand is teal, remember that");
    expect((await p.next("notice")).text).toMatch(/Remembered \(project\)/);
    await p.next("turn_end");

    const results = api.requests.at(-1)!.messages.at(-1).content;
    expect(results[0].content).toContain("# Skill: mobile-app");
    expect(results[2].content).toMatch(/already loaded earlier in this conversation/);
    expect(await readMemory("project", "proj-local")).toEqual([expect.stringMatching(/^Primary color is teal/)]);

    // Memory now appears in the system prompt of the next turn.
    api.script({ blocks: [{ type: "text", text: "hi" }] });
    p.prompt("next");
    await p.next("turn_end");
    expect(api.requests.at(-1)!.system[1].text).toContain("Primary color is teal");
    p.close();
  });
});

describe("onboarding", () => {
  it("shows the first-run steps until the user finishes them, then never again on this computer", async () => {
    const p = new FakePlugin("null", (_name, input) => rendered(input));
    await p.pair("proj-onboarding");
    p.send({ type: "get_workspace" });
    expect((await p.next("workspace")).workspace.onboarded).toBe(false);

    p.send({ type: "finish_onboarding" });
    expect((await p.next("workspace")).workspace.onboarded).toBe(true);
    p.close();

    // Another file on the same computer: done already.
    const other = new FakePlugin("null", (_name, input) => rendered(input));
    await other.pair("proj-onboarding-2");
    other.send({ type: "get_workspace" });
    expect((await other.next("workspace")).workspace.onboarded).toBe(true);
    other.close();
  });
});

describe("design system setup", () => {
  // A local Iconify stand-in (icons become components only when they download): every icon is a small square.
  const iconify = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "image/svg+xml" });
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="20" height="20" x="2" y="2"/></svg>',
    );
  });
  beforeAll(async () => {
    await new Promise<void>((r) => iconify.listen(0, "127.0.0.1", () => r()));
    process.env.NINEDESIGN_ICONIFY_URL = `http://127.0.0.1:${(iconify.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    process.env.NINEDESIGN_ICONIFY_URL = "http://127.0.0.1:9";
    await new Promise<void>((r) => iconify.close(() => r()));
  });

  it("saves it, writes it into the file (variables, text styles, style guide) and puts it in the system prompt", async () => {
    const calls: { name: string; input: any }[] = [];
    let made = 0;
    const p = new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "apply_design_system") return { variables: 38, textStyles: 11, warnings: [] };
      if (name === "nodes_exist") return { existing: input.ids };
      if (name === "swap_components") return { swapped: 0, removed: 1 };
      if (name === "wire_states") return { wired: 6 };
      if (name === "use_page") return { previous: "Page 1" };
      // Frames marked as components come back as component sets with fresh ids.
      const names = [...new Set(input.nodes.filter((n: any) => n.component).map((n: any) => n.component))] as string[];
      const sets = names.map((n) => ({
        name: n,
        id: `c${made}:${n}`,
        properties:
          n === "Button"
            ? {
                Variant: { type: "VARIANT", options: ["Default", "Outline"] },
                Size: { type: "VARIANT", options: ["Default", "Icon"] },
                "Label#9:1": { type: "TEXT" },
                "Leading#9:2": { type: "INSTANCE_SWAP" },
                "Leading icon#9:3": { type: "BOOLEAN" },
              }
            : {},
      }));
      made++;
      return { ...rendered(input), components: sets };
    });
    await p.pair("proj-ds");
    p.send({ type: "get_workspace" });
    expect((await p.next("workspace")).workspace.designSystem).toBeNull();

    p.send({
      type: "set_design_system",
      system: { ...DEFAULT_DESIGN_SYSTEM, style: "nova", accent: "blue" },
      apply: true,
    });
    const { workspace } = await p.next("workspace");
    expect(calls[0]).toMatchObject({
      name: "apply_design_system",
      input: { collection: "Theme", modes: ["Light", "Dark"] },
    });
    expect(calls[0]!.input.colors.find((c: any) => c.name === "primary").values[0]).toBe("#1447E6");
    if (chrome) {
      // Icon components first, then the component sheet (buttons with icon slots), then the style guide.
      // (Icons the style guide shows beyond the default set are made just before it.)
      const renders = calls.filter((c) => c.name === "render");
      const [icons, components] = renders;
      const guide = renders.at(-1);
      expect(icons!.input.nodes.filter((n: any) => n.component).map((n: any) => n.component)).toContain(
        "Icon / lucide:arrow-right",
      );
      const slot = components!.input.nodes.find((n: any) => n.type === "instance" && n.swap === "Leading");
      expect(slot).toMatchObject({
        toggle: "Leading icon",
        visible: false,
        componentId: expect.stringMatching(/^c0:Icon \/ lucide:/),
      });
      expect(components!.input.nodes.some((n: any) => n.variant?.includes("Size=Icon"))).toBe(true);
      expect(calls.find((c) => c.name === "wire_states")!.input.setIds).toEqual(
        expect.arrayContaining(["c1:Button", "c1:Tab", "c1:Chip"]),
      );
      expect(components).toMatchObject({ name: "render", input: { page: "Design System", mode: "Light" } });
      const marked = components!.input.nodes.filter((n: any) => n.component);
      expect(new Set(marked.map((n: any) => n.component))).toEqual(
        new Set([
          "Button",
          "Badge",
          "Input",
          "Checkbox",
          "Switch",
          "Avatar",
          "Kbd",
          "Separator",
          "Alert",
          "Radio",
          "Chip",
          "Tab",
          "Nav item",
          "Menu item",
          "Pagination item",
          "Tooltip",
          "Progress",
          "Skeleton",
          "Toast",
          "Dialog",
          "Textarea",
          "Select",
          "Slider",
          "Breadcrumb item",
          "Accordion row",
        ]),
      );
      expect(guide).toMatchObject({ name: "render", input: { page: "Design System" } });
      expect(guide!.input.nodes.some((n: any) => n.type === "instance" && n.componentId === "c1:Button")).toBe(true);
      expect(workspace.designSystem).toMatchObject({
        styleGuideId: "9:1",
        componentsId: "9:1",
        components: expect.arrayContaining([expect.objectContaining({ name: "Button" })]),
      });
      expect((await p.next("notice")).text).toMatch(/38 variables, 11 text styles, 25 components, and a style guide/);

      // Applying again swaps existing instances over to the new components.
      calls.length = 0;
      p.send({ type: "set_design_system", system: { ...DEFAULT_DESIGN_SYSTEM, style: "maia" }, apply: true });
      await p.next("workspace");
      const swap = calls.find((c) => c.name === "swap_components");
      expect(swap!.input).toMatchObject({
        from: expect.arrayContaining(["c1:Button"]),
        to: expect.arrayContaining([expect.stringMatching(/^c\d+:Button$/)]),
        removeIds: ["9:1"],
      });
      expect(swap!.input.to).not.toContain("c1:Button");
      await p.next("notice");
    } else {
      expect((await p.next("error")).message).toMatch(/skipped/);
    }
    expect(workspace.designSystem).toMatchObject({
      system: { style: "nova", accent: "blue" },
      appliedAt: expect.any(String),
    });

    // DSL from the model is kept on the Tailwind spacing scale.
    calls.length = 0;
    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "render",
            input: { nodes: [{ id: "a", type: "frame", gap: 18, padding: [13, 22, 0, 7] }] },
          },
        ],
      },
      { blocks: [{ type: "text", text: "ok" }] },
    );
    p.prompt("a box");
    await p.next("turn_end");
    expect(calls.at(-1)!.input.nodes[0]).toMatchObject({ gap: 16, padding: [12, 20, 0, 6] }); // ties go to the smaller step

    // The agent designs with it.
    api.script({ blocks: [{ type: "text", text: "ok" }] });
    p.prompt("a settings page");
    await p.next("turn_end");
    const system = api.requests.at(-1)!.system[1].text;
    expect(system).toContain("# Design system");
    expect(system).toMatch(/Style \(web pages\): (Nova|Maia)/);
    expect(system).toContain("Tailwind scale");
    expect(system).toContain("ds-btn");

    p.send({ type: "set_design_system", system: { style: "nope" } as any, apply: false });
    expect((await p.next("error")).message).toMatch(/Invalid design system/);
    p.close();
  });

  const NO_FILE_SYSTEM = { colors: 0, textStyles: 0, components: 0, libraryComponents: 0 };
  const c = <T>(key: T, count: number) => ({ key, count });
  const NO_DESIGNS = {
    texts: 0,
    frames: 0,
    fonts: [],
    headingFonts: [],
    textColors: [],
    fills: [],
    backgrounds: [],
    strokes: [],
    radii: [],
  };
  /** Screens in Manrope with an indigo brand, 8px radius, no design system. */
  const STYLED_DESIGNS = {
    texts: 120,
    frames: 4,
    fonts: [c("Manrope", 3000)],
    headingFonts: [c("Manrope", 400)],
    textColors: [c("#111827", 2500), c("#6b7280", 600)],
    fills: [c("#ffffff", 40), c("#4f46e5", 20)],
    backgrounds: [c("#ffffff", 4)],
    strokes: [c("#e5e7eb", 30)],
    radii: [c(8, 40)],
  };
  const dsPlugin = (
    calls: { name: string; input: any }[],
    fileSystem = NO_FILE_SYSTEM,
    applyError?: string,
    designs: object = NO_DESIGNS,
  ) =>
    new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "file_design_system") return fileSystem;
      if (name === "survey_designs") return designs;
      if (name === "apply_design_system") {
        if (applyError) throw new Error(applyError);
        return { variables: 93, textStyles: 52, warnings: [] };
      }
      if (name === "nodes_exist") return { existing: input.ids };
      if (name === "wire_states") return { wired: 0 };
      if (name === "use_page") return { previous: "Page 1" };
      return rendered(input);
    });

  it("asks the model to set one up when there is none, and set_design_system applies it inside the turn", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = dsPlugin(calls);
    await p.pair("proj-ds-model");
    const start = api.requests.length;
    const choices = {
      brandColor: "#1F4D3A",
      font: "Inter",
      radius: 0.75,
      // Exact colors from a brand guide: kept as overrides of the generated tokens.
      overrides: { light: { background: "#FAF7F2", destructive: "#D14751" } },
    };
    api.script(
      // A first system is the model's own choice: it may not leave parts of it to a default.
      { blocks: [{ type: "tool_use", name: "set_design_system", input: choices }] },
      {
        blocks: [
          {
            type: "tool_use",
            name: "set_design_system",
            input: { ...choices, baseColor: "stone", mode: "light", style: "maia", icons: "phosphor" },
          },
        ],
      },
      { blocks: [{ type: "text", text: "set up" }] },
    );
    p.prompt("a landing page for a yoga studio");
    await p.next("turn_end");
    const incomplete = api.requests[start + 1]!.messages.at(-1).content[0];
    expect(incomplete).toMatchObject({
      is_error: true,
      content: expect.stringContaining("baseColor, mode, style, icons missing"),
    });
    expect(api.requests[start]!.system[1].text).toContain("# Design system (none yet)");
    // A new project reads the user's materials first and records their rules in the brief.
    expect(api.requests[start]!.system[1].text).toMatch(/Read everything first.*view_attachment.*write_project_brief/s);
    // Applied during the turn (not deferred to after it), and the model gets the tokens back right away.
    expect(calls.find((c) => c.name !== "use_page")).toMatchObject({ name: "apply_design_system" });
    // The style guide is drawn in the background: the user is put back on their page for the design.
    expect(calls[0]).toMatchObject({ name: "use_page", input: {} });
    expect(calls.at(-1)).toMatchObject({ name: "use_page", input: { name: "Page 1" } });
    const result = api.requests[start + 2]!.messages.at(-1).content[0];
    expect(result).toMatchObject({
      type: "tool_result",
      content: expect.stringContaining("# Design system (set up by the user"),
    });
    expect(result.is_error).toBeFalsy();
    const saved = (await loadDesignSystem("proj-ds-model"))!.system;
    expect(saved).toMatchObject({ brandColor: "#1F4D3A", radius: 0.75, style: "maia", icons: "phosphor" });
    expect(saved.overrides).toEqual({ light: { background: "#FAF7F2", destructive: "#D14751" } });
    p.close();
  });

  it.skipIf(!chrome)(
    "makes data-shared blocks one component reused across pages, and swaps icons into Button instances",
    async () => {
      const calls: { name: string; input: any }[] = [];
      let made = 0;
      const p = new FakePlugin("null", (name, input) => {
        calls.push({ name, input });
        if (name === "apply_design_system") return { variables: 93, textStyles: 52, warnings: [] };
        if (name === "nodes_exist") return { existing: input.ids };
        if (name === "wire_states" || name === "swap_components") return {};
        if (name === "use_page") return { previous: "Page 1" };
        if (name === "componentize")
          return { componentId: input.componentId ?? `main:${input.name}`, instances: input.ids.length, warnings: [] };
        const names = [
          ...new Set(input.nodes.filter((n: any) => n.component).map((n: any) => n.component)),
        ] as string[];
        const sets = names.map((n) => ({
          name: n,
          id: `c${made}:${n}`,
          properties:
            n === "Button"
              ? {
                  Variant: { type: "VARIANT", options: ["Default", "Outline", "Ghost"] },
                  Size: { type: "VARIANT", options: ["Sm", "Default", "Lg", "Icon"] },
                  State: { type: "VARIANT", options: ["Default"] },
                  "Label#9:1": { type: "TEXT" },
                  "Trailing#9:2": { type: "INSTANCE_SWAP" },
                  "Trailing icon#9:3": { type: "BOOLEAN" },
                }
              : {},
        }));
        made++;
        return { ...rendered(input), components: sets };
      });
      await p.pair("proj-shared");
      p.send({ type: "set_design_system", system: DEFAULT_DESIGN_SYSTEM, apply: true });
      await p.next("workspace");
      calls.length = 0;

      const page = (title: string) =>
        `<div class="flex flex-col"><header data-shared="Header" class="flex items-center justify-between px-6 py-4 bg-background border-b border-border"><span class="font-semibold">Quill</span><a class="text-sm">Pricing</a></header><main class="p-6 flex flex-col gap-4"><h1 class="text-2xl">${title}</h1><button class="ds-btn ds-btn-outline">Next<iconify-icon icon="lucide:mail-plus"></iconify-icon></button></main></div>`;
      api.script(
        { blocks: [{ type: "tool_use", name: "render_html", input: { html: page("Page A"), width: 800 } }] },
        { blocks: [{ type: "tool_use", name: "render_html", input: { html: page("Page B"), width: 800 } }] },
        { blocks: [{ type: "text", text: "done" }] },
      );
      p.prompt("two pages");
      await p.next("turn_end");
      // Page A: the header becomes a component kept on the Design System page; page B reuses it.
      const componentize = calls.filter((c) => c.name === "componentize");
      expect(componentize[0]!.input).toMatchObject({ name: "Header", page: "Design System" });
      // With the page too: a header drawn with another layout would get a component of its own.
      expect(componentize[1]!.input).toMatchObject({
        name: "Header",
        componentId: "main:Header",
        page: "Design System",
      });
      // The icon became a component first (once), then the Button's trailing slot swaps it in.
      const iconRenders = calls.filter(
        (c) => c.name === "render" && c.input.nodes.some((n: any) => n.component === "Icon / lucide:mail-plus"),
      );
      expect(iconRenders).toHaveLength(1);
      const designs = calls.filter((c) => c.name === "render" && !c.input.page);
      const button = designs[0]!.input.nodes.find(
        (n: any) => n.type === "instance" && n.properties?.["Label#9:1"] === "Next",
      );
      expect(button.properties).toMatchObject({
        Variant: "Outline",
        "Trailing icon#9:3": true,
        "Trailing#9:2": expect.stringMatching(/Icon \/ lucide:mail-plus/),
      });
      const results = api.requests.slice(-2).map((r) => r.messages.at(-1).content[0].content as string);
      expect(results[0]).toContain('"sharedComponents"');
      expect(results[1]).toContain('"reused":true');
      p.close();
    },
  );

  it("lets a prompt sent while the panel writes the design system wait for it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const order: string[] = [];
    const p = new FakePlugin("null", async (name, input) => {
      order.push(name);
      if (name === "apply_design_system") {
        await gate;
        return { variables: 93, textStyles: 52, warnings: [] };
      }
      if (name === "nodes_exist") return { existing: input.ids };
      if (name === "use_page") return { previous: "Page 1" };
      return { ...rendered(input), components: [] };
    });
    await p.pair("proj-apply-wait");
    p.send({ type: "set_design_system", system: DEFAULT_DESIGN_SYSTEM, apply: true });
    await vi.waitFor(() => expect(order).toContain("apply_design_system"));

    api.script({ blocks: [{ type: "text", text: "done" }] });
    const before = api.requests.length;
    p.prompt("a pricing page");
    const waiting = await p.next("notice");
    expect(waiting.text).toMatch(/Waiting for the design system/);
    expect(api.requests.length).toBe(before);

    release();
    await p.next("turn_end");
    expect(api.requests.length).toBe(before + 1);
    p.close();
  });

  it.skipIf(!chrome)("reports the live id when the whole design is the shared block", async () => {
    const p = new FakePlugin("null", (name, input) => {
      if (name === "apply_design_system") return { variables: 93, textStyles: 52, warnings: [] };
      if (name === "nodes_exist") return { existing: input.ids };
      if (name === "use_page") return { previous: "Page 1" };
      // The shared root (9:1) moves to the Design System page; an instance takes its place.
      if (name === "componentize")
        return {
          componentId: "main:Card",
          instances: 1,
          moved: Object.fromEntries(input.ids.map((id: string) => [id, `I${id}`])),
          warnings: [],
        };
      return { ...rendered(input), components: [] };
    });
    await p.pair("proj-shared-root");
    p.send({ type: "set_design_system", system: DEFAULT_DESIGN_SYSTEM, apply: true });
    await p.next("workspace");

    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "render_html",
            input: {
              html: '<div data-shared="Card" class="flex flex-col gap-2 p-6"><h2>Letters</h2></div>',
              width: 480,
            },
          },
        ],
      },
      { blocks: [{ type: "text", text: "done" }] },
    );
    p.prompt("a card");
    await p.next("turn_end");
    const result = JSON.parse(api.requests.at(-1)!.messages.at(-1).content[0].content as string);
    expect(result.rootId).toBe("I9:1");
    p.close();
  });

  it("keeps a file's own design system: no default, a prompt that says so, set_design_system refused", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls, { colors: 24, textStyles: 9, components: 14, libraryComponents: 3 });
      await p.pair("proj-ds-own");
      const start = api.requests.length;
      api.script(
        { blocks: [{ type: "tool_use", name: "set_design_system", input: { font: "Inter" } }] },
        { blocks: [{ type: "text", text: "ok" }] },
      );
      p.prompt("a settings page");
      expect((await p.next("notice")).text).toMatch(/already has its own design system \(24 colors, 9 text styles/);
      await p.next("turn_end");

      expect(calls.filter((c) => c.name === "file_design_system")).toHaveLength(1);
      expect(calls.some((c) => c.name === "apply_design_system")).toBe(false);
      expect(api.requests[start]!.system[1].text).toContain("# Design system (the file's own)");
      const refused = api.requests[start + 1]!.messages.at(-1).content[0];
      expect(refused.is_error).toBe(true);
      expect(refused.content).toMatch(/own design system/);

      p.send({ type: "get_workspace" });
      expect((await p.next("workspace")).workspace.fileDesignSystem).toMatchObject({
        detected: true,
        summary: { libraryComponents: 3 },
      });
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it("leaves a file without a design system of its own to the default", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls, { colors: 2, textStyles: 1, components: 0, libraryComponents: 0 });
      await p.pair("proj-ds-bare");
      const start = api.requests.length;
      api.script({ blocks: [{ type: "text", text: "ok" }] });
      p.prompt("hello");
      await p.next("turn_end");
      expect(api.requests[start]!.system[1].text).toContain("# Design system (none yet)");
      // A new project reads the user's materials first and records their rules in the brief.
      expect(api.requests[start]!.system[1].text).toMatch(
        /Read everything first.*view_attachment.*write_project_brief/s,
      );
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it("learns the style of existing designs when the file has no design system", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls, NO_FILE_SYSTEM, undefined, STYLED_DESIGNS);
      await p.pair("proj-ds-learn");
      const start = api.requests.length;
      api.script({ blocks: [{ type: "text", text: "ok" }] });
      p.prompt("add a billing page");
      await p.next("turn_end");

      const system = api.requests[start]!.system[1].text as string;
      expect(system).toContain("# Design system (none yet)");
      expect(system).toContain("# Existing designs (their style)");
      expect(system).toContain("- Fonts: Manrope");
      expect(system).toContain("- Brand / accent color: #4F46E5");

      p.send({ type: "get_workspace" });
      expect((await p.next("workspace")).workspace.learnedDesignSystem).toMatchObject({
        font: "Manrope",
        brandColor: "#4F46E5",
        radius: 0.5,
      });
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it("keeps the file's system when the user says so, and applying one from the panel ends that", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = dsPlugin(calls);
    await p.pair("proj-ds-skip");
    p.send({ type: "use_file_design_system", enabled: true });
    expect((await p.next("workspace")).workspace.fileDesignSystem).toMatchObject({ detected: false });

    const start = api.requests.length;
    api.script({ blocks: [{ type: "text", text: "ok" }] });
    p.prompt("hello");
    await p.next("turn_end");
    expect(api.requests[start]!.system[1].text).toContain("# Design system (the file's own)");

    p.send({ type: "set_design_system", system: DEFAULT_DESIGN_SYSTEM, apply: true });
    const ws = await p.next("workspace");
    expect(ws.workspace.fileDesignSystem).toBeNull();
    expect(ws.workspace.designSystem?.appliedAt).toBeTruthy();
    // The first apply in a project does not adopt same-named styles; the next one does.
    expect(calls.find((c) => c.name === "apply_design_system")!.input.adopt).toBe(false);
    p.send({ type: "set_design_system", system: DEFAULT_DESIGN_SYSTEM, apply: true });
    await p.next("workspace");
    expect(calls.filter((c) => c.name === "apply_design_system")[1]!.input.adopt).toBe(true);
    p.close();
  });

  it("forgets a design system the plugin refused to write over the file's own styles", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = dsPlugin(calls, NO_FILE_SYSTEM, 'This file already has its own text style "Heading/H1"');
    await p.pair("proj-ds-clash");
    p.send({ type: "set_design_system", system: DEFAULT_DESIGN_SYSTEM, apply: true });
    expect((await p.next("error")).message).toMatch(/its own text style "Heading\/H1"/);
    expect((await p.next("workspace")).workspace.designSystem).toBeNull();
    p.close();
  });

  it.skipIf(!chrome)("applies the learned design system, not the default, before the first new design", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls, NO_FILE_SYSTEM, undefined, STYLED_DESIGNS);
      await p.pair("proj-ds-learn-apply");
      const html = `<div class="bg-background p-6"><h1 class="text-2xl text-foreground">Billing</h1></div>`;
      api.script(
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 400 } }] },
        { blocks: [{ type: "text", text: "done" }] },
      );
      p.prompt("a billing page");
      expect((await p.next("notice")).text).toMatch(
        /set up from your existing designs first \(Manrope, #4F46E5, light\)/,
      );
      await p.next("turn_end");
      const apply = calls.find((c) => c.name === "apply_design_system")!;
      const font = (k: string) => apply.input.strings.find((t: any) => t.name === `font/${k}`)?.value;
      expect([font("sans"), font("heading")]).toEqual(["Manrope", "Manrope"]);
      expect(apply.input.colors.find((t: any) => t.name === "primary").values[0]).toBe("#4F46E5");
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it.skipIf(!chrome)("refuses new designs until the model chooses a design system: there is no default", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls);
      await p.pair("proj-ds-auto");
      const start = api.requests.length;
      const html = `<div class="bg-background p-6 flex flex-col gap-4"><h1 class="text-2xl font-semibold text-foreground">Hi</h1><button class="bg-primary text-primary-foreground px-4 py-2 rounded-md">Go</button></div>`;
      const system = {
        brandColor: "#7C3AED",
        baseColor: "mauve",
        font: "Sora",
        radius: 1,
        mode: "dark",
        style: "luma",
        icons: "tabler",
      };
      api.script(
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 400 } }] },
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 400 } }] },
        { blocks: [{ type: "tool_use", name: "set_design_system", input: system }] },
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 400 } }] },
        { blocks: [{ type: "text", text: "done" }] },
      );
      p.prompt("a hello card");
      await p.next("turn_end");
      // Every try before the model chooses draws nothing, and nothing is applied on its behalf.
      for (const r of [start + 1, start + 2]) {
        expect(api.requests[r]!.messages.at(-1).content[0]).toMatchObject({
          is_error: true,
          content: expect.stringContaining("nothing was drawn"),
        });
      }
      const applies = calls.filter((c) => c.name === "apply_design_system");
      expect(applies).toHaveLength(1);
      expect(applies[0]!.input.strings.find((t: any) => t.name === "font/sans")?.value).toBe("Sora");
      // The design is drawn after the model's own system, bound to its tokens.
      const designs = calls.filter((c) => c.name === "render" && c.input.page !== "Design System");
      expect(designs).toHaveLength(1);
      expect(calls.indexOf(designs[0]!)).toBeGreaterThan(calls.indexOf(applies[0]!));
      expect(designs[0]!.input.nodes[0]).toMatchObject({ fill: "$background" });
      expect(designs[0]!.input.mode).toBe("Dark");
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it.skipIf(!chrome)("draws a graphic without a design system, in its own colors and curated fonts", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls);
      await p.pair("proj-graphic");
      const start = api.requests.length;
      const banner = (font: string) =>
        `<div style="background:#1e1b4b;font-family:'${font}'" class="w-[1200px] h-[628px] p-16 flex flex-col justify-end"><h1 style="color:#fde68a" class="text-6xl font-bold">Summer sale</h1></div>`;
      api.script(
        {
          blocks: [
            {
              type: "tool_use",
              name: "render_html",
              input: { html: banner("Comic Sans MS"), width: 1200, kind: "graphic" },
            },
          ],
        },
        {
          blocks: [
            {
              type: "tool_use",
              name: "render_html",
              input: { html: banner("Bricolage Grotesque"), width: 1200, kind: "graphic" },
            },
          ],
        },
        { blocks: [{ type: "text", text: "done" }] },
      );
      p.prompt("a summer sale banner");
      await p.next("turn_end");
      // A font outside the curated list is refused; the curated one draws, with no design system set up.
      expect(api.requests[start + 1]!.messages.at(-1).content[0]).toMatchObject({
        is_error: true,
        content: expect.stringContaining("Comic Sans MS is not among the curated fonts"),
      });
      expect(api.requests[start + 2]!.messages.at(-1).content[0].is_error).toBeFalsy();
      expect(calls.filter((c) => c.name === "apply_design_system")).toHaveLength(0);
      const designs = calls.filter((c) => c.name === "render");
      expect(designs).toHaveLength(1);
      expect(designs[0]!.input.nodes[0].fill).toMatch(/^#1e1b4b/i);
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it.skipIf(!chrome)("draws a graphic with the project's design system when it has one", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls);
      await p.pair("proj-graphic-system");
      const system = {
        brandColor: "#7C3AED",
        baseColor: "mauve",
        font: "Sora",
        radius: 1,
        mode: "dark",
        style: "luma",
        icons: "tabler",
      };
      const html = `<div class="bg-primary w-[600px] h-[300px] p-8"><h1 class="text-4xl font-bold">Sale</h1></div>`;
      api.script(
        { blocks: [{ type: "tool_use", name: "set_design_system", input: system }] },
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 600, kind: "graphic" } }] },
        { blocks: [{ type: "text", text: "done" }] },
      );
      p.prompt("a sale banner");
      await p.next("turn_end");
      const [banner] = calls.filter((c) => c.name === "render" && c.input.page !== "Design System");
      // Bound to the system's tokens, in its appearance and fonts, like any design in the project.
      expect(banner!.input.nodes[0].fill).toBe("$primary");
      expect(banner!.input.mode).toBe("Dark");
      expect(banner!.input.nodes.find((n: any) => n.type === "text").fontFamily).toBe("Sora");
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });

  it.skipIf(!chrome)("applies the design system the plan proposed before its first design", async () => {
    process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "on";
    try {
      const calls: { name: string; input: any }[] = [];
      const p = dsPlugin(calls);
      await p.pair("proj-ds-planned");
      const plan = {
        goal: "Home screen of Calm, a meditation app",
        platform: "Desktop 1440",
        research: ["People who want a short daily session", "Assumed: one featured session"],
        direction: "Quiet, airy, one soft accent",
        sections: [{ name: "Hero", purpose: "Today's session" }],
        checks: ["One primary action", "Calm palette"],
        designSystem: {
          brandColor: "#0f766e",
          font: "Figtree",
          radius: 1,
          mode: "light",
          style: "luma",
          baseColor: "mist",
          icons: "lucide",
          why: "A calm wellness app: soft teal, rounded",
        },
      };
      const html = `<div class="bg-background p-6"><h1 class="text-2xl text-foreground">Breathe</h1></div>`;
      api.script(
        { blocks: [{ type: "tool_use", name: "plan_design", input: plan }] },
        { blocks: [{ type: "tool_use", name: "render_html", input: { html, width: 400 } }] },
        { blocks: [{ type: "text", text: "done" }] },
      );
      p.prompt("a home screen for a meditation app");
      let shown;
      do shown = (await p.next("plan")).plan;
      while (!shown);
      expect(shown.designSystem).toMatchObject({
        system: { brandColor: "#0F766E", font: "Figtree", style: "luma" },
        why: plan.designSystem.why,
      });
      expect((await p.next("notice")).text).toMatch(/design system from the plan is set up first \(Figtree, #0F766E/);
      await p.next("turn_end");

      // No reminder and no default: the plan's choices are what the file gets.
      const apply = calls.find((c) => c.name === "apply_design_system")!;
      expect(apply.input.colors.find((t: any) => t.name === "primary").values[0]).toBe("#0F766E");
      expect(apply.input.strings.find((t: any) => t.name === "font/sans")?.value).toBe("Figtree");
      expect(calls.filter((c) => c.name === "render" && c.input.page !== "Design System")).toHaveLength(1);
      p.close();
    } finally {
      process.env.NINEDESIGN_AUTO_DESIGN_SYSTEM = "off";
    }
  });
});

describe("flows: plan an app, build every page, link the prototype", () => {
  it.skipIf(!chrome)("plans the screens, builds one turn per page into a section and links them", async () => {
    const calls: { name: string; input: any }[] = [];
    let n = 0;
    const p = new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "link_flow") return { links: 2, warnings: [] };
      if (name === "render") return { ...rendered(input), rootId: `7:${++n}` };
      return rendered(input);
    });
    await p.pair("proj-flow");
    const page = (id: string, title: string, link?: string) => ({
      blocks: [
        {
          type: "tool_use",
          name: "render_html",
          input: {
            flowPage: id,
            html: `<div class="flex flex-col gap-4 p-6"><h1 class="text-2xl font-bold">${title}</h1>${link ? `<button class="px-4 py-2" data-link="${link}">Next</button>` : ""}</div>`,
          },
        },
      ],
    });
    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "plan_flow",
            input: {
              name: "Quill",
              platform: "mobile",
              summary: "A new user signs up and lands on their notes.",
              pages: [
                {
                  id: "welcome",
                  name: "Welcome",
                  purpose: "First impression",
                  content: ["Logo", "Get started"],
                  links: ["sign-up"],
                },
                {
                  id: "sign-up",
                  name: "Sign up",
                  purpose: "Create an account",
                  content: ["Email", "Password"],
                  links: ["home"],
                },
                { id: "home", name: "Home", purpose: "Notes list", content: ["Search", "Notes"], links: [] },
              ],
            },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Three screens: welcome, sign up, home." }] },
      page("welcome", "Welcome", "sign-up"),
      { blocks: [{ type: "text", text: "Welcome done." }] },
      page("sign-up", "Sign up", "home"),
      { blocks: [{ type: "text", text: "Sign up done." }] },
      page("home", "Home"),
      { blocks: [{ type: "text", text: "Home done." }] },
    );
    p.prompt("Design the onboarding for Quill, a note-taking app");

    // The flow ends after the last page: every page rendered into the section, then linked.
    let flow;
    do flow = (await p.next("flow")).flow;
    while (flow?.status !== "done");
    // 7:1 is the user-flow diagram, drawn first in the section.
    expect(flow.diagramId).toBe("7:1");
    expect(flow.pages.map((x: any) => [x.id, x.status, x.frameId])).toEqual([
      ["welcome", "done", "7:2"],
      ["sign-up", "done", "7:3"],
      ["home", "done", "7:4"],
    ]);
    expect(flow.linked).toBe(2);

    // Every turn on the session's thread — planning and each page — is sent the same tool list, so the
    // page turns read the whole conversation from the provider's cache; their scope is enforced instead.
    const names = (r: any) => r.tools.map((t: any) => t.name) as string[];
    const kept = api.requests.filter((r: any) => !names(r).includes("submit_review"));
    const planning = kept[0]!;
    // A page turn's request: the page prompt is in its messages (the first page's carries the setup note).
    const building = kept.filter((r: any) =>
      JSON.stringify(r.messages).includes("This project has no design system yet. Before render_html"),
    );
    expect(building.length).toBeGreaterThanOrEqual(1);
    expect(names(planning)).toEqual(expect.arrayContaining(["prototype", "browse_reference", "annotate"]));
    for (const r of kept) expect(names(r)).toEqual(names(planning));
    // The plan put the design system off until approval: with none yet, the first page turn sets it up
    // from the user's materials instead of letting its render apply the neutral default.
    expect(names(building[0]!)).toEqual(expect.arrayContaining(["set_design_system", "write_project_brief"]));
    expect(JSON.stringify(building[0]!.messages)).toContain(
      "This project has no design system yet. Before render_html",
    );

    const [diagram, ...renders] = calls.filter((c) => c.name === "render");
    expect(diagram!.input.nodes[0].name).toBe("Quill · user flow");
    expect(diagram!.input.nodes.filter((n: any) => n.type === "text").map((n: any) => n.text)).toEqual(
      expect.arrayContaining(["Welcome", "Sign up", "Home"]),
    );
    expect([diagram, ...renders].map((r) => r!.input.section)).toEqual([
      "Quill · flow",
      "Quill · flow",
      "Quill · flow",
      "Quill · flow",
    ]);
    // Several screens get a Figma page of their own, named after the flow.
    expect(flow.figmaPage).toBe("Quill");
    expect([diagram, ...renders].map((r) => r!.input.page)).toEqual(["Quill", "Quill", "Quill", "Quill"]);
    expect(renders[0]!.input.nodes[0]).toMatchObject({ name: "Welcome", width: 390, height: 844 });
    expect(renders[0]!.input.nodes.some((n: any) => n.link === "sign-up")).toBe(true);
    expect(calls.find((c) => c.name === "link_flow")!.input).toEqual({
      name: "Quill",
      pages: [
        { id: "welcome", frameId: "7:2" },
        { id: "sign-up", frameId: "7:3" },
        { id: "home", frameId: "7:4" },
      ],
      startFrameId: "7:2",
      platform: "web",
    });
    // Each page was its own turn, prompted by the companion.
    const prompts = api.requests.map((r: any) => {
      const last = r.messages.at(-1).content;
      return typeof last === "string" ? last : last.map((b: any) => b.text ?? "").join("");
    });
    expect(prompts.some((t: string) => t.includes("Build page 2/3") && t.includes('flowPage: "sign-up"'))).toBe(true);
    expect((await p.next("notice")).text).toBe('The 3 screens are drawn on a page of their own: "Quill".');
    expect((await p.next("notice")).text).toMatch(/Built 3\/3 pages of "Quill"/);
    p.close();
  });
});

describe("jobs: responsive versions of existing frames", () => {
  it.skipIf(!chrome)(
    "/responsive builds a version per viewport beside its source, starting from the source's HTML",
    async () => {
      const calls: { name: string; input: any }[] = [];
      let n = 0;
      const p = new FakePlugin("null", (name, input) => {
        calls.push({ name, input });
        if (name === "node_info")
          return { nodes: [{ id: "5:1", name: "Home", type: "FRAME", width: 1440, height: 900, top: "5:1" }] };
        if (name === "get_selection")
          return {
            nodes: [
              { id: "5:1", parent: null, name: "Home", type: "frame", width: 1440, layout: "vertical" },
              { id: "5:2", parent: "5:1", name: "Title", type: "text", text: "Hello" },
            ],
            truncated: false,
          };
        if (name === "render") return { ...rendered(input), rootId: `8:${++n}` };
        return { ok: true };
      });
      await p.pair("proj-responsive");
      const page = (id: string) => ({
        blocks: [
          {
            type: "tool_use",
            name: "render_html",
            input: { flowPage: id, html: `<div class="p-4"><h1 class="text-2xl">Hello</h1></div>` },
          },
        ],
      });
      api.script(page("home-mobile"), { blocks: [{ type: "text", text: "Mobile done." }] }, page("home-tablet"), {
        blocks: [{ type: "text", text: "Tablet done." }],
      });
      p.send({
        type: "prompt",
        sessionId: null,
        text: "/responsive mobile tablet",
        model: null,
        context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "5:1", name: "Home", type: "FRAME" }] },
      });

      let flow;
      do flow = (await p.next("flow")).flow;
      while (flow?.status !== "done");
      expect(flow.kind).toBe("responsive");
      expect(flow.pages.map((x: any) => [x.name, x.width, x.status])).toEqual([
        ["Home · Mobile", 390, "done"],
        ["Home · Tablet", 768, "done"],
      ]);
      const renders = calls.filter((c) => c.name === "render");
      expect(renders.map((r) => [r.input.beside, r.input.nodes[0].width, r.input.nodes[0].name])).toEqual([
        [{ id: "5:1", side: "right" }, 390, "Home · Mobile"],
        [{ id: "5:1", side: "right" }, 768, "Home · Tablet"],
      ]);
      expect(calls.some((c) => c.name === "get_selection" && c.input.ids?.[0] === "5:1")).toBe(true);
      const prompts = api.requests
        .map((r: any) => JSON.stringify(r.messages.at(-1)))
        .filter((t: string) => t.includes("Responsive version"));
      expect(prompts.length).toBe(2);
      expect(prompts[0]).toContain("adapt");
      expect(prompts[0]).toContain("<source>");
      expect(calls.some((c) => c.name === "link_flow")).toBe(false);
      expect((await p.next("notice")).text).toMatch(/Built 2 responsive version/);
      p.close();
    },
  );
});

describe("references: images attached to a prompt", () => {
  it("tells the model about the attachments and hands them over with view_attachment", async () => {
    const p = new FakePlugin("null", () => ({ ok: true }));
    await p.pair("proj-attach");
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    api.script(
      { blocks: [{ type: "tool_use", name: "view_attachment", input: { index: 1 } }] },
      { blocks: [{ type: "text", text: "I see a dashboard." }] },
    );
    p.send({
      type: "prompt",
      sessionId: null,
      text: "Make something like this",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [] },
      attachments: [{ mediaType: "image/png", data: png, width: 1, height: 1 }],
    });
    await p.next("turn_end");
    const first = JSON.stringify(api.requests.at(-2)!.messages.at(-1));
    expect(first).toContain("The user attached 1 image(s)");
    const results = api.requests.at(-1)!.messages.at(-1).content;
    expect(JSON.stringify(results)).toContain(`"media_type":"image/png","data":"${png}"`);

    // /clear: the next prompt starts a new session, and the old one's attachments stay behind.
    api.script(
      { blocks: [{ type: "tool_use", name: "view_attachment", input: { index: 1 } }] },
      { blocks: [{ type: "text", text: "Nothing attached." }] },
    );
    p.send({
      type: "prompt",
      sessionId: null,
      text: "A pricing page",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [] },
    });
    await p.next("turn_end");
    const after = api.requests.at(-1)!.messages.at(-1).content[0];
    expect(after.is_error).toBe(true);
    expect(after.content).toMatch(/No attachment 1/);
    p.close();
  });
});

describe("the recap at the end of a prompt", () => {
  it("sends a recap of what was drawn, keeps it in the session, and none for an answer in chat", async () => {
    const p = new FakePlugin("null", (_name, input) => rendered(input));
    await p.pair("proj-recap");

    api.script({ blocks: [{ type: "text", text: "Frames are blocks of a layout." }] });
    p.prompt("what is a frame?");
    await p.next("turn_end");
    await p.next("session"); // that answer's session; the next prompt starts another

    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "render",
            input: { nodes: [{ id: "n1", type: "frame", name: "Hero", width: 400, height: 200 }] },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Drew the hero." }] },
    );
    p.prompt("a hero section");
    await p.next("turn_end");
    const { summary } = await p.next("summary");
    expect(summary).toEqual({ status: "done", title: "Done", points: ['Worked on "Hero".'], next: [] });
    // Only the job that drew something has a recap.
    expect(p.received.filter((m) => m.type === "summary")).toHaveLength(0);

    const session = [...p.received].reverse().find((m) => m.type === "session") as { session: { id: string } };
    p.send({ type: "load_session", sessionId: session.session.id });
    const { items } = await p.next("history");
    expect(items.at(-1)).toEqual({ role: "summary", summary });
    p.close();
  });
});

describe("references: text files and folders attached to a prompt", () => {
  it("lists the files for the model and hands them over with read_attachment, secrets left out", async () => {
    const p = new FakePlugin("null", () => ({ ok: true }));
    await p.pair("proj-files");
    api.script(
      { blocks: [{ type: "tool_use", name: "read_attachment", input: { path: "brand/brief.md" } }] },
      { blocks: [{ type: "text", text: "Read it." }] },
    );
    p.send({
      type: "prompt",
      sessionId: null,
      text: "Design from this brief",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [] },
      files: [
        { path: "brand/brief.md", text: "# Kiln\nCeramics studio in Leith. Classes on Saturdays." },
        { path: "brand/.env", text: "SECRET=1" },
      ],
    });
    await p.next("turn_end");
    const first = JSON.stringify(api.requests.at(-2)!.messages.at(-1));
    expect(first).toContain("<attached_files>");
    expect(first).toContain("brand/brief.md");
    expect(first).not.toContain(".env");
    expect(JSON.stringify(api.requests.at(-1)!.messages.at(-1))).toContain("Ceramics studio in Leith");
    p.close();
  });
});

describe("learning from the designer's edits", () => {
  it("snapshots what it drew and tells the model what the designer changed by hand", async () => {
    process.env.NINEDESIGN_EDIT_TRACKING = "on";
    try {
      let padding = 24;
      const p = new FakePlugin("null", (name, input) => {
        if (name === "render") return { ...rendered(input), rootId: "6:1" };
        if (name === "get_selection")
          return {
            nodes: [
              { id: "6:1", parent: null, name: "Card", type: "frame", padding },
              { id: "6:2", parent: "6:1", name: "Title", type: "text", text: "Hello" },
            ],
          };
        return { ok: true };
      });
      await p.pair("proj-edits");
      api.script(
        {
          blocks: [
            { type: "tool_use", name: "render", input: { nodes: [{ id: "root", type: "frame", name: "Card" }] } },
          ],
        },
        { blocks: [{ type: "text", text: "Drew a card." }] },
      );
      p.prompt("Design a card");
      const { session } = await p.next("session");
      await p.next("turn_end");

      padding = 32; // the designer edits the card by hand
      api.script({ blocks: [{ type: "text", text: "Noted." }] });
      p.prompt("Now a second card", session.id);
      await p.next("turn_end");
      const last = JSON.stringify(api.requests.at(-1)!.messages.at(-1));
      expect(last).toContain("<designer_edits>");
      expect(last).toContain('Card: \\"Card\\" padding: 24 → 32');
      p.close();
    } finally {
      process.env.NINEDESIGN_EDIT_TRACKING = "off";
    }
  });

  it("reads only the frames the plugin saw change, and none when nothing did", async () => {
    process.env.NINEDESIGN_EDIT_TRACKING = "on";
    try {
      let padding = 24;
      let userIds: string[] = [];
      let agentIds = ["6:1"];
      const reads: string[] = [];
      const p = new FakePlugin("null", (name, input) => {
        if (name === "render") return { ...rendered(input), rootId: "6:1" };
        if (name === "user_edits") return { ids: input.agent ? agentIds : userIds, all: false };
        if (name === "get_selection") {
          reads.push(String(input.ids?.[0]));
          return {
            nodes: [
              { id: "6:1", parent: null, name: "Card", type: "frame", padding },
              { id: "6:2", parent: "6:1", name: "Title", type: "text", text: "Hello" },
            ],
          };
        }
        return { ok: true };
      });
      await p.pair("proj-edits-changed");
      api.script(
        {
          blocks: [
            { type: "tool_use", name: "render", input: { nodes: [{ id: "root", type: "frame", name: "Card" }] } },
          ],
        },
        { blocks: [{ type: "text", text: "Drew a card." }] },
      );
      p.prompt("Design a card");
      const { session } = await p.next("session");
      await p.next("turn_end");

      // The user touched nothing, nor did the model: no frame is read, before the prompt or after it.
      reads.length = 0;
      agentIds = [];
      api.script({ blocks: [{ type: "text", text: "Ok." }] });
      p.prompt("Thoughts?", session.id);
      await p.next("turn_end");
      expect(JSON.stringify(api.requests.at(-1)!.messages.at(-1))).not.toContain("<designer_edits>");
      expect(reads).toEqual([]);

      // The user edited the card: it is read and the edit reported.
      padding = 32;
      userIds = ["6:2", "6:1"];
      api.script({ blocks: [{ type: "text", text: "Noted." }] });
      p.prompt("Now a second card", session.id);
      await p.next("turn_end");
      const last = JSON.stringify(api.requests.at(-1)!.messages.at(-1));
      expect(last).toContain('Card: \\"Card\\" padding: 24 → 32');
      p.close();
    } finally {
      process.env.NINEDESIGN_EDIT_TRACKING = "off";
    }
  });
});

describe("/responsive sync of copy edits", () => {
  it("carries text-only hand edits to the other versions without a model turn", async () => {
    process.env.NINEDESIGN_EDIT_TRACKING = "on";
    try {
      const titles: Record<string, string> = { "7:11": "Slow down.", "7:21": "Slow down." };
      let padding = 24;
      let roots = 0;
      const updates: any[] = [];
      const p = new FakePlugin("null", (name, input) => {
        if (name === "render") return { ...rendered(input), rootId: `7:${++roots}` };
        if (name === "update") {
          updates.push(input);
          for (const c of input.changes) titles[c.id] = c.set.text;
          return { ok: true };
        }
        if (name === "get_selection")
          return {
            nodes: [
              { id: "7:1", parent: null, name: "Desktop", type: "frame", padding: 24 },
              { id: "7:11", parent: "7:1", name: titles["7:11"], type: "text", text: titles["7:11"] },
              { id: "7:2", parent: null, name: "Mobile", type: "frame", padding },
              { id: "7:21", parent: "7:2", name: titles["7:21"], type: "text", text: titles["7:21"] },
            ].filter((n) => input.ids.includes(n.id) || input.ids.includes(n.parent)),
          };
        return { ok: true };
      });
      await p.pair("proj-sync");
      api.script(
        {
          blocks: [
            { type: "tool_use", name: "render", input: { nodes: [{ id: "a", type: "frame", name: "Desktop" }] } },
            { type: "tool_use", name: "render", input: { nodes: [{ id: "b", type: "frame", name: "Mobile" }] } },
          ],
        },
        { blocks: [{ type: "text", text: "Drew both." }] },
      );
      p.prompt("A landing page");
      const { session } = await p.next("session");
      await p.next("turn_end");
      await saveGroup("proj-sync", {
        name: "Landing",
        widths: [1440, 390],
        frames: { "1440": "7:1", "390": "7:2" },
        html: '<h1 class="text-4xl lg:text-7xl">Slow down.</h1>',
      });

      // The designer retypes the mobile title, then syncs.
      titles["7:21"] = "Breathe in.";
      const calls = api.requests.length;
      const sync = (sessionId: string | null = session.id) =>
        p.send({
          type: "prompt",
          sessionId,
          text: "/responsive sync",
          model: null,
          context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "7:2", name: "Mobile", type: "FRAME" }] },
        });
      sync(null); // a reopened plugin starts a new session: the snapshot is found in the one that drew it
      expect((await p.next("turn_end")).stopReason).toBe("command");
      expect(api.requests.length).toBe(calls); // no model turn
      expect(updates).toEqual([{ changes: [{ id: "7:11", set: { text: "Breathe in." } }] }]);
      expect((await loadGroups("proj-sync"))[0]!.html).toBe('<h1 class="text-4xl lg:text-7xl">Breathe in.</h1>');
      expect(p.received.some((m: any) => m.type === "text_delta" && /Synced 1 text change/.test(m.text))).toBe(true);

      // More than copy (padding too): the model rewrites the source as before.
      titles["7:21"] = "Breathe out.";
      padding = 32;
      api.script({ blocks: [{ type: "text", text: "Synced." }] });
      sync();
      await p.next("turn_end");
      expect(api.requests.length).toBe(calls + 1);
      expect(JSON.stringify(api.requests.at(-1)!.messages.at(-1))).toContain("edited the 390px version");
      p.close();
    } finally {
      process.env.NINEDESIGN_EDIT_TRACKING = "off";
    }
  });
});

describe("simulated usability test", () => {
  it("runs one fresh-context persona turn each and annotates the problems", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "node_info")
        return {
          nodes: input.ids.map((id: string, i: number) => ({
            id,
            name: i ? "Home" : "Welcome",
            type: "FRAME",
            width: 390,
            height: 844,
          })),
        };
      if (name === "prototype_map")
        return {
          frames: [
            {
              id: "3:1",
              name: "Welcome",
              links: [
                {
                  nodeId: "3:5",
                  layer: "CTA",
                  text: "Get started",
                  trigger: "ON_CLICK",
                  action: "NAVIGATE",
                  to: { id: "3:2", name: "Home" },
                },
              ],
            },
          ],
        };
      return { ok: true };
    });
    await p.pair("proj-usability");
    const persona = (problem: string) => [
      { blocks: [{ type: "tool_use", name: "prototype_map", input: {} }] },
      {
        blocks: [
          {
            type: "tool_use",
            name: "submit_usability",
            input: {
              completed: true,
              steps: [{ screen: "Welcome", action: "Tap Get started", thought: "Clear" }],
              issues: [{ severity: "P2", nodeId: "3:5", problem, fix: "Bigger" }],
              summary: "Fine.",
            },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Done." }] },
    ];
    api.script(...persona("Button small"), ...persona("No shortcut"), ...persona("Low contrast label"));
    p.send({
      type: "prompt",
      sessionId: null,
      text: "/usability-test Sign up and reach the home screen",
      model: null,
      context: {
        fileName: "Demo",
        pageName: "Page 1",
        selection: [
          { id: "3:1", name: "Welcome", type: "FRAME" },
          { id: "3:2", name: "Home", type: "FRAME" },
        ],
      },
    });

    let notice;
    do notice = (await p.next("notice")).text;
    while (!notice.startsWith("Usability test"));
    expect(notice).toContain("Jordan, a first-time user");
    expect(notice).toContain("Casey, on a phone"); // mobile frames get the on-the-go persona
    expect(notice).toContain("3 problem(s) annotated");
    const testerReqs = api.requests.filter((r: any) => r.tools.some((t: any) => t.name === "submit_usability"));
    expect(testerReqs[0].tools.map((t: any) => t.name)).toEqual([
      "screenshot",
      "get_texts",
      "prototype_map",
      "submit_usability",
    ]);
    expect(testerReqs.filter((r: any) => r.messages.length === 1).length).toBe(3); // three fresh conversations
    const notes = calls.find((c) => c.name === "annotate")!.input;
    expect(notes.notes.map((n: any) => [n.nodeId, n.category])).toEqual([
      ["3:5", "Usability"],
      ["3:5", "Usability"],
      ["3:5", "Usability"],
    ]);
    expect(notes.replace).toBe(false);
    p.close();
  });
});

describe("design review: fresh-context reviewer, fixes, verdict pass", () => {
  it("reviews a new design with read-only tools, has the designer fix it, then re-scores", async () => {
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "render") return { ...rendered(input), rootId: "7:1" };
      if (name === "node_info")
        return { nodes: [{ id: "7:1", name: "Pricing", type: "FRAME", width: 1440, height: 900, top: "7:1" }] };
      if (name === "check_design")
        return {
          root: { id: "7:1" },
          sections: [],
          findings: [{ rule: "row-imbalance", severity: "P2", nodeId: "7:5" }],
          counts: {},
          checkedNodes: 40,
          note: "",
        };
      return { ok: true };
    });
    // The design is one width of a responsive group: the fix round has to hear about its source.
    await saveGroup("proj-review", {
      name: "Pricing",
      widths: [1440, 390],
      frames: { "1440": "7:1", "390": "7:2" },
      html: '<h1 class="text-4xl lg:text-7xl">Pricing</h1>',
    });
    await p.pair("proj-review");
    p.send({ type: "set_auto_review", enabled: true });
    expect((await p.next("workspace")).workspace.autoReview).toBe(true);

    const scores = {
      hierarchy: 3,
      layout: 2,
      spacing: 3,
      typography: 3,
      color: 3,
      imagery: null,
      consistency: 3,
      content: 3,
    };
    api.script(
      {
        blocks: [
          { type: "tool_use", name: "render", input: { nodes: [{ id: "root", type: "frame", name: "Pricing" }] } },
        ],
      },
      { blocks: [{ type: "text", text: "Drew the pricing page." }] },
      // Reviewer, round 1.
      { blocks: [{ type: "tool_use", name: "check_design", input: { nodeId: "7:1" } }] },
      {
        blocks: [
          {
            type: "tool_use",
            name: "submit_review",
            input: {
              scores,
              specificity: "Specific enough.",
              issues: [
                {
                  severity: "P2",
                  criterion: "layout",
                  nodeId: "7:5",
                  problem: "Plan cards are 412 / 356px tall",
                  fix: "Make the cards fill the row height",
                },
              ],
              keep: "The headline",
              summary: "Solid, one layout issue.",
              disposition: "ship",
            },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Submitted." }] },
      // Designer fixes.
      { blocks: [{ type: "tool_use", name: "update", input: { changes: [{ id: "7:5", set: { height: "fill" } }] } }] },
      { blocks: [{ type: "text", text: "Cards now fill the row." }] },
      // Reviewer, verdict pass.
      {
        blocks: [
          {
            type: "tool_use",
            name: "submit_review",
            input: {
              scores: { ...scores, layout: 4 },
              specificity: "Specific.",
              issues: [],
              verdicts: [{ issue: 1, status: "resolved" }],
              keep: "The headline",
              summary: "Fixed.",
              disposition: "ship",
            },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Done." }] },
    );
    p.prompt("Design a pricing page");

    let review;
    do review = (await p.next("review")).review;
    while (review?.status !== "done");
    // The reviewer's "ship" with an open P2 became "fix"; the verdict pass resolved it.
    expect(review.history).toEqual([
      { round: 1, score: 20, maxScore: 28, open: 1 },
      { round: 2, score: 22, maxScore: 28, open: 0 },
    ]);
    expect(review.issues.map((i: any) => [i.severity, i.status])).toEqual([["P2", "resolved"]]);
    expect(review.disposition).toBe("ship");
    expect((await p.next("notice")).text).toMatch(/Review: 20\/28 → 22\/28 · ship · fixed 1/);

    // Reviewer turns: fresh context (one user message) and no editing tools.
    const reviewerReqs = api.requests.filter((r: any) => r.tools.some((t: any) => t.name === "submit_review"));
    expect(reviewerReqs.length).toBe(5); // round 1: check, submit, final text; round 2: submit, final text
    const reviewerTools = reviewerReqs[0].tools.map((t: any) => t.name);
    expect(reviewerTools).toEqual([
      "screenshot",
      "get_design_context",
      "check_design",
      "submit_review",
      "load_skill",
      "read_skill_file",
    ]);
    const firstUser = reviewerReqs[0].messages[0].content;
    expect(reviewerReqs[0].messages.length).toBe(1);
    expect(JSON.stringify(firstUser)).toContain("design reviewer");
    expect(JSON.stringify(firstUser)).not.toContain("conversation_so_far");
    // The designer got the issues in its own thread.
    const fixReq = api.requests.find((r: any) => JSON.stringify(r.messages.at(-1)).includes("A design review of"));
    expect(JSON.stringify(fixReq.messages.at(-1))).toContain("Plan cards are 412 / 356px tall");
    // Without the shared source the fixer patches each width by hand and the source keeps the
    // problems the review just fixed.
    expect(JSON.stringify(fixReq.messages.at(-1))).toContain('<responsive_source frame=\\"7:1\\">');
    expect(JSON.stringify(fixReq.messages.at(-1))).toContain("breakpoints [1440, 390]");
    expect(fixReq.tools.some((t: any) => t.name === "render_html")).toBe(true);
    // node_info twice per round: the reviewed frame, then the other width of its responsive group.
    expect(calls.map((c) => c.name)).toEqual([
      "render",
      "node_info",
      "node_info",
      "check_design",
      "update",
      "node_info",
      "node_info",
    ]);
    p.send({ type: "set_auto_review", enabled: false }); // the config is shared with later tests
    expect((await p.next("workspace")).workspace.autoReview).toBe(false);
    p.close();
  });

  it("adds one round while a P1 stays open, then fixes the rest on request", async () => {
    const p = new FakePlugin("null", (name, input) => {
      if (name === "render") return { ...rendered(input), rootId: "8:1" };
      if (name === "node_info")
        return { nodes: [{ id: "8:1", name: "Profile", type: "FRAME", width: 393, height: 852, top: "8:1" }] };
      return { ok: true };
    });
    const start = api.requests.length;
    await p.pair("proj-review-more");
    p.send({ type: "set_auto_review", enabled: true });
    expect((await p.next("workspace")).workspace.autoReview).toBe(true);

    const scores = {
      hierarchy: 3,
      layout: 2,
      spacing: 3,
      typography: 3,
      color: 3,
      imagery: 3,
      consistency: 3,
      content: 3,
    };
    const submit = (input: object) => [
      { blocks: [{ type: "tool_use", name: "submit_review", input } as const] },
      { blocks: [{ type: "text", text: "Submitted." } as const] },
    ];
    const base = { scores, specificity: "Specific.", keep: "The hero", summary: "Tab bar.", disposition: "fix" };
    const verdict = (status: string) => submit({ ...base, issues: [], verdicts: [{ issue: 1, status }] });
    const fixed = { blocks: [{ type: "text", text: "Moved the tab bar." } as const] };
    api.script(
      {
        blocks: [
          { type: "tool_use", name: "render", input: { nodes: [{ id: "root", type: "frame", name: "Profile" }] } },
        ],
      },
      { blocks: [{ type: "text", text: "Drew the profile." }] },
      ...submit({
        ...base,
        issues: [{ severity: "P1", problem: "The tab bar covers the photos", fix: "Add bottom padding" }],
      }),
      fixed,
      ...verdict("partial"),
      // The planned fix round (one for an automatic review) is used up with the P1 still open: one extra round.
      fixed,
      ...verdict("unresolved"),
      // "Fix remaining issues".
      fixed,
      ...verdict("resolved"),
    );
    p.prompt("Design a profile screen");

    let review;
    do review = (await p.next("review")).review;
    while (review?.status !== "done");
    expect(review.history.map((h: any) => h.round)).toEqual([1, 2, 3]);
    expect(review.issues.map((i: any) => i.status)).toEqual(["unresolved"]);
    expect(review.disposition).toBe("fix");
    await p.next("summary");

    p.send({ type: "fix_review", context: { fileName: "Demo", pageName: "Page 1", selection: [] } });
    do review = (await p.next("review")).review;
    while (review?.status !== "done");
    expect(review.history.map((h: any) => h.round)).toEqual([1, 2, 3, 4]);
    expect(review.issues.map((i: any) => i.status)).toEqual(["resolved"]);
    expect(review.disposition).toBe("ship");
    // The extra fix got the open issue, in the designer's thread.
    const fixReqs = api.requests
      .slice(start)
      .filter((r: any) => JSON.stringify(r.messages.at(-1)).includes("A design review of"));
    expect(fixReqs.length).toBe(3);
    expect(JSON.stringify(fixReqs.at(-1).messages.at(-1))).toContain("The tab bar covers the photos");

    // Nothing open any more: the request is refused.
    p.send({ type: "fix_review", context: { fileName: "Demo", pageName: "Page 1", selection: [] } });
    expect((await p.next("error")).message).toMatch(/nothing left to fix/);

    p.send({ type: "set_auto_review", enabled: false }); // the config is shared with later tests
    expect((await p.next("workspace")).workspace.autoReview).toBe(false);
    p.close();
  });
});

describe("plans: research → plan → execute → verify", () => {
  const planInput = {
    goal: "Pricing page for Quill, a note app for students",
    platform: "Desktop 1440",
    research: ["Students compare price first", "Assumed: three plans, monthly and yearly"],
    direction: "Notebook paper with one ink color",
    sections: [
      { name: "Hero", purpose: "The promise", content: ["Headline"] },
      { name: "Plans", purpose: "Compare three plans", content: ["Three cards"] },
    ],
    checks: ["Three plans side by side", "Exactly one highlighted plan"],
  };
  const dsl = { nodes: [{ id: "root", type: "frame", name: "Pricing" }] };
  const planLearned = [
    {
      principle: "The recommended tier stands out by contrast, not a border",
      source: "shadcnblocks.com/block/pricing-9",
    },
  ];
  const lastUserText = (r: any) => {
    const last = r.messages.at(-1).content;
    return typeof last === "string" ? last : last.map((b: any) => b.text ?? b.content ?? "").join("");
  };
  /** The next plan message that has a plan (a new session first sends null). */
  const nextPlan = async (p: FakePlugin) => {
    let plan;
    do plan = (await p.next("plan")).plan;
    while (!plan);
    return plan;
  };
  const approvals = async (p: FakePlugin, enabled: boolean) => {
    p.send({ type: "set_approve_plans", enabled });
    expect((await p.next("workspace")).workspace.approvePlans).toBe(enabled);
  };

  it("with approvals on, a plan stops the turn: drawing is refused until the user approves", async () => {
    const calls: string[] = [];
    const p = new FakePlugin("null", (name, input) => (calls.push(name), rendered(input)));
    await p.pair("proj-plan-gate");
    await approvals(p, true);

    api.script(
      { blocks: [{ type: "tool_use", name: "plan_design", input: planInput }] },
      // The model tries to draw anyway, in the same turn.
      { blocks: [{ type: "tool_use", name: "render_html", input: { html: "<div>Pricing</div>" } }] },
      { blocks: [{ type: "tool_use", name: "render", input: dsl }] },
      { blocks: [{ type: "text", text: "Here is the plan: approve it or tell me what to change." }] },
    );
    p.prompt("Design a pricing page for Quill");
    const session = (await p.next("session")).session;
    const pending = await nextPlan(p);
    expect(pending).toMatchObject({ approval: "pending", checks: planInput.checks });
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");

    const n = api.requests.length;
    const refusals = [api.requests[n - 2], api.requests[n - 1]].map((r: any) => r.messages.at(-1).content[0]);
    for (const r of refusals)
      expect(r).toMatchObject({ is_error: true, content: expect.stringContaining("Waiting for the user to approve") });
    expect(api.requests[n - 3].messages.at(-1).content[0].content).toMatch(/Stop here: draw nothing/);
    expect(calls).toEqual([]);

    // Approve & build: the next turn may draw, and the model gets the plan with its checks.
    api.script(
      { blocks: [{ type: "tool_use", name: "render", input: dsl }] },
      { blocks: [{ type: "text", text: "Built as planned." }] },
    );
    p.send({
      type: "prompt",
      sessionId: session.id,
      text: "Approved. Build it as planned.",
      model: null,
      approvePlan: pending.id,
      context: { fileName: "Demo", pageName: "Page 1", selection: [] },
    });
    expect(await nextPlan(p)).toMatchObject({ id: pending.id, approval: "approved" });
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    expect(calls).toContain("render");
    const approvedText = lastUserText(api.requests.at(-2));
    expect(approvedText).toContain("<approved_plan>");
    expect(approvedText).toContain("- Exactly one highlighted plan");

    // The plan is saved with the session.
    p.send({ type: "load_session", sessionId: session.id });
    expect(await nextPlan(p)).toMatchObject({ id: pending.id, approval: "approved" });

    await approvals(p, false); // the config is shared with later tests
    p.close();
  });

  it("does not review sheets drawn on the design system page", async () => {
    const p = new FakePlugin("null", (name, input) => {
      if (name === "render") return { ...rendered(input), rootId: "9:1" };
      if (name === "node_info")
        return { nodes: [{ id: "9:1", name: "Icons", type: "FRAME", width: 480, height: 300, top: "9:1" }] };
      return { ok: true };
    });
    await p.pair("proj-review-sheet");
    p.send({ type: "set_auto_review", enabled: true });
    await p.next("workspace");

    const start = api.requests.length;
    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "render",
            input: { page: "Design System", nodes: [{ id: "root", type: "frame", name: "Icons" }] },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Rebuilt the icons." }] },
    );
    p.prompt("Rebuild the icon sheet");
    await p.next("turn_end");
    // A review would start right after the turn: give it the time to show up.
    await new Promise((r) => setTimeout(r, 300));
    expect(p.received.some((m) => m.type === "review" && m.review)).toBe(false);
    expect(api.requests.slice(start).some((r: any) => r.tools.some((t: any) => t.name === "submit_review"))).toBe(
      false,
    );

    p.send({ type: "set_auto_review", enabled: false });
    await p.next("workspace");
    p.close();
  });

  it("with approvals off, the plan is shown and built in the same turn, and the reviewer checks against it", async () => {
    const calls: string[] = [];
    const p = new FakePlugin("null", (name, input) => {
      calls.push(name);
      if (name === "render") return { ...rendered(input), rootId: "7:1" };
      if (name === "node_info")
        return { nodes: [{ id: "7:1", name: "Pricing", type: "FRAME", width: 1440, height: 900, top: "7:1" }] };
      return { ok: true };
    });
    await p.pair("proj-plan-open");
    p.send({ type: "set_auto_review", enabled: true });
    await p.next("workspace");

    const scores = {
      hierarchy: 3,
      layout: 3,
      spacing: 3,
      typography: 3,
      color: 3,
      imagery: null,
      consistency: 3,
      content: 3,
    };
    api.script(
      { blocks: [{ type: "tool_use", name: "plan_design", input: { ...planInput, learned: planLearned } }] },
      { blocks: [{ type: "tool_use", name: "render", input: dsl }] },
      { blocks: [{ type: "text", text: "Built the pricing page." }] },
      {
        blocks: [
          {
            type: "tool_use",
            name: "submit_review",
            input: { scores, specificity: "Specific.", issues: [], keep: "", summary: "Good.", disposition: "ship" },
          },
        ],
      },
      { blocks: [{ type: "text", text: "Submitted." }] },
    );
    const start = api.requests.length;
    p.prompt("Design a pricing page for Quill");
    // The plan card's data: what was learned from references, with its source.
    expect(await nextPlan(p)).toMatchObject({ approval: "not_required", learned: planLearned });

    let review;
    do review = (await p.next("review")).review;
    while (review?.status !== "done");
    expect(calls.slice(0, 2)).toEqual(["render", "node_info"]);
    const planResultText = api.requests
      .slice(start)
      .flatMap((r: any) => r.messages)
      .flatMap((m: any) => (Array.isArray(m.content) ? m.content : []))
      .find((b: any) => b.type === "tool_result" && String(b.content).includes("Plan saved"));
    expect(planResultText.content).toMatch(/Now build it as planned/);

    const reviewer = api.requests.slice(start).find((r: any) => r.tools.some((t: any) => t.name === "submit_review"));
    // The build ran on the chosen Opus; the review, a routine job, on Sonnet.
    expect(api.requests[start]!.model).toBe("claude-opus-5-5");
    expect(reviewer.model).toBe("claude-sonnet-5-5");
    const reviewerText = JSON.stringify(reviewer.messages[0].content);
    expect(reviewerText).toContain("<plan>");
    expect(reviewerText).toContain("Exactly one highlighted plan");
    expect(reviewerText).not.toContain("<references>");

    p.send({ type: "set_auto_review", enabled: false });
    await p.next("workspace");
    p.close();
  });

  it("with approvals on, a planned flow waits for the user, then Approve starts the build", async () => {
    const p = new FakePlugin("null", (name, input) => (name === "link_flow" ? { links: 0 } : rendered(input)));
    await p.pair("proj-plan-flow");
    await approvals(p, true);

    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "plan_flow",
            input: {
              name: "Quill",
              platform: "mobile",
              summary: "Students sign up and take notes.",
              research: ["Students on phones between classes"],
              journeys: [{ name: "Get started", pages: ["welcome", "home"] }],
              scope: ["Teacher accounts: a later release"],
              pages: [
                { id: "welcome", name: "Welcome", purpose: "First impression", content: ["Logo"], links: ["home"] },
                { id: "home", name: "Home", purpose: "Notes", content: ["Notes"], links: [] },
              ],
            },
          },
        ],
      },
      { blocks: [{ type: "tool_use", name: "render", input: dsl }] },
      { blocks: [{ type: "text", text: "Two screens. Approve to build them." }] },
    );
    p.prompt("Design the Quill app");
    let flow;
    do flow = (await p.next("flow")).flow;
    while (flow?.status !== "awaiting_approval");
    expect(flow).toMatchObject({ journeys: [{ name: "Get started" }], scope: ["Teacher accounts: a later release"] });
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    // The render in the planning turn was refused, and no page turn started.
    expect(api.requests.at(-1).messages.at(-1).content[0]).toMatchObject({ is_error: true });
    const before = api.requests.length;
    await new Promise((r) => setTimeout(r, 100));
    expect(api.requests.length).toBe(before);

    // Approve & build is continue_flow: the page turns start.
    api.script(
      { blocks: [{ type: "text", text: "Welcome built." }] },
      { blocks: [{ type: "text", text: "Home built." }] },
    );
    p.send({ type: "continue_flow", model: null, context: { fileName: "Demo", pageName: "Page 1", selection: [] } });
    do flow = (await p.next("flow")).flow;
    while (flow?.status !== "paused");
    expect(api.requests.slice(before).some((r: any) => lastUserText(r).includes("Build page 1/2"))).toBe(true);

    await approvals(p, false);
    p.close();
  });
});

describe("skills from the chat", () => {
  it("/<skill> puts the skill in the prompt; switching it off hides it from the agent", async () => {
    const dir = join(process.env.NINEDESIGN_HOME!, "skills", "demo-taste");
    mkdirSync(join(dir, "references"), { recursive: true });
    writeFileSync(
      join(dir, "SKILL.md"),
      "---\nname: demo-taste\ndescription: >-\n  Gives pages taste.\n---\n# Demo taste\nUse one section per screen.",
    );
    writeFileSync(join(dir, "references", "layout.md"), "# Layout");
    const p = new FakePlugin();
    await p.pair("proj-skill-chat");
    p.send({ type: "get_workspace" });
    expect((await p.next("workspace")).workspace.skills.find((s) => s.name === "demo-taste")).toMatchObject({
      source: "user",
      enabled: true,
    });

    api.script({ blocks: [{ type: "text", text: "ok" }] });
    p.prompt("/demo-taste a hero for a coffee shop");
    await p.next("turn_end");
    const req = api.requests.at(-1)!;
    const first = req.messages[0].content;
    const text = typeof first === "string" ? first : first.map((b: any) => b.text ?? "").join("");
    expect(text).toContain('<skill name="demo-taste">');
    expect(text).toContain("Use one section per screen.");
    expect(text).toContain("- references/layout.md");
    expect(text).toContain("a hero for a coffee shop");
    expect(req.system[1].text).toContain("- demo-taste: Gives pages taste.");

    p.send({ type: "set_skill_enabled", name: "demo-taste", enabled: false });
    expect((await p.next("workspace")).workspace.skills.find((s) => s.name === "demo-taste")?.enabled).toBe(false);
    api.script({ blocks: [{ type: "text", text: "ok" }] });
    p.prompt("another page");
    await p.next("turn_end");
    expect(api.requests.at(-1)!.system[1].text).not.toContain("demo-taste");

    p.send({ type: "remove_skill", name: "demo-taste", scope: "user" });
    expect((await p.next("workspace")).workspace.skills.some((s) => s.name === "demo-taste")).toBe(false);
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

  it("/example keeps the selected frame as the example later designs follow", async () => {
    const p = new FakePlugin("null", (name, input: any) =>
      name === "get_selection"
        ? {
            nodes: [{ id: "7:7", name: "Dashboard" }],
            html: [{ id: input.ids[0], html: '<main class="p-6">x</main>' }],
          }
        : {},
    );
    await p.pair("proj-example");
    const before = api.requests.length;
    p.send({
      type: "prompt",
      sessionId: null,
      text: "/example",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "7:7", name: "Dashboard" }] },
    });
    expect((await p.next("notice")).text).toContain('Kept "Dashboard" as the example "dashboard"');
    expect((await p.next("turn_end")).stopReason).toBe("command");
    // Mechanical: the model is not asked, and the next turn's system prompt carries the list.
    expect(api.requests.length).toBe(before);
    expect((await workspaceSections("proj-example")).join("\n")).toContain("- dashboard: Dashboard");
    expect(await readExample("proj-example", "dashboard")).toMatchObject({
      html: '<main class="p-6">x</main>',
    });
    p.close();
  });

  it("/compare puts the design next to a live page the user linked, and refuses local addresses", async () => {
    const p = new FakePlugin("null", (name) =>
      name === "node_info" ? { nodes: [{ id: "1:1", width: 390, height: 844 }] } : {},
    );
    await p.pair("proj-compare");
    const ask = (text: string) =>
      p.send({
        type: "prompt",
        sessionId: null,
        text,
        model: null,
        context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "1:1", name: "Pricing", type: "FRAME" }] },
      });

    ask("/compare http://localhost:3000/pricing");
    expect((await p.next("error")).message).toMatch(/public https pages only/);
    await p.next("turn_end");

    api.script({ blocks: [{ type: "text", text: "Compared." }] });
    ask("/compare https://acme.example/pricing check the plan cards");
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    const text = JSON.stringify(api.requests.at(-1)!.messages.at(-1).content);
    expect(text).toContain("browse_reference open https://acme.example/pricing with viewport 390");
    expect(text).toContain("The user adds: check the plan cards");
    expect(text).toContain("Change nothing on the canvas");
    p.close();
  });

  it("keeps the user's reference links: the panel list, the system prompt, and what browse_reference may open", async () => {
    const p = new FakePlugin();
    await p.pair("proj-refs");
    p.send({ type: "get_workspace" });
    const first = (await p.next("workspace")).workspace.references;
    expect(first.links).toEqual([]);
    expect(first.builtin.map((b) => b.host)).toEqual(["shadcnspace.com", "shadcnblocks.com", "motionsites.ai"]);
    expect(first.builtin.every((b) => b.platform === "web")).toBe(true);

    p.send({ type: "add_reference", url: "http://192.168.0.1/admin" });
    expect((await p.next("error")).message).toMatch(/cannot be a reference/);
    p.send({ type: "add_reference", url: "mobbin.com/browse/ios/apps", note: "app screens", platform: "mobile" });
    expect((await p.next("notice")).text).toBe("Reference added: mobbin.com");
    expect((await p.next("workspace")).workspace.references.links).toEqual([
      { url: "https://mobbin.com/browse/ios/apps", note: "app screens", platform: "mobile" },
    ]);

    // The model learns about the saved link, and a site the user links in the chat opens too.
    // The refusal (no browser is started for it) lists what is allowed.
    api.script(
      {
        blocks: [
          { type: "tool_use", name: "browse_reference", input: { action: "open", url: "https://elsewhere.example/" } },
          // A web page does not learn from a site the user marked as mobile apps.
          { type: "tool_use", name: "browse_reference", input: { action: "open", url: "https://mobbin.com/browse" } },
        ],
      },
      { blocks: [{ type: "text", text: "ok" }] },
    );
    p.prompt("Make the pricing page feel like https://linear.app/pricing");
    await p.next("turn_end");
    expect(api.requests.at(-1)!.system[1].text).toContain("# Reference sites (added by the user)\n");
    expect(api.requests.at(-1)!.system[1].text).toContain(
      "- https://mobbin.com/browse/ios/apps [mobile apps] (app screens)",
    );
    const refused = api.requests.at(-1)!.messages.at(-1).content[0];
    expect(refused.is_error).toBe(true);
    expect(refused.content).toMatch(
      /elsewhere\.example is not a reference site \(allowed: shadcnspace\.com, shadcnblocks\.com, motionsites\.ai, mobbin\.com, linear\.app;/,
    );
    const wrongPlatform = api.requests.at(-1)!.messages.at(-1).content[1];
    expect(wrongPlatform.is_error).toBe(true);
    expect(wrongPlatform.content).toMatch(
      /mobbin\.com shows mobile apps, not designs for a website or web app\. Reference sites for a website or web app: shadcnspace\.com, shadcnblocks\.com, motionsites\.ai, linear\.app\./,
    );

    p.send({ type: "remove_reference", index: 0 });
    expect((await p.next("workspace")).workspace.references.links).toEqual([]);
    p.send({ type: "clear_reference_cache" });
    expect((await p.next("notice")).text).toMatch(/cached reference page|No reference pages were cached/);
    const refs = (await p.next("workspace")).workspace.references;
    expect(refs.cached).toBe(0);
    // The library: nothing collected in tests (the background sync is off), weekly refresh on by default.
    expect(refs.library).toEqual({ enabled: true, running: false, syncedAt: null, pages: 0, items: 0, newItems: 0 });
    p.send({ type: "set_reference_sync", enabled: false });
    expect((await p.next("workspace")).workspace.references.library.enabled).toBe(false);
    p.send({ type: "set_reference_sync", enabled: true });
    await p.next("workspace");
    p.close();
  });

  it("compacts a nearly full thread before a prompt: the model's own summary opens a new thread, in the same session", async () => {
    const p = new FakePlugin();
    await p.pair("proj-long");
    api.script({ blocks: [{ type: "text", text: "Made a hero section." }] });
    p.prompt("hero section");
    const first = (await p.next("session")).session;
    await p.next("turn_end");
    api.script({ blocks: [{ type: "text", text: "Added pricing." }] });
    p.prompt("add pricing", first.id);
    await p.next("turn_end");
    // Still one growing transcript: both prompts and the first reply.
    expect(api.requests.at(-1)!.messages).toHaveLength(3);
    const turnTools = api.requests.at(-1)!.tools.length;

    // The mock reports 160 tokens of context per request.
    process.env.NINEDESIGN_COMPACT_AT = "150";
    try {
      api.script(
        { blocks: [{ type: "text", text: SUMMARY }] },
        { blocks: [{ type: "text", text: "Added a footer." }] },
      );
      p.prompt("add a footer", first.id);
      expect((await p.next("notice")).text).toMatch(/Compacting the conversation: it is close to what .* can hold/);
      expect((await p.next("session")).session.id).toBe(first.id);
      const end = await p.next("turn_end");
      // The summary request: the whole thread plus the request, same tools (cached prefix), a small reply budget.
      const summary = api.requests.at(-2)!;
      expect(summary.messages).toHaveLength(5);
      expect(summary.messages.at(-1).content).toContain("<compaction>");
      expect(summary.messages.at(-1).content).toContain("**Latest**");
      expect(summary.tools).toHaveLength(turnTools);
      expect(summary.max_tokens).toBe(16000);
      // The prompt itself: a new thread that opens with the summary.
      const messages = api.requests.at(-1)!.messages;
      expect(messages).toHaveLength(1);
      const sent = messages[0].content as string;
      expect(sent).toContain("<conversation_summary>");
      expect(sent).toContain("Frame 12:40 Hero");
      expect(sent).not.toContain("<conversation_so_far>");
      expect(sent).not.toContain("<continue>");
      expect(sent).toContain("add a footer");
      // Both requests are paid for.
      expect(end.usage.inputTokens).toBe(200);
    } finally {
      delete process.env.NINEDESIGN_COMPACT_AT;
    }
    // The next prompt goes on in the new thread, without the summary again.
    api.script({ blocks: [{ type: "text", text: "Made it blue." }] });
    p.prompt("make it blue", first.id);
    await p.next("turn_end");
    const messages = api.requests.at(-1)!.messages;
    expect(messages).toHaveLength(3);
    expect(messages[2].content).not.toContain("<conversation_summary>");
    // The chat keeps the whole conversation, and the summary is not part of it.
    p.send({ type: "load_session", sessionId: first.id });
    const items = (await p.next("history")).items;
    expect(items.filter((i) => i.role === "user")).toHaveLength(4);
    expect(JSON.stringify(items)).not.toContain("Frame 12:40 Hero");
    p.close();
  });

  it("compaction without a usable summary starts the new thread from the chat's text", async () => {
    const p = new FakePlugin();
    await p.pair("proj-long-recap");
    api.script({ blocks: [{ type: "text", text: "Made a hero section." }] });
    p.prompt("hero section");
    const first = (await p.next("session")).session;
    await p.next("turn_end");
    process.env.NINEDESIGN_COMPACT_AT = "150";
    try {
      api.script({ blocks: [{ type: "text", text: "ok" }] }, { blocks: [{ type: "text", text: "Added a footer." }] });
      p.prompt("add a footer", first.id);
      await p.next("turn_end");
      const messages = api.requests.at(-1)!.messages;
      expect(messages).toHaveLength(1);
      expect(messages[0].content).toContain("<conversation_so_far>");
      expect(messages[0].content).toContain("User: hero section");
      expect(messages[0].content).not.toContain("<conversation_summary>");
    } finally {
      delete process.env.NINEDESIGN_COMPACT_AT;
    }
    p.close();
  });

  it("compacts between two steps of a turn and lets the model finish the request", async () => {
    const tools: string[] = [];
    const p = new FakePlugin("null", (name) => {
      tools.push(name);
      return { pages: [] };
    });
    await p.pair("proj-long-mid");
    process.env.NINEDESIGN_COMPACT_AT = "150";
    try {
      api.script(
        { blocks: [{ type: "tool_use", name: "get_page_overview", input: {} }] },
        // A tool call in the summary request is refused, not run.
        { blocks: [{ type: "tool_use", name: "get_page_overview", input: {} }] },
        { blocks: [{ type: "text", text: SUMMARY }] },
        { blocks: [{ type: "text", text: "The page is empty, so I drew the hero." }] },
      );
      p.prompt("look at the page and draw a hero");
      expect((await p.next("notice")).text).toMatch(/Compacting the conversation/);
      const end = await p.next("turn_end");
      expect(end.stopReason).toBe("end_turn");
      expect(tools).toEqual(["get_page_overview"]);
      const [, refused, summary, resumed] = api.requests.slice(-4);
      expect(refused!.messages.at(-1).content).toContain("**In progress**");
      expect(JSON.stringify(summary!.messages.at(-1).content)).toContain("No tools now");
      // The turn goes on in a new thread: summary, a note that the work is under way, the request again.
      expect(resumed!.messages).toHaveLength(1);
      const sent = resumed!.messages[0].content as string;
      expect(sent.indexOf("<conversation_summary>")).toBeGreaterThanOrEqual(0);
      expect(sent.indexOf("<continue>")).toBeGreaterThan(sent.indexOf("<conversation_summary>"));
      expect(sent.indexOf("look at the page and draw a hero")).toBeGreaterThan(sent.indexOf("<continue>"));
      expect(end.usage.inputTokens).toBe(400);
    } finally {
      delete process.env.NINEDESIGN_COMPACT_AT;
    }
    p.close();
  });

  it("a request the provider refuses as too long is retried on a new thread, from the chat's text", async () => {
    const p = new FakePlugin();
    await p.pair("proj-long-overflow");
    api.script({ blocks: [{ type: "text", text: "Made a hero section." }] });
    p.prompt("hero section");
    const first = (await p.next("session")).session;
    await p.next("turn_end");
    api.script(
      { blocks: [], error: { status: 400, message: "prompt is too long: 210000 tokens > 200000 maximum" } },
      { blocks: [{ type: "text", text: "Added a footer." }] },
    );
    p.prompt("add a footer", first.id);
    expect((await p.next("notice")).text).toMatch(/no longer fits/);
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    const messages = api.requests.at(-1)!.messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toContain("<conversation_so_far>");
    expect(messages[0].content).toContain("Made a hero section.");
    expect(messages[0].content).toContain("add a footer");

    // A request that does not fit on a thread of its own is an error, not a loop.
    const q = new FakePlugin();
    await q.pair("proj-long-overflow-2");
    const before = api.requests.length;
    api.script({ blocks: [], error: { status: 400, message: "prompt is too long: 210000 tokens > 200000 maximum" } });
    q.prompt("hero section");
    expect((await q.next("error")).message).toMatch(/prompt is too long/);
    await q.next("turn_end");
    expect(api.requests.length).toBe(before + 1);
    p.close();
    q.close();
  });

  it("the limit follows the context window the provider reports for the model", async () => {
    const p = new FakePlugin();
    await p.pair("proj-long-window");
    const model = { provider: "anthropic" as const, model: "claude-window-test" };
    // Half of a 300-token window is 150; a request holds 160.
    api.maxInputTokens = 300;
    try {
      api.script({ blocks: [{ type: "text", text: "Made a hero section." }] });
      p.prompt("hero section", null, model);
      const first = (await p.next("session")).session;
      await p.next("turn_end");
      api.script(
        { blocks: [{ type: "text", text: SUMMARY }] },
        { blocks: [{ type: "text", text: "Added a footer." }] },
      );
      p.prompt("add a footer", first.id, model);
      expect((await p.next("notice")).text).toMatch(/Compacting the conversation/);
      await p.next("turn_end");
      expect(api.requests.at(-1)!.messages[0].content).toContain("<conversation_summary>");
    } finally {
      delete api.maxInputTokens;
    }
    p.close();
  });

  it("/init exposes write_project_brief and saves PROJECT.md", async () => {
    const p = new FakePlugin("null", () => ({ pages: [] }));
    await p.pair("proj-init");
    api.script(
      {
        blocks: [
          {
            type: "tool_use",
            name: "write_project_brief",
            input: { markdown: "# Demo app\nA note-taking app for students." },
          },
        ],
      },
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

  it("offers the design system panel with a brief when the project has no system yet", async () => {
    const p = new FakePlugin("null", () => null);
    await p.pair("proj-brief-open");
    api.script(
      {
        blocks: [
          { type: "tool_use", name: "write_project_brief", input: { markdown: "# Spa booking\nFor women 25-40." } },
        ],
      },
      { blocks: [{ type: "text", text: "Brief written." }] },
    );
    p.prompt("a spa booking app, I'll pick the look myself");
    let notice = await p.next("notice");
    while (!notice.text.startsWith("Project brief saved")) notice = await p.next("notice");
    expect(notice.action).toBe("design_system");
    await p.next("turn_end");
    p.close();
  });

  it("/init asks about the product in an empty file instead of guessing", async () => {
    const empty = { pages: [{ name: "Page 1", current: true, topLevelCount: 0, frames: [] }] };
    const p = new FakePlugin("null", (name) => (name === "get_page_overview" ? empty : null));
    await p.pair("proj-init-empty");
    api.script({ blocks: [{ type: "text", text: "1. What is the product?" }] });
    p.prompt("/init a booking app for spas");
    await p.next("turn_end");
    const sent = JSON.stringify(api.requests.at(-1)!.messages);
    expect(sent).toContain("The file is empty");
    expect(sent).toContain("a booking app for spas");
    p.close();
  });

  it("/init learns from the designs in a file that has some", async () => {
    const full = { pages: [{ name: "Page 1", current: true, topLevelCount: 2, frames: [] }] };
    const p = new FakePlugin("null", (name) => (name === "get_page_overview" ? full : null));
    await p.pair("proj-init-full");
    api.script({ blocks: [{ type: "text", text: "Brief written." }] });
    p.prompt("/init");
    await p.next("turn_end");
    const sent = JSON.stringify(api.requests.at(-1)!.messages);
    expect(sent).toContain("Call get_page_overview");
    expect(sent).not.toContain("The file is empty");
    p.close();
  });

  it("/compact carries the conversation into a new session without a model call", async () => {
    const p = new FakePlugin();
    await p.pair("proj-compact");
    api.script({ blocks: [{ type: "text", text: "Made a hero section." }] });
    p.prompt("hero section");
    const first = (await p.next("session")).session;
    await p.next("turn_end");
    const calls = api.requests.length;

    p.prompt("/compact", first.id);
    expect((await p.next("turn_end")).stopReason).toBe("command");
    expect(api.requests.length).toBe(calls);
    const next = (await p.next("session")).session;
    expect(next.id).not.toBe(first.id);
    expect((await p.next("history")).items.map((i) => (i as { text: string }).text)).toEqual([
      "hero section",
      "Made a hero section.",
    ]);

    // The first prompt of the new session gets the carried-over conversation as a recap.
    api.script({ blocks: [{ type: "text", text: "Next." }] });
    p.prompt("add a footer", next.id);
    await p.next("turn_end");
    const sent = api.requests.at(-1)!.messages[0].content as string;
    expect(sent).toContain("<conversation_so_far>");
    expect(sent).toContain("User: hero section");
    p.close();
  });

  it("/dark says so and leaves no copy behind when the file has no Dark mode", async () => {
    // Several Figma plans allow one mode per collection, so the theme holds one set of colors and
    // `applyMode` warns instead of switching. A copy would look exactly like the original.
    const calls: { name: string; input: any }[] = [];
    const p = new FakePlugin("null", (name, input) => {
      calls.push({ name, input });
      if (name === "node_info") return { nodes: [{ name: "Pricing" }] };
      if (name === "duplicate")
        return { id: "9:1", name: "Pricing · Dark", warnings: ['No variable collection has a "Dark" mode.'] };
      if (name === "update") return { updated: [], deleted: input.delete, warnings: [] };
      return { ok: true };
    });
    await p.pair("proj-dark");
    p.send({
      type: "prompt",
      sessionId: null,
      text: "/dark",
      model: null,
      context: { fileName: "Demo", pageName: "Page 1", selection: [{ id: "7:1", name: "Pricing", type: "FRAME" }] },
    });

    expect((await p.next("error")).message).toMatch(/no "Dark" mode/);
    // The junk copy is removed, and nothing is measured in a mode the file does not have.
    expect(calls.map((c) => c.name)).toEqual(["node_info", "duplicate", "update"]);
    expect(calls[2]!.input).toEqual({ delete: ["9:1"] });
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
    const init = {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: "{}",
    };
    expect((await fetch(`${base}/mcp`, init)).status).toBe(401);
    const wrong = await fetch(`${base}/mcp`, { ...init, headers: { ...init.headers, authorization: "Bearer nope" } });
    expect(wrong.status).toBe(401);
    const browser = await fetch(`${base}/mcp`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${config.token}`, origin: "https://evil.example" },
    });
    expect(browser.status).toBe(403);
    await expect(mcpClient("wrong-token")).rejects.toThrow();
  });

  it("lists canvas and workspace tools with instructions", async () => {
    const client = await mcpClient();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "render",
        "render_html",
        "update",
        "screenshot",
        "get_project_context",
        "load_skill",
        "remember",
        "write_project_brief",
        "browse_reference",
      ]),
    );
    expect(names).not.toContain("apply_design_system");
    expect(client.getInstructions()).toContain("get_project_context");
    // Shared parts of a schema are written once ($defs): render's node types no longer repeat their properties.
    const render = (await client.listTools()).tools.find((t) => t.name === "render")!;
    expect(render.inputSchema).toHaveProperty("$defs");
    expect(JSON.stringify(render.inputSchema).length).toBeLessThan(20_000);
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
    const a = new FakePlugin(
      "null",
      (name, _i, source) => (calls.push(`a:${name}:${source}`), { rootId: "1:1" }),
      wsUrl,
    );
    const b = new FakePlugin(
      "null",
      (name, _i, source) => (calls.push(`b:${name}:${source}`), { rootId: "2:2" }),
      wsUrl,
    );
    await a.pair("proj-mcp-a");
    await b.pair("proj-mcp-b");
    a.send({
      type: "focus",
      context: { fileName: "File A", pageName: "Home", selection: [{ id: "1:5", name: "Hero", type: "FRAME" }] },
    });
    await new Promise((r) => setTimeout(r, 50));

    const client = await mcpClient();
    const ctx = await client.callTool({ name: "get_project_context", arguments: {} });
    expect(JSON.stringify(ctx.content)).toContain("File A");
    expect(JSON.stringify(ctx.content)).toContain("Hero (FRAME, id 1:5)");

    const res = await client.callTool({
      name: "render",
      arguments: { nodes: [{ id: "root", type: "frame", width: 390 }] },
    });
    expect(res.isError).toBeFalsy();
    expect(JSON.stringify(res.content)).toContain("1:1");
    expect(calls).toEqual(["a:render:mcp"]);

    const bad = await client.callTool({ name: "render", arguments: { nodes: [] } });
    expect(bad.isError).toBe(true);
    expect(calls).toHaveLength(1);

    if (chrome) {
      const html = await client.callTool({
        name: "render_html",
        arguments: { html: `<div class="p-4 bg-rose-50">Hi</div>`, width: 320 },
      });
      expect(html.isError).toBeFalsy();
      expect(JSON.stringify(html.content)).toContain("1:1");
      expect(calls).toEqual(["a:render:mcp", "a:render:mcp"]);
      calls.pop();
    }

    const remembered = await client.callTool({
      name: "remember",
      arguments: { scope: "project", text: "Use 12px radius on cards" },
    });
    expect(remembered.isError).toBeFalsy();
    expect((await a.next("notice")).text).toContain("12px radius");
    expect(await readMemory("project", "proj-mcp-a")).toEqual([expect.stringMatching(/^Use 12px radius on cards/)]);

    await client.close();
    a.close();
    b.close();
  });
});

describe("switching models within a session (Anthropic → OpenAI → Gemini → OpenAI-compatible)", () => {
  let openai: MockProvider;
  let gemini: MockProvider;
  let compatible: MockProvider;
  beforeAll(async () => {
    openai = await startMockOpenAI();
    gemini = await startMockGemini();
    compatible = await startMockOpenAI(["llama-local", "qwen-local"]);
    process.env.OPENAI_BASE_URL = openai.url;
    process.env.NINEDESIGN_GEMINI_BASE_URL = gemini.url;
  });
  afterAll(async () => {
    await Promise.all([openai.close(), gemini.close(), compatible.close()]);
    delete process.env.OPENAI_BASE_URL;
    delete process.env.NINEDESIGN_GEMINI_BASE_URL;
  });

  it("verifies and stores keys, lists models and routes each prompt to the chosen model", async () => {
    const shots: string[] = [];
    const p = new FakePlugin("null", (name) => {
      shots.push(name);
      return name === "screenshot"
        ? { kind: "image", mediaType: "image/png", base64: "iVBORw0KGgo=", width: 10, height: 10 }
        : { rootId: "5:5" };
    });
    await p.pair("proj-multi");

    // Keys: a wrong one is rejected, a good one is verified by listing models and saved.
    p.send({ type: "set_api_key", provider: "openai", key: "sk-wrong" });
    expect((await p.next("error")).message).toMatch(/rejected by OpenAI API/);
    p.send({ type: "set_api_key", provider: "openai", key: "sk-openai-test" });
    expect(await p.next("api_key_saved")).toMatchObject({ provider: "openai", storage: "file" });
    let providers = (await p.next("providers")).providers;
    expect(providers.find((x) => x.id === "openai")).toMatchObject({
      ready: true,
      models: [{ id: "gpt-test-2" }, { id: "gpt-test-1" }],
    });
    // Context windows, where the endpoint lists them (compaction follows them).
    expect(providers.find((x) => x.id === "openai")!.models.map((m) => m.contextWindow)).toEqual([undefined, 131072]);
    p.send({ type: "set_api_key", provider: "gemini", key: "gemini-test-key" });
    await p.next("api_key_saved");
    providers = (await p.next("providers")).providers;
    expect(providers.find((x) => x.id === "gemini")!.models).toMatchObject([
      { id: "gemini-test-pro", contextWindow: 1048576 },
    ]);
    p.send({ type: "set_api_key", provider: "compatible", key: "sk-openai-test", baseUrl: `${compatible.url}/` });
    await p.next("api_key_saved");
    providers = (await p.next("providers")).providers;
    expect(providers.find((x) => x.id === "compatible")).toMatchObject({
      ready: true,
      baseUrl: compatible.url,
      models: [{ id: "qwen-local" }, { id: "llama-local" }],
    });

    // 1) Claude
    api.script({ blocks: [{ type: "text", text: "Claude drew a hero." }] });
    p.prompt("Design a hero", null, { provider: "anthropic", model: "claude-sonnet-5-5" });
    const { session } = await p.next("session");
    expect((await p.next("turn_end")).model).toEqual({ provider: "anthropic", model: "claude-sonnet-5-5" });
    expect(api.requests.at(-1)!.model).toBe("claude-sonnet-5-5");

    // 2) OpenAI: tool call, then text. Gets the system prompt, tools and a recap of the Claude turn.
    openai.script(
      { tool: { name: "render", args: { nodes: [{ id: "root", type: "frame", width: 390 }] } } },
      { text: "GPT added a card." },
    );
    p.prompt("Add a card", session.id, { provider: "openai", model: "gpt-test-2" });
    const end = await p.next("turn_end");
    expect(end).toMatchObject({
      stopReason: "end_turn",
      usage: { inputTokens: 60, cacheReadTokens: 40, outputTokens: 14 },
    });
    const [o1, o2] = openai.requests.slice(-2);
    expect(o1!.model).toBe("gpt-test-2");
    expect(o1!.reasoning_effort).toBe("high");
    // One cache key for the thread's requests, so OpenAI routes them to the same prompt cache.
    expect(o1!.prompt_cache_key).toMatch(/^[0-9a-f]{32}$/);
    expect(o1!.messages[0]).toMatchObject({ role: "system", content: expect.stringContaining("You are 9design") });
    expect(o1!.messages[1].content).toContain("User: Design a hero");
    expect(o1!.messages[1].content).toContain("Claude drew a hero.");
    expect(o1!.tools.map((t: any) => t.function.name)).toContain("render");
    expect(o2!.messages.map((m: any) => m.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(o2!.messages[3].content).toContain("5:5");
    expect(o2!.prompt_cache_key).toBe(o1!.prompt_cache_key);

    // 3) Gemini: screenshot comes back as a multimodal function response; the thought signature is preserved.
    gemini.script({ tool: { name: "screenshot", args: {} } }, { text: "Gemini reviewed it." });
    p.prompt("Check it", session.id, { provider: "gemini", model: "gemini-test-pro" });
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    const [g1, g2] = gemini.requests.slice(-2);
    expect(g1!.url).toContain("/models/gemini-test-pro:streamGenerateContent");
    expect(g1!.systemInstruction.parts[0].text).toContain("You are 9design");
    expect(g1!.contents[0].parts[0].text).toContain("GPT added a card.");
    expect(g2!.contents[1].parts[0]).toMatchObject({
      functionCall: { name: "screenshot" },
      thoughtSignature: "sig-123",
    });
    expect(g2!.contents[2].parts[0].functionResponse).toMatchObject({
      name: "screenshot",
      parts: [{ inlineData: { mimeType: "image/png" } }],
    });
    expect(shots).toEqual(["render", "screenshot"]);

    // 4) OpenAI-compatible endpoint: no reasoning_effort.
    compatible.script({ text: "Local model says hi." });
    p.prompt("Hello", session.id, { provider: "compatible", model: "llama-local" });
    await p.next("turn_end");
    expect(compatible.requests.at(-1)).toMatchObject({ model: "llama-local" });
    expect(compatible.requests.at(-1)!.reasoning_effort).toBeUndefined();

    // 5) Back to the same Claude model: its own transcript continues, with only the missed turns recapped.
    api.script({ blocks: [{ type: "text", text: "Claude again." }] });
    p.prompt("Final polish", session.id, { provider: "anthropic", model: "claude-sonnet-5-5" });
    await p.next("turn_end");
    const back = api.requests.at(-1)!.messages;
    expect(back.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(back[2].content).toContain("GPT added a card.");
    expect(back[2].content).not.toContain("User: Design a hero");

    p.send({ type: "load_session", sessionId: session.id });
    const history = (await p.next("history")).items;
    expect(history.filter((i) => i.role === "assistant").map((i) => (i as { model?: string }).model)).toEqual([
      "Sonnet 5.5",
      "gpt-test-2",
      "gemini-test-pro",
      "llama-local",
      "Sonnet 5.5",
    ]);

    // Default model persists; removing a key makes the provider unavailable again.
    p.send({ type: "set_default_model", model: { provider: "gemini", model: "gemini-test-pro" } });
    expect((await p.next("providers")).defaultModel).toEqual({ provider: "gemini", model: "gemini-test-pro" });
    p.send({ type: "remove_api_key", provider: "gemini" });
    const after = await p.next("providers");
    expect(after.providers.find((x) => x.id === "gemini")!.ready).toBe(false);
    expect(after.defaultModel?.provider).not.toBe("gemini");
    p.close();
  });

  it("compacts between two steps on OpenAI and Gemini too", async () => {
    const p = new FakePlugin("null", () => ({ pages: [] }));
    await p.pair("proj-multi-compact");
    p.send({ type: "set_api_key", provider: "gemini", key: "gemini-test-key" });
    await p.next("api_key_saved");
    // The mocks report 57 (OpenAI) and 34 (Gemini) tokens per request.
    process.env.NINEDESIGN_COMPACT_AT = "30";
    try {
      openai.script({ tool: { name: "get_page_overview", args: {} } }, { text: SUMMARY }, { text: "GPT finished." });
      p.prompt("Tidy the page", null, { provider: "openai", model: "gpt-test-1" });
      expect((await p.next("turn_end")).stopReason).toBe("end_turn");
      const [summary, resumed] = openai.requests.slice(-2);
      expect(summary!.messages.map((m: any) => m.role)).toEqual(["system", "user", "assistant", "tool", "user"]);
      expect(summary!.messages[4].content).toContain("<compaction>");
      expect(resumed!.messages.map((m: any) => m.role)).toEqual(["system", "user"]);
      expect(resumed!.messages[1].content).toContain("<conversation_summary>");
      expect(resumed!.messages[1].content).toContain("<continue>");
      expect(resumed!.messages[1].content).toContain("Tidy the page");

      gemini.script({ tool: { name: "get_page_overview", args: {} } }, { text: SUMMARY }, { text: "Gemini finished." });
      p.prompt("Tidy it again", null, { provider: "gemini", model: "gemini-test-pro" });
      expect((await p.next("turn_end")).stopReason).toBe("end_turn");
      const [g1, g2] = gemini.requests.slice(-2);
      expect(g1!.contents).toHaveLength(4);
      expect(g1!.contents[3].parts[0].text).toContain("<compaction>");
      expect(g2!.contents).toHaveLength(1);
      expect(g2!.contents[0].parts[0].text).toContain("<conversation_summary>");
      expect(g2!.contents[0].parts[0].text).toContain("Tidy it again");
    } finally {
      delete process.env.NINEDESIGN_COMPACT_AT;
    }
    p.send({ type: "remove_api_key", provider: "gemini" });
    await p.next("providers");
    p.close();
  });

  it("explains when the chosen provider is not set up", async () => {
    const p = new FakePlugin();
    await p.pair("proj-multi-2");
    p.prompt("hi", null, { provider: "codex", model: "default" });
    expect((await p.next("error")).message).toMatch(/Codex is not installed/);
    p.close();
  });
});

describe("CLI providers (the user's own Claude Code / Codex, run headless)", () => {
  let server: Server;
  let wsUrl: string;
  let logFile: string;
  let codexLog: string;
  const CC: ModelRef = { provider: "claude-code", model: "default" };
  const saved = { ...process.env };

  beforeAll(async () => {
    process.env.NINEDESIGN_CLAUDE_BIN = fileURLToPath(new URL("./fake-claude.mjs", import.meta.url));
    process.env.NINEDESIGN_CODEX_BIN = fileURLToPath(new URL("./fake-codex.mjs", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "fake-cli-"));
    logFile = join(dir, "claude.jsonl");
    codexLog = join(dir, "codex.jsonl");
    process.env.FAKE_CLAUDE_LOG = logFile;
    process.env.FAKE_CODEX_LOG = codexLog;
    server = await listen(config);
    wsUrl = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.close();
    for (const k of [
      "NINEDESIGN_CLAUDE_BIN",
      "NINEDESIGN_CODEX_BIN",
      "FAKE_CLAUDE_LOG",
      "FAKE_CODEX_LOG",
      "FAKE_CLAUDE_LOGGED_OUT",
    ]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const runs = (file = logFile): any[] =>
    existsSync(file)
      ? readFileSync(file, "utf8")
          .trim()
          .split("\n")
          .map((l) => JSON.parse(l))
      : [];

  async function plugin(onTool?: (name: string, input: any, source: string) => unknown) {
    const p = new FakePlugin("null", onTool, wsUrl);
    await p.pair("proj-cc");
    p.send({ type: "refresh_providers" });
    const { providers } = await p.next("providers");
    expect(providers.find((x) => x.id === "claude-code")).toMatchObject({
      ready: true,
      cli: { installed: true, loggedIn: true, version: "9.9.9", plan: "max" },
    });
    expect(providers.find((x) => x.id === "codex")).toMatchObject({ ready: true, cli: { authMethod: "chatgpt" } });
    // Account details from `claude auth status` never leave the companion.
    expect(JSON.stringify(providers)).not.toMatch(/someone@example\.com|org-1/);
    return p;
  }

  it("runs a turn through Claude Code, which draws via a turn-scoped MCP token", async () => {
    const calls: string[] = [];
    const p = await plugin((name, _i, source) => (calls.push(`${name}:${source}`), { rootId: "9:9" }));
    p.prompt("DRAW a pricing card", null, CC);
    const end = await p.next("turn_end");
    expect(end).toMatchObject({
      stopReason: "end_turn",
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 100 },
    });
    // The tool call counts as this turn's own work, not as an external MCP client.
    expect(calls).toEqual(["render:agent"]);
    const text = p.received
      .filter((m) => m.type === "text_delta")
      .map((m: any) => m.text)
      .join("");
    expect(text).toBe("Done: made a card.");

    const [run] = runs();
    expect(run.args).toEqual(
      expect.arrayContaining([
        "-p",
        "--strict-mcp-config",
        "--permission-mode",
        "dontAsk",
        "--allowedTools",
        "mcp__9design",
      ]),
    );
    expect(run.args[run.args.indexOf("--tools") + 1]).toBe(""); // no Bash, no file tools
    expect(run.args).toContain("--session-id");
    expect(run.args).not.toContain("--model");
    expect(run.cwd).toContain(join("projects", "proj-cc"));
    expect(run.sawApiKey).toBe(false); // the companion's API keys never reach the CLI
    expect(run.system).toContain("You are 9design");
    // The system prompt stays the same all chat long; the workspace opens the session's first prompt.
    expect(run.system).not.toContain("# Design system");
    expect(run.prompt).toMatch(/^<workspace>[\s\S]*# Design system[\s\S]*<\/workspace>/);
    expect(run.prompt).toContain("<context>");
    const auth = run.mcp.mcpServers["9design"].headers.Authorization as string;
    expect(auth).not.toContain(config.token); // never the long-lived pairing token
    expect(readdirSync(join(process.env.NINEDESIGN_HOME!, "run"))).toEqual([]); // per-turn files removed

    // The turn token is dead once the turn is over.
    const late = await fetch(run.mcp.mcpServers["9design"].url, {
      method: "POST",
      headers: {
        authorization: auth,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(late.status).toBe(401);

    // Second turn on another Claude model resumes the same Claude Code session.
    const { session } = await p.next("session");
    p.prompt("Make it blue", session.id, { provider: "claude-code", model: "sonnet" });
    await p.next("turn_end");
    const second = runs()[1];
    const firstId = run.args[run.args.indexOf("--session-id") + 1];
    expect(second.args[second.args.indexOf("--resume") + 1]).toBe(firstId);
    expect(second.args[second.args.indexOf("--model") + 1]).toBe("sonnet");
    expect(second.prompt).not.toContain("<conversation_so_far>");
    // Nothing changed in the workspace: the resumed session already has it.
    expect(second.prompt).not.toContain("<workspace>");
    expect(second.system).toBe(run.system);

    // Then Codex in the same session: it gets a recap, the token via env, and no API keys.
    p.prompt("DRAW it for mobile", session.id, { provider: "codex", model: "default" });
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    const cx = runs(codexLog)[0];
    expect(cx.tokenInEnv).toBe(true);
    expect(cx.sawApiKey).toBe(false);
    expect(cx.prompt).toContain("User: DRAW a pricing card");
    expect(calls).toEqual(["render:agent", "render:agent"]);

    p.send({ type: "load_session", sessionId: session.id });
    expect((await p.next("history")).items).toEqual([
      { role: "user", text: "DRAW a pricing card" },
      { role: "tool", name: "render" },
      { role: "assistant", text: "Done: made a card.", model: "Claude Code" },
      { role: "summary", summary: expect.objectContaining({ status: "done" }) },
      { role: "user", text: "Make it blue" },
      { role: "assistant", text: "Done: made a card.", model: "Sonnet" },
      { role: "user", text: "DRAW it for mobile" },
      { role: "tool", name: "render" },
      { role: "assistant", text: "Codex made it.", model: "Codex" },
      { role: "summary", summary: expect.objectContaining({ status: "done" }) },
    ]);

    // Codex resumes its own thread next time.
    p.prompt("Smaller", session.id, { provider: "codex", model: "default" });
    await p.next("turn_end");
    expect(runs(codexLog)[1].args.slice(-3)).toEqual(["resume", "thread-abc", "-"]);
    p.close();
  });

  it("runs /init through Claude Code without taking the companion down", async () => {
    const calls: string[] = [];
    const p = await plugin((name) => {
      calls.push(name);
      return name === "render" ? { rootId: "1:1", created: { root: "1:1" } } : null;
    });
    // DRAW makes the fake CLI call a tool over MCP, which registers the /init turn's tools.
    p.prompt("/init DRAW", null, CC);
    expect((await p.next("turn_end")).stopReason).toBe("end_turn");
    expect(calls).toContain("render");
    p.close();
  });

  it("keeps Claude Code warm between the turns of a chat", async () => {
    process.env.NINEDESIGN_CLI_KEEPALIVE = "on";
    try {
      const calls: string[] = [];
      const p = await plugin((name, _i, source) => (calls.push(`${name}:${source}`), { rootId: "9:9" }));
      const before = runs().length;
      p.prompt("DRAW a card", null, CC);
      expect((await p.next("turn_end")).stopReason).toBe("end_turn");
      const { session } = await p.next("session");
      const first = runs()[before];

      // Between turns the process lives on, but its MCP token opens nothing.
      const server9 = first.mcp.mcpServers["9design"];
      const idle = await fetch(server9.url, {
        method: "POST",
        headers: {
          authorization: server9.headers.Authorization,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(idle.status).toBe(401);

      // The next prompt goes to the same process, and its token works again for that turn.
      p.prompt("DRAW it in blue", session.id, CC);
      expect((await p.next("turn_end")).stopReason).toBe("end_turn");
      const second = runs()[before + 1];
      expect(second.pid).toBe(first.pid);
      expect(second.prompt).toContain("DRAW it in blue");
      expect(calls).toEqual(["render:agent", "render:agent"]);

      // Another model needs another process, which resumes the session.
      p.prompt("Smaller", session.id, { provider: "claude-code", model: "sonnet" });
      await p.next("turn_end");
      const third = runs()[before + 2];
      expect(third.pid).not.toBe(first.pid);
      const firstId = first.args[first.args.indexOf("--session-id") + 1];
      expect(third.args[third.args.indexOf("--resume") + 1]).toBe(firstId);
      p.close();
    } finally {
      delete process.env.NINEDESIGN_CLI_KEEPALIVE;
      claudeProcesses.closeAll();
    }
  });

  it("stops the CLI when the user aborts", async () => {
    const p = await plugin();
    p.prompt("HANG forever", null, CC);
    await new Promise((r) => setTimeout(r, 300));
    p.send({ type: "abort" });
    expect((await p.next("turn_end")).stopReason).toBe("aborted");
    p.close();
  });

  it("ends the plugin's turn on abort even when no turn is running", async () => {
    // A restarted companion has no turn, but the reconnected plugin may still think one runs.
    const p = await plugin();
    p.send({ type: "abort" });
    expect((await p.next("turn_end")).stopReason).toBe("aborted");
    p.close();
  });

  it("removes per-turn files left by a companion that was killed mid-turn", async () => {
    const stale = join(process.env.NINEDESIGN_HOME!, "run", "stale-turn");
    mkdirSync(stale, { recursive: true });
    writeFileSync(join(stale, "mcp.json"), "{}");
    const server = await listen(config);
    await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(stale)).toBe(false);
    server.close();
  });

  it("explains when Claude Code is not signed in", async () => {
    const p = await plugin();
    process.env.FAKE_CLAUDE_LOGGED_OUT = "1";
    p.send({ type: "refresh_providers" });
    expect((await p.next("providers")).providers.find((x) => x.id === "claude-code")!.ready).toBe(false);
    p.prompt("A login screen", null, CC);
    expect((await p.next("error")).message).toMatch(/not signed in/);
    expect((await p.next("turn_end")).stopReason).toBe("error");
    delete process.env.FAKE_CLAUDE_LOGGED_OUT;
    p.close();
  });
});
