import type { ClientMessage, ModelRef, ServerMessage } from "@9design/shared";
import type { MainToUi, UiToMain } from "../../messages";
import type { AttachedImage, TextFile } from "../attachments";
import { COMMANDS } from "../commands";
import type { ConnStatus } from "../connection";
import type { AppStore, PanelFocus, PanelName } from "./app-store";
import { createChatFeed, type Timers } from "./chat-feed";
import type { HandlerContext } from "./context";
import { handleMainMessage } from "./main-messages";
import { designSystemSkipKey, selectCanPrompt, selectWorking } from "./selectors";
import { handleServerMessage } from "./server-messages";

/** What "Approve & build" says in the chat (and to the model, with the plan attached by the companion). */
export const APPROVE_PROMPT = "Approved. Build it as planned.";

/** Anything that can carry messages to the companion (the WebSocket connection, a fake in tests). */
export interface MessageSink {
  send(msg: ClientMessage): void;
}

export interface AppControllerOptions {
  store: AppStore;
  toMain: (msg: UiToMain) => void;
  timers?: Timers;
  now?: () => number;
}

/**
 * The UI's behaviour outside React: routes messages from the companion and the main thread into the
 * store and turns user actions into messages. Every method is stable, so components can take them
 * as props or effect dependencies without re-rendering or re-running.
 */
export type AppController = ReturnType<typeof createAppController>;

