import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientMessage, DesignPlan, Flow, ProviderInfo, ServerMessage, Workspace } from "@9design/shared";
import type { UiToMain } from "../src/messages";
import { flowGroups } from "../src/ui/flow";
import { fileKind, sentFiles } from "../src/ui/lib/file-kind";
import { sourceLabel } from "../src/ui/plan";
import { APPROVE_PROMPT, createAppController } from "../src/ui/store/app-controller";
import { createAppStore, type AppState, type AppStore } from "../src/ui/store/app-store";
import { TEXT_FLUSH_MS } from "../src/ui/store/chat-feed";
import { selectNeedsDesignSystem, selectNeedsOnboarding, selectWorking } from "../src/ui/store/selectors";

const PROVIDERS = [
  {
    id: "anthropic",
    kind: "api",
    label: "Anthropic",
    ready: true,
    status: "Ready",
    models: [{ id: "claude-test", label: "Claude Test" }],
    defaultModel: "claude-test",
  },
  { id: "openai", kind: "api", label: "OpenAI", ready: false, status: "No key", models: [] },
] as unknown as ProviderInfo[];

const MODEL = { provider: "anthropic", model: "claude-test" } as const;
const ZERO = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

function setup(init: Partial<AppState> = {}) {
  const store: AppStore = createAppStore({ providers: PROVIDERS, model: MODEL, ...init });
  const sent: ClientMessage[] = [];
  const toMain: UiToMain[] = [];
  const stick = vi.fn();
  let clock = 1_000_000;
  const app = createAppController({ store, toMain: (m) => toMain.push(m), now: () => clock });
  app.attach({ send: (m) => sent.push(m) });
  app.bindScroll(stick);
  const server = (msg: ServerMessage) => app.onServerMessage(msg);
  const advance = (ms: number) => (clock += ms);
  return { store, app, sent, toMain, stick, server, advance, state: () => store.getState() };
}

const workspace = (over: Partial<Workspace> = {}) =>
  ({ skills: [], brief: "", designSystem: null, autoReview: true, ...over }) as unknown as Workspace;

const flow = (statuses: Flow["pages"][number]["status"][], kind?: Flow["kind"]) =>
  ({
    id: "f",
    name: "Checkout",
    kind,
    status: "building",
    pages: statuses.map((status, i) => ({ id: `p${i}`, name: `Page ${i + 1}`, status, links: [], purpose: "" })),
  }) as unknown as Flow;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("streamed text", () => {
  it("batches deltas into one assistant row named after the model", () => {
    const { server, state } = setup();
    server({ type: "text_delta", text: "Hel" });
    server({ type: "text_delta", text: "lo" });
    expect(state().items).toEqual([]);

    vi.advanceTimersByTime(TEXT_FLUSH_MS);
    expect(state().items).toEqual([{ kind: "assistant", text: "Hello", model: "Claude Test" }]);

    server({ type: "text_delta", text: "!" });
    vi.advanceTimersByTime(TEXT_FLUSH_MS);
    expect(state().items).toEqual([{ kind: "assistant", text: "Hello!", model: "Claude Test" }]);
  });

  it("lands text before whatever message follows it", () => {
    const { server, state } = setup();
    server({ type: "text_delta", text: "Done." });
    server({ type: "notice", text: "Line 1\nLine 2" });
    expect(state().items.map((i) => i.kind)).toEqual(["assistant", "info"]);
  });

  it("keeps a notice with a button in the chat, and the button opens its panel section", () => {
    const { app, server, state } = setup();
    server({ type: "notice", text: "Photos are placeholders.", action: "photo_keys" });
    expect(state().items).toEqual([{ kind: "info", text: "Photos are placeholders.", action: "photo_keys" }]);
    expect(state().toast).toBe("");

    app.openPanel("models", "photos");
    expect(state()).toMatchObject({ panel: "models", panelFocus: "photos" });
    app.closePanel();
    expect(state()).toMatchObject({ panel: null, panelFocus: null });
  });

  it("drops unshown text when a new chat starts", () => {
    const { app, server, state } = setup();
    server({ type: "text_delta", text: "stale" });
    app.newSession();
    vi.advanceTimersByTime(TEXT_FLUSH_MS);
    expect(state().items).toEqual([]);
  });
});

