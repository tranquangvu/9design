import type { Flow, HistoryItem, ServerMessage } from "@9design/shared";
import { activityLabel, isHiddenTool, nextPhase } from "../activity";
import type { ChatItem } from "../chat-log";
import type { HandlerContext } from "./context";
import { selectErrorsInPanel, selectNeedsOnboarding, usableModel } from "./selectors";
import { runToolCall } from "./tool-calls";

type MessageOf<K extends ServerMessage["type"]> = Extract<ServerMessage, { type: K }>;
type Handler<K extends ServerMessage["type"]> = (ctx: HandlerContext, msg: MessageOf<K>) => void;

/** Claude Code is announced again after this long without a tool call. */
const MCP_ANNOUNCE_GAP_MS = 60_000;

const FLOW_PAGE_LABEL: Record<NonNullable<Flow["kind"]>, string> = {
  flow: "Page",
  responsive: "Version",
  states: "State",
  directions: "Direction",
};

const onHelloOk: Handler<"hello_ok"> = (ctx, msg) => {
  ctx.store.setState({
    update: msg.update ?? "",
    providers: msg.providers,
    model: usableModel(msg.providers, null, msg.defaultModel),
    mcpUrl: msg.mcpUrl,
  });

  ctx.send({ type: "focus", context: ctx.store.getState().context });
  ctx.send({ type: "list_sessions" });
  ctx.send({ type: "get_workspace" });
};

const onProviders: Handler<"providers"> = (ctx, msg) => {
  ctx.store.setState((s) => ({
    providers: msg.providers,
    // Keep the current choice while its provider is still usable.
    model: usableModel(msg.providers, s.model, msg.defaultModel),
    notice: "",
  }));
};

const onAuthError: Handler<"auth_error"> = (ctx, msg) => {
  // A saved token the companion no longer knows (a new install, a new data folder): ask to pair instead,
  // unless the user just pasted it, who should see that it was wrong.
  if (msg.reason === "token" && !ctx.store.getState().pairManually) {
    ctx.toMain({ type: "save_token", token: "" });
    return ctx.store.setState((s) => ({ token: "", notice: "", connectKey: s.connectKey + 1 }));
  }
  ctx.store.setState({ notice: msg.message });
};

const onApiKeySaved: Handler<"api_key_saved"> = (ctx, msg) => {
  ctx.store.setState({
    notice: "",
    toast: msg.storage === "keychain" ? "Key saved to the OS keychain" : "Saved to ~/.9design/config.json",
  });
};

const onSession: Handler<"session"> = (ctx, msg) => {
  ctx.store.setState((s) => ({
    session: msg.session,
    sessions: [msg.session, ...s.sessions.filter((x) => x.id !== msg.session.id)],
  }));
};

const onSessions: Handler<"sessions"> = (ctx, msg) => {
  ctx.store.setState({ sessions: msg.items });
};

/** A past session's transcript as chat rows (tool steps without their input, so with plain labels). */
export function historyToItems(history: HistoryItem[]): ChatItem[] {
  return history
    .filter((h) => h.role !== "tool" || !isHiddenTool(h.name))
    .map((h): ChatItem => {
      if (h.role === "tool")
        return { kind: "tool", callId: "", name: h.name, label: activityLabel(h.name), state: "ok" };
      if (h.role === "assistant") return { kind: "assistant", text: h.text, ...(h.model ? { model: h.model } : {}) };
      if (h.role === "summary") return { kind: "summary", summary: h.summary };
      return { kind: "user", text: h.text };
    });
}

const onHistory: Handler<"history"> = (ctx, msg) => {
  ctx.store.setState({
    items: historyToItems(msg.items),
    // The undo step and the token count belong to the turn just run in another session.
    undoAvailable: false,
    usage: null,
  });

  // Another conversation: show its end, wherever the previous one was scrolled to.
  ctx.stick();
};

const onTextDelta: Handler<"text_delta"> = (ctx, msg) => {
  ctx.feed.appendText(msg.text);
};

const onToolCall: Handler<"tool_call"> = (ctx, msg) => {
  if (msg.source === "mcp") {
    // Announce Claude Code once per burst of activity.
    const now = ctx.now();
    if (now - ctx.memo.lastMcpCall > MCP_ANNOUNCE_GAP_MS)
      ctx.feed.push({ kind: "info", text: "Claude Code is working on this file…" });
    ctx.memo.lastMcpCall = now;
  }

  notePhase(ctx, msg.name);
  runToolCall(ctx, { callId: msg.callId, name: msg.name, input: msg.input, assets: msg.assets ?? {} });
};

/** The running turn's phase follows its tool calls forward; calls that say nothing about it leave it as it is. */
function notePhase(ctx: HandlerContext, name: string) {
  const current = ctx.store.getState().phase;
  const phase = nextPhase(current, name);
  if (phase !== current) ctx.store.setState({ phase });
}

const onToolActivity: Handler<"tool_activity"> = (ctx, msg) => {
  notePhase(ctx, msg.name);
};

const onPlan: Handler<"plan"> = (ctx, msg) => {
  ctx.store.setState({ plan: msg.plan });
};

const onDraftPreview: Handler<"draft_preview"> = (ctx, msg) => {
  if (msg.image) ctx.store.setState({ draft: { image: msg.image, width: msg.width ?? 1, height: msg.height ?? 1 } });
  else ctx.store.setState({ draft: null, draftOpen: false });
};