export function createAppController({ store, toMain, timers, now = Date.now }: AppControllerOptions) {
  let sink: MessageSink | null = null;
  let stick = () => {};

  const send = (msg: ClientMessage) => sink?.send(msg);
  const feed = createChatFeed(store, timers);
  const ctx: HandlerContext = {
    store,
    feed,
    send,
    toMain,
    stick: () => stick(),
    now,
    memo: { lastMcpCall: 0, lastApplied: undefined },
  };

  const newSession = () => {
    feed.discardPendingText();
    store.setState({
      undoAvailable: false,
      session: null,
      items: [],
      usage: null,
      flow: null,
      plan: null,
      review: null,
    });
  };

  // A turn does not survive a lost connection (a restarted companion starts with no turns),
  // so end it here; otherwise the chat waits for a turn_end that never comes.
  const endTurnAfterLostConnection = () => {
    store.setState((s) => ({
      busy: false,
      draft: null,
      flow: s.flow?.status === "building" ? { ...s.flow, status: "paused" } : s.flow,
      review:
        s.review && (s.review.status === "reviewing" || s.review.status === "fixing")
          ? { ...s.review, status: "stopped" }
          : s.review,
      items: s.items.map((i) => (i.kind === "tool" && i.state === "running" ? { ...i, state: "error" } : i)),
    }));
    feed.push({
      kind: "info",
      text: "Lost the connection to the companion, so this turn stopped. Send the prompt again once it is back.",
    });
    toMain({ type: "turn_boundary", end: true });
  };

  const controller = {
    send,
    toMain,

    /** Route `send` through this connection; returns the detach function for the effect cleanup. */
    attach(next: MessageSink) {
      sink = next;
      return () => {
        if (sink === next) sink = null;
      };
    },

    /** Register the chat's scroll-to-bottom; returns the function that unregisters it. */
    bindScroll(fn: () => void) {
      stick = fn;
      return () => {
        if (stick === fn) stick = () => {};
      };
    },

    onServerMessage: (msg: ServerMessage) => handleServerMessage(ctx, msg),
    onMainMessage: (msg: MainToUi) => handleMainMessage(ctx, msg),

    onStatus(status: ConnStatus) {
      const previous = store.getState().status;
      store.setState({ status });
      if (status !== previous && status === "offline" && selectWorking(store.getState())) endTurnAfterLostConnection();
    },

    /** `approvePlan`: the id of the pending plan this prompt approves (the plan card's button). */
    sendPrompt(text: string, attachments: AttachedImage[] = [], files: TextFile[] = [], approvePlan?: string) {
      const state = store.getState();
      if (selectWorking(state)) return;
      // A prompt without a usable model would only fail: send the user to connect one instead.
      if (!selectCanPrompt(state)) return controller.openPanel("models");

      const command = text.split(/\s+/, 1)[0]!.toLowerCase();
      if (command === "/clear") return newSession();
      if (command === "/help")
        return feed.push({ kind: "info", text: COMMANDS.map((c) => `${c.name}  ${c.help}`).join("\n") });

      toMain({ type: "turn_boundary", end: false });
      // A PDF or Word file is named once, not counted as the page images and text it became.
      const docs = [...new Set([...attachments, ...files].flatMap((a) => (a.from ? [a.from.split("/").pop()!] : [])))];
      const looseImages = attachments.filter((a) => !a.from).length;
      const looseFiles = files.filter((f) => !f.from).length;
      const attached = [
        ...docs,
        looseImages && `${looseImages} image${looseImages > 1 ? "s" : ""}`,
        looseFiles && `${looseFiles} file${looseFiles > 1 ? "s" : ""}`,
      ]
        .filter(Boolean)
        .join(" · ");
      feed.push({ kind: "user", text: attached ? `${text}\n📎 ${attached}` : text });
      stick();

      store.setState({
        quiet: command === "/selftest" ? { done: 0, label: "Starting" } : null,
        busy: true,
        usage: null,
        phase: null,
        reviewStale: !!state.review,
      });
      send({
        type: "prompt",
        sessionId: state.session?.id ?? null,
        text,
        context: state.context,
        model: state.model,
        ...(attachments.length ? { attachments: attachments.map(({ from: _from, ...a }) => a) } : {}),
        ...(files.length ? { files: files.map(({ from: _from, ...f }) => f) } : {}),
        ...(approvePlan ? { approvePlan } : {}),
      });
    },

    /** Approve & build: a normal prompt that also tells the companion the plan is approved. */
    approvePlan() {
      const plan = store.getState().plan;
      if (plan?.approval !== "pending") return;
      controller.sendPrompt(APPROVE_PROMPT, [], [], plan.id);
    },

    dismissPlan() {
      store.setState({ plan: null });
    },

    newSession,

    openSession(sessionId: string) {
      store.setState({ undoAvailable: false });
      send({ type: "load_session", sessionId });
    },

    savePairToken(value: string) {
      const token = value.trim();
      if (!token) return;

      toMain({ type: "save_token", token });
      store.setState((s) => ({ notice: "", token, pairManually: false, connectKey: s.connectKey + 1 }));
    },

    /** The companion sent the token after the user allowed this plugin: keep it, the connection goes on with it. */
    onPaired(token: string) {
      toMain({ type: "save_token", token });
      store.setState({ token, notice: "" });
    },

    /** Forget the token and ask the companion again (the user allows it there). */
    pairAgain() {
      toMain({ type: "save_token", token: "" });
      store.setState((s) => ({
        token: "",
        notice: "",
        pairManually: false,
        pairing: null,
        connectKey: s.connectKey + 1,
      }));
    },

    /** The pairing code the user read in the companion's terminal (or dialog). */
    sendPairCode(value: string) {
      const code = value.replace(/\D/g, "");
      if (!code) return;
      store.setState((s) => ({ pairing: s.pairing ? { ...s.pairing, wrong: false } : s.pairing }));
      send({ type: "pair_code", code });
    },

    /** Show the field for a pasted token (a companion that cannot show a code, or the user's preference). */
    pasteToken() {
      store.setState({ pairManually: true, notice: "" });
    },

    /** The first-run steps are done (or skipped): the companion remembers it for every file. */
    finishOnboarding() {
      send({ type: "finish_onboarding" });
      store.setState((s) => ({ workspace: s.workspace && { ...s.workspace, onboarded: true }, notice: "" }));
    },

    chooseModel(model: ModelRef) {
      store.setState({ model });
      send({ type: "set_default_model", model });
    },

    /** "This file already has its own styles": the agent designs with them and adds no 9design system. */
    skipDesignSystem() {
      const key = designSystemSkipKey(store.getState().projectId);
      toMain({ type: "set_pref", key, value: true });
      store.setState((s) => ({ prefs: { ...s.prefs, [key]: true } }));
      send({ type: "use_file_design_system", enabled: true });
    },

    continueFlow() {
      const { context, model, flow } = store.getState();
      if (flow?.status === "awaiting_approval") feed.push({ kind: "info", text: `Approved: building "${flow.name}".` });
      send({ type: "continue_flow", context, model });
    },

    showNode(id: string) {
      toMain({ type: "show_node", id });
    },

    undoTurn() {
      toMain({ type: "undo_turn" });
    },

    abort() {
      send({ type: "abort" });
    },

    setAutoReview(enabled: boolean) {
      send({ type: "set_auto_review", enabled });
    },

    setApprovePlans(enabled: boolean) {
      send({ type: "set_approve_plans", enabled });
    },

    openPanel(panel: PanelName, focus: PanelFocus | null = null) {
      store.setState({ panel, panelFocus: focus });
    },

    /** `clearNotice`: the panel showed errors of its own, which should not follow the user back. */
    closePanel(clearNotice = false) {
      store.setState(clearNotice ? { panel: null, panelFocus: null, notice: "" } : { panel: null, panelFocus: null });
    },

    dismissReview() {
      store.setState({ review: null });
    },

    fixReview() {
      const { context, review } = store.getState();
      if (!review) return;
      feed.push({ kind: "info", text: "Fixing the remaining review issues." });
      send({ type: "fix_review", context });
    },

    setDraftOpen(draftOpen: boolean) {
      store.setState({ draftOpen });
    },

    clearToast() {
      store.setState({ toast: "" });
    },

    dispose() {
      feed.dispose();
    },
  };

  return controller;
}