describe("tool calls", () => {
  it("runs a valid call on the canvas and reports its result", () => {
    const { app, server, sent, toMain, state } = setup();
    server({ type: "tool_call", callId: "c1", name: "get_selection", input: {}, source: "agent" });
    expect(toMain).toContainEqual({ type: "run_tool", callId: "c1", name: "get_selection", input: {}, assets: {} });
    expect(state().items).toMatchObject([{ kind: "tool", callId: "c1", state: "running" }]);

    app.onMainMessage({ type: "tool_done", callId: "c1", ok: true, result: { nodes: [] } });
    expect(state().items).toMatchObject([{ kind: "tool", callId: "c1", state: "ok" }]);
    expect(sent).toContainEqual({ type: "tool_result", callId: "c1", ok: true, result: { nodes: [] } });
  });

  it("refuses unknown tools and input that is not an object, without reaching the canvas", () => {
    const { server, sent, toMain, state } = setup();
    server({ type: "tool_call", callId: "c1", name: "get_selection", input: [1, 2], source: "agent" });
    server({ type: "tool_call", callId: "c2", name: "no_such_tool", input: {}, source: "agent" });

    expect(toMain.filter((m) => m.type === "run_tool")).toEqual([]);
    expect(state().items).toMatchObject([{ state: "error" }, { state: "error" }]);
    expect(sent).toContainEqual({ type: "tool_result", callId: "c2", ok: false, error: "Unknown tool no_such_tool" });
    expect(sent).toContainEqual({
      type: "tool_result",
      callId: "c1",
      ok: false,
      error: "get_selection: input must be an object",
    });
  });

  it("leaves the properties of a tool's input to the companion's schemas", () => {
    // The companion validates every input against the DSL schemas before it sends the call, so the
    // UI no longer parses it again (that meant bundling Zod, 445 KB, into the plugin).
    const { server, toMain } = setup();
    server({ type: "tool_call", callId: "c1", name: "get_selection", input: { ids: "x" }, source: "agent" });

    expect(toMain).toContainEqual({
      type: "run_tool",
      callId: "c1",
      name: "get_selection",
      input: { ids: "x" },
      assets: {},
    });
  });

  it("keeps bookkeeping tools out of the chat", () => {
    const { server, state } = setup();
    server({ type: "tool_call", callId: "c1", name: "nodes_exist", input: { ids: [] }, source: "agent" });
    expect(state().items).toEqual([]);
  });

  it("announces Claude Code once per burst of activity", () => {
    const { server, advance, state } = setup();
    const call = (callId: string) =>
      server({ type: "tool_call", callId, name: "get_selection", input: {}, source: "mcp" });
    call("a");
    advance(30_000);
    call("b");
    advance(61_000);
    call("c");
    expect(state().items.filter((i) => i.kind === "info")).toHaveLength(2);
  });

  it("counts /selftest calls on one progress line", () => {
    const { app, server, state } = setup();
    app.sendPrompt("/selftest");
    server({ type: "tool_call", callId: "c1", name: "get_selection", input: {}, source: "agent" });
    server({ type: "tool_call", callId: "c2", name: "get_selection", input: {}, source: "agent" });

    expect(state().quiet).toEqual({ done: 2, label: "Reading the selection" });
    expect(state().items.map((i) => i.kind)).toEqual(["user"]);

    server({ type: "turn_end", stopReason: "end", usage: { inputTokens: 0, outputTokens: 0 } as never });
    expect(state().quiet).toBeNull();
  });
});