const onTurnEnd: Handler<"turn_end"> = (ctx, msg) => {
  const counted = msg.usage.inputTokens || msg.usage.outputTokens;
  ctx.store.setState({
    busy: false,
    draft: null,
    quiet: null,
    phase: null,
    ...(counted ? { usage: { ...msg.usage, ...(msg.costUsd !== undefined ? { costUsd: msg.costUsd } : {}) } } : {}),
  });

  ctx.toMain({ type: "turn_boundary", end: true });
};

const onWorkspace: Handler<"workspace"> = (ctx, msg) => {
  const { store, memo } = ctx;
  store.setState({ workspace: msg.workspace });

  // Applying a design system to a file that already had designs leaves those frames on raw values.
  // The first workspace only loads the current state, so it does not count as applying.
  const appliedAt = msg.workspace.designSystem?.appliedAt ?? null;
  const applied = memo.lastApplied !== undefined && appliedAt && appliedAt !== memo.lastApplied;
  memo.lastApplied = appliedAt;
  if (applied && store.getState().hasDesigns)
    ctx.feed.push({
      kind: "info",
      text: "The design system is in the file. Designs made before it still use their own colors and sizes: select them and run /audit to bind them to the tokens.",
    });
};

const onReview: Handler<"review"> = (ctx, msg) => {
  ctx.store.setState({ review: msg.review, reviewStale: false });
};

const onFlow: Handler<"flow"> = (ctx, msg) => {
  const { flow } = msg;
  const previous = ctx.store.getState().flow;

  // Announce each page as its build starts.
  const started = flow?.pages.findIndex((p, i) => p.status === "building" && previous?.pages[i]?.status !== "building");
  if (flow && started !== undefined && started >= 0) {
    const label = FLOW_PAGE_LABEL[flow.kind ?? "flow"];
    ctx.feed.push({
      kind: "info",
      text: `${label} ${started + 1}/${flow.pages.length} · ${flow.pages[started]!.name}`,
    });
  }

  ctx.store.setState({ flow });
};

const onNotice: Handler<"notice"> = (ctx, msg) => {
  // Reports (several lines, e.g. /selftest) stay in the chat; a 4s toast is too short to read them.
  // So do notices with a button: the user may want it after the toast would be gone.
  // During the first-run steps a toast would cover them; the chat keeps it for when they are done.
  if (msg.action) ctx.feed.push({ kind: "info", text: msg.text, action: msg.action });
  else if (msg.text.includes("\n") || selectNeedsOnboarding(ctx.store.getState()))
    ctx.feed.push({ kind: "info", text: msg.text });
  else ctx.store.setState({ toast: msg.text });
};

// The job is over: its recap goes last in the chat, and the chat follows it.
const onSummary: Handler<"summary"> = (ctx, msg) => {
  ctx.feed.push({ kind: "summary", summary: msg.summary });
  ctx.stick();
};

const onError: Handler<"error"> = (ctx, msg) => {
  if (selectErrorsInPanel(ctx.store.getState())) ctx.store.setState({ notice: msg.message });
  else ctx.feed.push({ kind: "error", text: msg.message });
};

// The connection itself acts on these (status "pairing", then hello with the token); the store keeps
// the token through `onPaired`. The store keeps what the code screen shows.
const onPairPending: Handler<"pair_pending"> = (ctx, msg) => {
  ctx.store.setState({ pairing: { codeLength: msg.codeLength, attemptsLeft: msg.attempts, wrong: false }, notice: "" });
};
const onPairWrong: Handler<"pair_wrong"> = (ctx, msg) => {
  ctx.store.setState((s) => ({
    pairing: s.pairing ? { ...s.pairing, attemptsLeft: msg.attemptsLeft, wrong: true } : s.pairing,
  }));
};
const onPaired: Handler<"paired"> = (ctx) => {
  ctx.store.setState({ pairing: null });
};

/** One handler per message type; the mapped type makes a new message type a compile error until it is handled. */
export const SERVER_MESSAGE_HANDLERS: { [K in ServerMessage["type"]]: Handler<K> } = {
  hello_ok: onHelloOk,
  providers: onProviders,
  auth_error: onAuthError,
  pair_pending: onPairPending,
  summary: onSummary,
  pair_wrong: onPairWrong,
  paired: onPaired,
  api_key_saved: onApiKeySaved,
  session: onSession,
  sessions: onSessions,
  history: onHistory,
  text_delta: onTextDelta,
  tool_call: onToolCall,
  draft_preview: onDraftPreview,
  turn_end: onTurnEnd,
  workspace: onWorkspace,
  review: onReview,
  flow: onFlow,
  plan: onPlan,
  tool_activity: onToolActivity,
  notice: onNotice,
  error: onError,
};

/** Applies one message from the companion to the UI state. */
export function handleServerMessage(ctx: HandlerContext, msg: ServerMessage) {
  // Anything else must land after the text that came before it.
  if (msg.type !== "text_delta") ctx.feed.flush();

  // The lookup loses the link between the key and the message type; the mapped type above keeps it.
  const handler = SERVER_MESSAGE_HANDLERS[msg.type] as ((ctx: HandlerContext, msg: ServerMessage) => void) | undefined;
  // A newer companion may send types this plugin does not know yet.
  handler?.(ctx, msg);
}