describe("prompts", () => {
  it("sends the prompt with the session, context and model", () => {
    const { app, sent, toMain, stick, state } = setup();
    app.sendPrompt("A login screen", [{ mediaType: "image/png", data: "x" }], []);

    expect(toMain).toContainEqual({ type: "turn_boundary", end: false });
    expect(state().items).toEqual([
      { kind: "user", text: "A login screen", files: [{ label: "1 image", kind: "image" }] },
    ]);
    expect(stick).toHaveBeenCalled();
    expect(state().busy).toBe(true);
    expect(sent.at(-1)).toMatchObject({
      type: "prompt",
      sessionId: null,
      text: "A login screen",
      model: MODEL,
      attachments: [{ mediaType: "image/png", data: "x" }],
    });
    expect(sent.at(-1)).not.toHaveProperty("files");
  });

  it("shows a few attached files by name with their type, and many as a count", () => {
    const { app, state } = setup();
    app.sendPrompt(
      "Match these",
      [{ mediaType: "image/png", data: "x", name: "hero.png" }],
      [
        { path: "brand/tokens.css", text: "" },
        { path: "data/prices.csv", text: "" },
      ],
    );
    expect(state().items.at(-1)).toEqual({
      kind: "user",
      text: "Match these",
      files: [
        { label: "hero.png", kind: "image" },
        { label: "tokens.css", kind: "code" },
        { label: "prices.csv", kind: "sheet" },
      ],
    });

    const folder = Array.from({ length: 5 }, (_, i) => ({ path: `src/f${i}.ts`, text: "" }));
    expect(sentFiles([], folder)).toEqual([{ label: "5 files", kind: "file", many: true }]);
    expect(fileKind("Brand Styleguide.pdf")).toBe("pdf");
    expect(fileKind("notes.DOCX")).toBe("document");
    expect(fileKind("README")).toBe("file");
  });

  it("names an attached PDF once, not each page image and its text", () => {
    const { app, sent, state } = setup();
    const page = (n: number) => ({
      mediaType: "image/png" as const,
      data: "x",
      name: `Guide.pdf, page ${n}`,
      from: "brand/Guide.pdf",
    });
    app.sendPrompt(
      "Use the guide",
      [page(1), page(2), { mediaType: "image/png", data: "y" }],
      [{ path: "brand/Guide.pdf.txt", text: "Colors", from: "brand/Guide.pdf" }],
    );

    expect(state().items).toEqual([
      {
        kind: "user",
        text: "Use the guide",
        files: [
          { label: "Guide.pdf", kind: "pdf" },
          { label: "1 image", kind: "image" },
        ],
      },
    ]);
    const message = sent.at(-1) as { attachments: object[]; files: object[] };
    expect(message.attachments).toHaveLength(3);
    expect([...message.attachments, ...message.files].some((a) => "from" in a)).toBe(false);
  });

  it("ignores prompts while a turn runs", () => {
    const { app, sent } = setup({ busy: true });
    app.sendPrompt("Again");
    expect(sent).toEqual([]);
  });

  it("handles /clear and /help in the plugin", () => {
    const { app, sent, state } = setup({ items: [{ kind: "user", text: "old" }] });
    app.sendPrompt("/clear");
    expect(state()).toMatchObject({ items: [], session: null, flow: null, plan: null, review: null });

    app.sendPrompt("/help");
    expect(state().items).toMatchObject([{ kind: "info" }]);
    expect(sent).toEqual([]);
  });

  it("marks the review card stale when a new turn starts", () => {
    const { app, state } = setup({ review: { status: "done" } as never });
    app.sendPrompt("Next");
    expect(state().reviewStale).toBe(true);
  });
});

describe("server messages", () => {
  it("asks for sessions and the workspace once paired", () => {
    const { server, sent, state } = setup();
    server({ type: "hello_ok", protocol: 1, mcpUrl: "http://x/mcp", providers: PROVIDERS, defaultModel: null });
    expect(sent.map((m) => m.type)).toEqual(["focus", "list_sessions", "get_workspace"]);
    // No saved default: the first ready provider's model, so the first prompt has somewhere to go.
    expect(state()).toMatchObject({ mcpUrl: "http://x/mcp", update: "", model: MODEL });
  });

  it("keeps the chosen model while its provider is ready, and never one that cannot answer", () => {
    const { server, state } = setup({ notice: "old" });
    const notReady = { provider: "openai", model: "gpt" } as const;
    server({ type: "providers", providers: PROVIDERS, defaultModel: notReady });
    expect(state().model).toEqual(MODEL);
    expect(state().notice).toBe("");

    // Everything signed out: no model, so the plugin asks to connect one instead of failing a prompt.
    server({ type: "providers", providers: PROVIDERS.map((p) => ({ ...p, ready: false })), defaultModel: notReady });
    expect(state().model).toBeNull();
  });

  it("opens the models panel instead of sending a prompt no model can answer", () => {
    const { sent, state, app } = setup({ providers: PROVIDERS.map((p) => ({ ...p, ready: false })), model: null });
    app.sendPrompt("A pricing page");
    expect(sent.some((m) => m.type === "prompt")).toBe(false);
    expect(state().panel).toBe("models");
  });

  it("shows a past session and scrolls to its end", () => {
    const { server, stick, state } = setup({ undoAvailable: true });
    server({
      type: "history",
      sessionId: "s",
      items: [
        { role: "user", text: "Hi" },
        { role: "tool", name: "render" },
        { role: "tool", name: "kit_read" },
        { role: "assistant", text: "Drawn", model: "Claude Test" },
      ],
    });
    expect(state().items).toEqual([
      { kind: "user", text: "Hi" },
      { kind: "tool", callId: "", name: "render", label: "Drawing", state: "ok" },
      { kind: "assistant", text: "Drawn", model: "Claude Test" },
    ]);
    expect(state().undoAvailable).toBe(false);
    expect(stick).toHaveBeenCalled();
  });

  it("puts the newest session first", () => {
    const { server, state } = setup();
    const a = { id: "a", title: "A" } as never;
    const b = { id: "b", title: "B" } as never;
    server({ type: "sessions", items: [a, b] });
    server({ type: "session", session: b });
    expect(state().sessions.map((s) => s.id)).toEqual(["b", "a"]);
    expect(state().session).toBe(b);
  });

  it("announces each flow page as its build starts", () => {
    const { server, state } = setup();
    server({ type: "flow", flow: flow(["building", "pending"]) });
    server({ type: "flow", flow: flow(["building", "pending"]) });
    server({ type: "flow", flow: flow(["done", "building"], "states") });

    expect(state().items).toEqual([
      { kind: "info", text: "Page 1/2 · Page 1" },
      { kind: "info", text: "State 2/2 · Page 2" },
    ]);
    expect(selectWorking(state())).toBe(true);
  });

  it("points at /audit when a design system lands in a file that had designs", () => {
    const { server, state } = setup({ hasDesigns: true });
    const applied = (appliedAt: string | null) =>
      workspace({ designSystem: appliedAt ? ({ appliedAt } as never) : null });

    // The first workspace only loads what is there.
    server({ type: "workspace", workspace: applied("2026-01-01") });
    expect(state().items).toEqual([]);

    server({ type: "workspace", workspace: applied("2026-01-01") });
    server({ type: "workspace", workspace: applied("2026-02-01") });
    expect(state().items).toMatchObject([{ kind: "info" }]);
  });

  it("shows errors in the open panel, else in the chat", () => {
    const { server, state } = setup({ panel: "models" });
    server({ type: "error", message: "Bad key" });
    expect(state().notice).toBe("Bad key");
    expect(state().items).toEqual([]);

    const chat = setup();
    chat.server({ type: "error", message: "Failed" });
    expect(chat.state().items).toEqual([{ kind: "error", text: "Failed" }]);
  });

  it("ends the turn and keeps the token count", () => {
    const { server, toMain, state } = setup({ busy: true, draft: { image: "x", width: 1, height: 1 } });
    server({
      type: "turn_end",
      stopReason: "end",
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      costUsd: 0.01,
    });
    expect(state()).toMatchObject({ busy: false, draft: null, usage: { inputTokens: 10, costUsd: 0.01 } });
    expect(toMain).toContainEqual({ type: "turn_boundary", end: true });
  });

  it("closes the full-window draft when the draft goes away", () => {
    const { server, state } = setup({ draftOpen: true });
    server({ type: "draft_preview", image: "abc", width: 10 });
    expect(state().draft).toEqual({ image: "abc", width: 10, height: 1 });
    expect(state().draftOpen).toBe(true);

    server({ type: "draft_preview", image: null });
    expect(state()).toMatchObject({ draft: null, draftOpen: false });
  });
});

describe("connection", () => {
  it("stops a running turn when the companion goes away", () => {
    const { app, toMain, state } = setup({
      status: "authed",
      busy: true,
      flow: flow(["building"]),
      items: [{ kind: "tool", callId: "c", name: "render", label: "Drawing", state: "running" }],
    });
    app.onStatus("offline");

    expect(state()).toMatchObject({ busy: false, status: "offline", flow: { status: "paused" } });
    expect(state().items).toMatchObject([{ state: "error" }, { kind: "info" }]);
    expect(toMain).toContainEqual({ type: "turn_boundary", end: true });

    // Reconnect attempts flip between connecting and offline; the turn is ended once.
    app.onStatus("connecting");
    app.onStatus("offline");
    expect(state().items).toHaveLength(2);
  });

  it("drops messages while no connection is attached", () => {
    const store = createAppStore();
    const app = createAppController({ store, toMain: () => {} });
    const sent: ClientMessage[] = [];
    const detach = app.attach({ send: (m) => sent.push(m) });
    detach();
    app.abort();
    expect(sent).toEqual([]);
  });

  it("reconnects with a new pairing token", () => {
    const { app, toMain, state } = setup({ notice: "Pairing failed" });
    app.savePairToken("  ");
    expect(state().connectKey).toBe(0);

    app.savePairToken(" tok ");
    expect(state()).toMatchObject({ token: "tok", connectKey: 1, notice: "" });
    expect(toMain).toContainEqual({ type: "save_token", token: "tok" });
  });

  it("keeps the token the companion sends after the user allowed the plugin, without reconnecting", () => {
    const { app, toMain, state } = setup();
    app.onPaired("tok");
    expect(state()).toMatchObject({ token: "tok", connectKey: 0 });
    expect(toMain).toContainEqual({ type: "save_token", token: "tok" });
  });

  it("asks to pair again when the saved token is no longer known, but not for a pasted one", () => {
    const { server, toMain, state } = setup({ token: "old" });
    server({ type: "auth_error", message: "Invalid pairing token", reason: "token" });
    expect(state()).toMatchObject({ token: "", connectKey: 1, notice: "" });
    expect(toMain).toContainEqual({ type: "save_token", token: "" });

    const pasted = setup({ token: "typo", pairManually: true });
    pasted.server({ type: "auth_error", message: "Invalid pairing token", reason: "token" });
    expect(pasted.state()).toMatchObject({ token: "typo", connectKey: 0, notice: "Invalid pairing token" });
  });

  it("puts the job's recap last in the chat, live and from a session's history", () => {
    const summary = { status: "done" as const, title: "Done", points: ['Worked on "Hero".'], next: [] };
    const { server, state } = setup({ items: [{ kind: "assistant", text: "Drew the hero." }] });
    server({ type: "summary", summary });
    expect(state().items.at(-1)).toEqual({ kind: "summary", summary });

    server({
      type: "history",
      sessionId: "s1",
      items: [
        { role: "user", text: "a hero" },
        { role: "summary", summary },
      ],
    });
    expect(state().items).toEqual([
      { kind: "user", text: "a hero" },
      { kind: "summary", summary },
    ]);
  });

  it("shows the code screen, counts wrong codes down and sends only digits", () => {
    const { app, server, sent, state } = setup();
    server({ type: "pair_pending", codeLength: 6, expiresInMs: 120_000, attempts: 3 });
    expect(state().pairing).toEqual({ codeLength: 6, attemptsLeft: 3, wrong: false });

    app.sendPairCode("482 917");
    expect(sent).toContainEqual({ type: "pair_code", code: "482917" });
    server({ type: "pair_wrong", attemptsLeft: 2 });
    expect(state().pairing).toEqual({ codeLength: 6, attemptsLeft: 2, wrong: true });

    server({ type: "paired", token: "tok" });
    expect(state().pairing).toBeNull();
  });

  it("switches between pasting a token and asking the companion", () => {
    const { app, toMain, state } = setup({ token: "tok", notice: "Refused" });
    app.pasteToken();
    expect(state()).toMatchObject({ pairManually: true, notice: "" });

    app.pairAgain();
    expect(state()).toMatchObject({ token: "", pairManually: false, connectKey: 1 });
    expect(toMain).toContainEqual({ type: "save_token", token: "" });
  });
});

describe("first run", () => {
  it("shows the onboarding steps until they are finished, and never with an older companion", () => {
    const { app, sent, state } = setup({ workspace: workspace({ onboarded: false }) });
    expect(selectNeedsOnboarding(state())).toBe(true);

    app.finishOnboarding();
    expect(sent).toContainEqual({ type: "finish_onboarding" });
    expect(selectNeedsOnboarding(state())).toBe(false);

    // A companion that does not know about onboarding sends no flag: nothing to show.
    expect(selectNeedsOnboarding(setup({ workspace: workspace() }).state())).toBe(false);
  });

  it("keeps notices out of the way of the steps: they wait in the chat", () => {
    const { server, state } = setup({ workspace: workspace({ onboarded: false }) });
    server({ type: "notice", text: "This file already has its own design system." });
    expect(state().toast).toBe("");
    expect(state().items).toEqual([{ kind: "info", text: "This file already has its own design system." }]);
  });

  it("asks for a design system in a fresh Figma file until skipped", () => {
    const { app, state } = setup({ projectId: "p", workspace: workspace() });
    expect(selectNeedsDesignSystem(state())).toBe(true);

    app.skipDesignSystem();
    expect(selectNeedsDesignSystem(state())).toBe(false);
  });

  it("tells the companion to keep the file's own design system, and skips the step once it does", () => {
    const { app, sent, state } = setup({ projectId: "p", workspace: workspace() });
    app.skipDesignSystem();
    expect(sent).toContainEqual({ type: "use_file_design_system", enabled: true });

    // Detected by the companion (another computer, no saved preference): no first-run step either.
    const other = setup({
      projectId: "p",
      workspace: { ...workspace(), fileDesignSystem: { since: "2026-12-02", detected: true } },
    });
    expect(selectNeedsDesignSystem(other.state())).toBe(false);
    expect(state().prefs).toMatchObject({ "ds-skipped:p": true });
  });
});

const plan = (approval: DesignPlan["approval"] = "pending") =>
  ({
    id: "plan-1",
    goal: "Pricing page for Quill",
    platform: "Desktop 1440",
    research: ["Students on a budget", "Three plans"],
    direction: "Notebook paper, one ink color",
    sections: [{ name: "Hero", purpose: "Promise", content: [] }],
    checks: ["Three plans side by side", "One primary action"],
    approval,
    createdAt: "",
  }) satisfies DesignPlan;

describe("plans and phases", () => {
  it("shows the plan and approves it with a prompt that names it", () => {
    const { app, server, sent, state } = setup();
    server({ type: "plan", plan: plan() });
    expect(state().plan?.approval).toBe("pending");

    app.approvePlan();
    expect(state().items.at(-1)).toEqual({ kind: "user", text: APPROVE_PROMPT });
    expect(sent.at(-1)).toMatchObject({ type: "prompt", text: APPROVE_PROMPT, approvePlan: "plan-1" });

    // Nothing to approve once it is approved.
    server({ type: "turn_end", stopReason: "end_turn", usage: { ...ZERO } });
    server({ type: "plan", plan: plan("approved") });
    const count = sent.length;
    app.approvePlan();
    expect(sent.length).toBe(count);
  });

  it("clears the plan with a new chat", () => {
    const { app, server, state } = setup();
    server({ type: "plan", plan: plan() });
    app.newSession();
    expect(state().plan).toBeNull();
  });

  it("approves a flow that waits for approval with continue_flow", () => {
    const { app, server, sent, state } = setup();
    server({ type: "flow", flow: { ...flow(["pending", "pending"]), status: "awaiting_approval" } });
    expect(selectWorking(state())).toBe(false);

    app.continueFlow();
    expect(sent.at(-1)).toMatchObject({ type: "continue_flow" });
    expect(state().items.at(-1)).toEqual({ kind: "info", text: 'Approved: building "Checkout".' });
  });

  it("follows the turn's phase from its tool calls and forgets it when the turn ends", () => {
    const { app, server, state } = setup();
    app.sendPrompt("A pricing page");
    server({ type: "tool_call", callId: "c1", name: "get_design_context", input: {}, source: "agent" });
    expect(state().phase).toBe("research");
    server({ type: "tool_activity", name: "plan_design" });
    expect(state().phase).toBe("plan");
    server({ type: "tool_activity", name: "remember" });
    expect(state().phase).toBe("plan");
    server({ type: "tool_activity", name: "render_html" });
    expect(state().phase).toBe("build");
    server({ type: "tool_call", callId: "c2", name: "screenshot", input: {}, source: "agent" });
    expect(state().phase).toBe("verify");
    server({ type: "turn_end", stopReason: "end_turn", usage: { ...ZERO } });
    expect(state().phase).toBeNull();
  });

  it("switches plan approval in the companion", () => {
    const { app, sent } = setup();
    app.setApprovePlans(false);
    expect(sent.at(-1)).toEqual({ type: "set_approve_plans", enabled: false });
  });
});

describe("plan cards", () => {
  it("groups a flow's pages by journey, then the pages in none", () => {
    const f = {
      ...flow(["pending", "pending", "pending"]),
      journeys: [
        { name: "Sign up", pages: ["p0", "p1"] },
        { name: "Return", pages: ["p1"] },
      ],
    };
    expect(flowGroups(f).map((g) => [g.name, g.pages.map((p) => p.id)])).toEqual([
      ["Sign up", ["p0", "p1"]],
      ["Return", ["p1"]],
      ["Other pages", ["p2"]],
    ]);
    expect(flowGroups(flow(["pending"])).map((g) => g.name)).toEqual([null]);
  });

  it("shows a reference's source as host and path, or its title", () => {
    expect(sourceLabel("https://www.shadcnblocks.com/block/pricing-9/")).toBe("shadcnblocks.com/block/pricing-9");
    expect(sourceLabel("shadcnspace Pricing 4")).toBe("shadcnspace Pricing 4");
  });
});
