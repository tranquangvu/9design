import { createHash, timingSafeEqual } from "node:crypto";
import { WebSocket } from "ws";
import {
  isApiProvider,
  PROTOCOL_VERSION,
  type CanvasToolName,
  type ClientMessage,
  type JobSummary,
  type ModelRef,
  type NoticeAction,
  type PromptContext,
  type RenderResult,
  type ScreenshotResult,
  type ServerMessage,
  type ToolName,
  type ToolSource,
} from "@9design/shared";

import { resolveAssets } from "../assets";
import { replyToComment } from "../comments";
import { compactLimit } from "../compaction";
import { libraryCatalog } from "../library-catalog";
import { resolveFigmaToken, resolveKey, resolvePhotoKeys, type Config } from "../config";
import { loadDesignSystem, radiusScale, snapDslSpacing, STYLE_GUIDE_PAGE } from "../design/system";
import { SECOND_OPINION_NOTE } from "./second-opinion";
import { browserPool, browserSetup, onBrowserSetup } from "../html/browser";
import { dslToHtml } from "../html/from-dsl";
import { DEFAULT_LOCAL_TOOLS, LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "../local-tools";
import { NO_STOCK_PHOTOS_CONTEXT, projectStockPhotos } from "../photo-rule";
import { chatCanvasTools } from "../tool-scope";
import { planContext, writesCanvas } from "../plan";
import type { PluginHub } from "../mcp";
import type { PhotoKeys } from "../photos";
import { illustrationContext, illustrationMode, type ImageKeys } from "../illustrations";
import { formatUserMessage } from "../prompt";
import type { Catalog } from "../providers";
import type { TurnResult } from "../providers/types";
import { ReferenceBudget } from "../reference-budget";
import { hostsFor, isMobileDevice, mentionsMobileApp, type DesignTarget } from "../reference-platform";
import { allowedHosts, cleanHosts, closeReferences, linkHosts, loadReferenceLinks, promptHosts } from "../reference";
import {
  createSession,
  isSafeId,
  listSessions,
  loadSession,
  saveSession,
  summary,
  threadFor,
  threadKey,
  type Session,
  type Thread,
} from "../sessions";
import { monthSpend, recordSpend, turnCost } from "../spend";
import { VERSION } from "../version";
import { joinParts, runApiTurn, threadOpening } from "./api-turn";
import { runCliTurn } from "./cli-turn";
import { runCommand } from "./commands";
import { DesignSystems } from "./design-system";
import {
  changedFrames,
  designerEdits,
  editTracking,
  responsiveNotes,
  selectedGroupFrames,
  selectionSnapshot,
  snapshotRoots,
  type CanvasCall,
} from "./edit-tracking";
import { FlowRunner } from "./flow-runner";
import { acceptAttachments, acceptFiles, attachmentsNote, filesNote } from "./inputs";
import { KitSync } from "./kit-sync";
import { PlanGate } from "./plan-gate";
import { Recorder } from "./recorder";
import { green, yellow } from "../terminal";
import { CODE_LENGTH, type PairingGate, type PairingTicket } from "./pairing";
import { ReviewRunner } from "./review-runner";
import { jobSummary } from "./summary";
import { ToolChannel } from "./tool-channel";
import { availableUpdate } from "./update-check";
import { endWith, errorMessage, errorText, log, modelLabel, type TurnEnd } from "./util";
import { buildWorkspace, handleSettingsMessage } from "./workspace";

const AUTH_TIMEOUT_MS = 10_000;
/** Claude models (and Claude Code's account default, Opus on Max) that routine work does not need. */
const HEAVY_CLAUDE = /^(default|opus|fable|claude-opus|claude-fable)/;

/** Canvas tools whose input or result depends on the project's design system. */
const DS_TOOLS = new Set<CanvasToolName>(["render", "update", "get_selection"]);

/** Stop reasons of a prompt after which its follow-up (a flow build, the auto review) runs. */
const FINISHED = ["end_turn", "max_steps", "max_tokens", "stop_sequence", "command"];

export interface TurnOptions {
  /** A fresh thread that is not kept (the reviewer): no conversation, no recap. */
  ephemeral?: boolean;
  /** Canvas tools the turn may use (default: all). */
  canvasTools?: ToolName[];
  /** Shown before the model name in the chat, e.g. "Reviewer". */
  label?: string;
  /** References compare with work already drawn (a review's fix round): no research budget. */
  secondOpinion?: boolean;
  /** The reviewer: a short system prompt of its own instead of the designer's (API models). */
  reviewer?: boolean;
}

/** In place of the selected layers' HTML when the thread already has them, unchanged. */
const SELECTION_UNCHANGED =
  "<!-- Unchanged since the <selected_layers> of an earlier message in this conversation: use that HTML. -->";

/**
 * One connected Figma plugin: pairing, messages, model turns and the jobs that follow them.
 * The members without `private` are also used by the modules next to this one (commands, flows,
 * review, workspace) and by the MCP endpoint; they are not an API beyond the companion.
 */
export class Connection {
  private authed = false;
  private authTimer: ReturnType<typeof setTimeout> | undefined;
  /** The prompt's whole job running now (its turn, flow and review): what the recap at its end reports. */
  private job: { roots: { id: string; name: string }[]; edits: number; reviewId: string | null } | null = null;
  /** The last job's recap being saved: the next prompt waits for it, so the two never write the session at once. */
  private ending: Promise<void> = Promise.resolve();
  /** Stops telling this plugin about the renderer download. */
  private stopBrowserNotes?: () => void;
  /** Set while this socket's pairing code is shown and waits for the plugin to send it back. */
  private pairing: PairingTicket | null = null;
  projectId = "";
  /** Latest file/page/selection reported by the plugin. */
  context: PromptContext = { fileName: "", pageName: "", selection: [] };
  private turn: AbortController | null = null;
  /** The model of the running turn: its provider decides how illustrations are made. */
  private turnModel: ModelRef | null = null;

  readonly flows = new FlowRunner(this);
  readonly plans = new PlanGate(this);
  /** Browser actions on reference sites before a turn's first drawing. */
  readonly referenceBudget = new ReferenceBudget();
  /** The text of the user's latest prompt: it says whether the work is a mobile app. */
  private promptText = "";
  readonly reviews = new ReviewRunner(this);
  readonly kit = new KitSync(this);
  readonly designSystems = new DesignSystems(this);
  private tools = new ToolChannel((msg) => this.send(msg));

  /** Frames the current design turn rendered (review targets), and the session it ran in. */
  renderedRoots: string[] = [];
  /** Of those, the new designs (not edits of existing work): an automatic review runs only for these. */
  private newRoots = new Set<string>();
  currentSessionId: string | null = null;
  /** Set by /review: what to review once the command returns. */
  pendingReview: string[] | null = null;
  /** /second-opinion: the review after the command is done by this model, critique only. */
  pendingSecondOpinion: ModelRef | null = null;
  /** Set while a /comments turn runs: replies go to this file. */
  commentsFileKey: string | null = null;
  /** Set while a usability test turn runs. */
  usabilityHooks: LocalToolContext["usability"];
  /** set_stock_photos for the current prompt (null: the project's rule); reset by the user's next message. */
  private promptStockPhotos: boolean | null = null;

  /** Images attached to the latest prompt (kept until the next prompt with attachments or a new session). */
  private attachments: ScreenshotResult[] = [];
  private attachmentsFresh = false;
  /** Text files attached to the latest prompt that had files (path → text). */
  private files = new Map<string, string>();
  private filesFresh = false;
  /** Sites the user linked in their own messages while this plugin was open: naming one lets the model look at it. */
  private linkedHosts: string[] = [];

  constructor(
    private ws: WebSocket,
    readonly config: Config,
    readonly hub: PluginHub,
    readonly catalog: Catalog,
    readonly port: () => number,
    private pairingGate: PairingGate,
  ) {
    this.startAuthTimer(AUTH_TIMEOUT_MS);

    ws.on("message", (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(data.toString()) as ClientMessage;
      } catch {
        return this.send({ type: "error", message: "Malformed message" });
      }
      this.handle(msg).catch((err) => this.send({ type: "error", message: errorMessage(err) }));
    });

    ws.on("close", () => {
      clearTimeout(this.authTimer);
      this.pairing?.withdraw();
      this.stopBrowserNotes?.();
      this.turn?.abort();
      this.tools.rejectAll("The Figma plugin disconnected");
      this.kit.stop();
      this.hub.remove(this);
      if (this.projectId) void closeReferences(this.projectId).catch(() => {});
    });
  }

  send(msg: ServerMessage) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  notify(text: string, action?: NoticeAction) {
    this.send({ type: "notice", text, ...(action ? { action } : {}) });
  }

  /** An agent turn ran a tool. The plugin sees canvas calls anyway; companion tools are named to it, for the phase it shows. */
  toolActivity(name: string) {
    if (Object.hasOwn(LOCAL_TOOLS, name)) this.send({ type: "tool_activity", name });
  }

  /** A model turn is running (a prompt, a flow page, a review round). */
  get turnRunning() {
    return this.turn !== null;
  }

  private async handle(msg: ClientMessage) {
    // The pairing token comes first: nothing else is handled before it was checked.
    if (msg.type === "hello") return this.hello(msg.token, msg.projectId, msg.protocol);
    if (msg.type === "pair_request" && !this.authed) return this.pairRequest(msg.protocol);
    if (msg.type === "pair_code" && !this.authed) return this.pairCode(msg.code);
    if (!this.authed) {
      this.send({ type: "auth_error", message: "Not paired", reason: "unpaired" });
      return this.ws.close(4003, "unauthorized");
    }

    switch (msg.type) {
      case "prompt":
        return this.onPrompt(msg);
      case "continue_flow":
        this.context = msg.context;
        if (this.turn || this.flows.isRunning || this.reviews.isRunning)
          return this.send({ type: "error", message: "A turn is already running." });
        if (!this.flows.resume()) return this.send({ type: "error", message: "This session has no flow to continue." });
        await this.ending;
        this.startJob();
        await this.flows.run(msg.model ?? null);
        return this.endJob("done");
      case "fix_review": {
        this.context = msg.context;
        if (this.turn || this.flows.isRunning || this.reviews.isRunning)
          return this.send({ type: "error", message: "A turn is already running." });
        // Nothing open, or the companion restarted since (it keeps no review across restarts).
        if (!this.reviews.canFixMore)
          return this.send({
            type: "error",
            message: "This review has nothing left to fix here. Type /review to review the design again.",
          });
        await this.ending;
        // The recap reports this review again: it is the job's whole subject.
        this.startJob(null);
        const review = await this.reviews.more();
        return this.endJob(review?.status === "stopped" ? "stopped" : "done");
      }
      case "focus":
        this.context = msg.context;
        // Once the editor is known: look at the file's design system (or learn one) before the first prompt,
        // so the Design panel already starts from it.
        void this.designSystems.detect();
        return this.hub.touch(this);
      case "tool_result":
        return this.tools.settle(msg);
      case "abort":
        return this.abort();
      case "list_sessions":
        return this.send({ type: "sessions", items: await listSessions(this.projectId) });
      case "load_session":
        return this.loadSession(msg.sessionId);
      case "get_workspace":
        return this.sendWorkspace();
      default:
        await handleSettingsMessage(this, msg);
    }
  }

  private async hello(token: string, projectId: string, protocol: number) {
    const ok =
      typeof token === "string" &&
      token.length === this.config.token.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(this.config.token));
    if (!ok) {
      this.send({ type: "auth_error", message: "Invalid pairing token", reason: "token" });
      return this.ws.close(4003, "unauthorized");
    }
    if (protocol !== PROTOCOL_VERSION) {
      this.send({
        type: "auth_error",
        message: `Protocol mismatch: plugin ${protocol}, companion ${PROTOCOL_VERSION}. Update both.`,
        reason: "protocol",
      });
      return this.ws.close(4004, "protocol mismatch");
    }
    if (!isSafeId(projectId)) {
      this.send({ type: "auth_error", message: "Invalid project id", reason: "project" });
      return this.ws.close(4005, "bad project");
    }

    this.authed = true;
    this.projectId = projectId;
    const providers = await this.catalog.list();
    this.hub.add(this);
    const update = availableUpdate();
    this.send({
      type: "hello_ok",
      protocol: PROTOCOL_VERSION,
      mcpUrl: `http://localhost:${this.port()}/mcp`,
      providers,
      defaultModel: this.catalog.defaultModel(providers),
      version: VERSION,
      ...(update ? { update } : {}),
    });
    log(`plugin connected (project ${projectId})`);
    this.watchBrowserSetup();
    void this.kit.start();
  }

  /** The renderer is downloaded on a computer without a browser: the plugin says so, then when it is ready. */
  private watchBrowserSetup() {
    const downloading = () =>
      this.notify(
        "Setting up the renderer for the first time: Chrome Headless Shell (about 100 MB, into ~/.9design/browsers). Designs start once it is ready.",
      );
    if (browserSetup().state === "downloading") downloading();
    let state = browserSetup().state;
    this.stopBrowserNotes?.();
    this.stopBrowserNotes = onBrowserSetup((s) => {
      const was = state;
      state = s.state;
      if (s.state === "downloading" && was !== "downloading") downloading();
      if (s.state === "ready") this.notify("The renderer is ready.");
      if (s.state === "failed")
        this.send({
          type: "error",
          message: `Could not download the renderer (${s.error}). Install Google Chrome, Edge or Brave, or run 9design browser install, then try again.`,
        });
    });
  }

  private startAuthTimer(ms: number) {
    clearTimeout(this.authTimer);
    this.authTimer = setTimeout(() => !this.authed && this.ws.close(4001, "auth timeout"), ms);
  }

  /** A plugin without a token asks to pair; the user allows it on this side, and the plugin gets the token. */
  /** A plugin without a token asks to pair: a code is shown on this side, and the plugin must send it back. */
  private pairRequest(protocol: number) {
    if (this.pairing) return; // one code per socket
    if (protocol !== PROTOCOL_VERSION) {
      this.send({
        type: "auth_error",
        message: `Protocol mismatch: plugin ${protocol}, companion ${PROTOCOL_VERSION}. Update both.`,
        reason: "protocol",
      });
      return this.ws.close(4004, "protocol mismatch");
    }

    const ticket = this.pairingGate.start();
    if (ticket === "unavailable" || ticket === "busy") return this.refusePairing(ticket);

    this.pairing = ticket;
    // The socket stays open while the user reads and types the code; it still closes if nobody does.
    this.startAuthTimer(ticket.expiresInMs + AUTH_TIMEOUT_MS);
    this.send({
      type: "pair_pending",
      codeLength: CODE_LENGTH,
      expiresInMs: ticket.expiresInMs,
      attempts: ticket.attemptsLeft,
    });
    void ticket.ended.then((end) => {
      if (this.pairing === ticket) this.pairing = null;
      if (end === "paired") return;
      if (end !== "withdrawn") this.refusePairing(end);
    });
  }

  /** The code the user typed into the plugin. */
  private pairCode(code: unknown) {
    const ticket = this.pairing;
    if (!ticket) return this.send({ type: "auth_error", message: "No pairing code is waiting.", reason: "unpaired" });
    const result = ticket.check(code);
    if (result === "ok") {
      log(green("✓ Paired with the Figma plugin."));
      this.startAuthTimer(AUTH_TIMEOUT_MS);
      return this.send({ type: "paired", token: this.config.token });
    }
    if (result === "wrong") this.send({ type: "pair_wrong", attemptsLeft: ticket.attemptsLeft });
    // "locked": the ticket ended as denied, which refuses and closes.
  }

  private refusePairing(why: "unavailable" | "busy" | "denied" | "timeout") {
    const message = {
      denied: "That code was wrong too many times. Ask for a new code.",
      timeout: "The code expired. Ask for a new one.",
      busy: "Another request to pair came in at the same time, so both were refused. Try again in a few seconds.",
      unavailable:
        "The companion has no terminal or dialog to show a code in. Run `9design token` and paste the token here instead.",
    }[why];
    log(
      yellow(
        {
          denied: "Pairing refused: wrong code too many times.",
          timeout: "Pairing code expired.",
          busy: "Pairing refused: two requests at the same time.",
          unavailable: "Pairing refused: nowhere to show a code.",
        }[why],
      ),
    );
    this.send({ type: "auth_error", message, reason: why === "unavailable" ? "unavailable" : "denied" });
    this.ws.close(4003, "unauthorized");
  }

  async sendProviders(force = false) {
    const providers = await this.catalog.list(force);
    this.send({ type: "providers", providers, defaultModel: this.catalog.defaultModel(providers) });
  }

  private abort() {
    this.flows.stop();
    this.reviews.stop();
    this.turn?.abort();
    // Nothing running here (e.g. the companion restarted mid-turn): still end the plugin's turn so Stop always unsticks it.
    if (!this.turn && !this.flows.isRunning && !this.reviews.isRunning) this.send(endWith("aborted"));
    this.tools.rejectAll("Aborted by the user", "agent");
  }

  private async loadSession(sessionId: string) {
    await this.ending; // a recap still being saved belongs in what is shown
    const s = await loadSession(this.projectId, sessionId);
    if (!s) return this.send({ type: "error", message: "Session not found" });

    this.send({ type: "session", session: summary(s) });
    this.send({ type: "history", sessionId: s.id, items: s.log });
    this.attachments = [];
    this.files = new Map();
    this.reviews.reset();
    this.flows.opened(s);
    this.plans.opened(s);
  }

  // ---------- prompts ----------

  /**
   * The work in progress is a mobile app (the flow's device, the plan's platform or the user's
   * words): reference browsing then opens only sites that show mobile apps.
   */
  mobileDesign(): boolean {
    const flow = this.flows.current;
    if (flow && flow.status !== "done" && isMobileDevice(flow.device)) return true;
    const plan = this.plans.forReview() ?? (this.plans.current?.approval === "pending" ? this.plans.current : null);
    return mentionsMobileApp(plan?.platform) || mentionsMobileApp(this.promptText);
  }

  private async onPrompt(msg: Extract<ClientMessage, { type: "prompt" }>) {
    this.context = msg.context;
    this.hub.touch(this);
    if (this.flows.isRunning || this.reviews.isRunning)
      return this.send({ type: "error", message: "The agent is still working. Press Stop first." });

    this.pendingReview = null;
    this.pendingSecondOpinion = null;
    this.renderedRoots = [];
    this.newRoots.clear();
    this.promptText = msg.text;
    // A new session (/clear, New, the first prompt) starts empty: nothing attached to the last one carries over.
    if (msg.sessionId === null) {
      this.attachments = [];
      this.attachmentsFresh = false;
      this.files = new Map();
      this.filesFresh = false;
      this.reviews.reset();
      // Sites the user linked open only in the conversation that linked them.
      this.linkedHosts = [];
    }
    if (msg.files?.length) {
      this.files = acceptFiles(msg.files);
      this.filesFresh = this.files.size > 0;
    }
    if (msg.attachments?.length) {
      this.attachments = acceptAttachments(msg.attachments);
      this.attachmentsFresh = this.attachments.length > 0;
    }

    const model = msg.model ?? null;
    await this.ending;
    this.startJob();
    const approved = await this.plans.promptStarted(msg.sessionId, msg.approvePlan);
    const end = await this.prompt(msg.sessionId, msg.text, msg.context, model, approved);
    this.plans.promptEnded(this.renderedRoots.length > 0);
    this.send(end);

    // "command": a command that started a job or drew without a model turn (/responsive, /dark).
    const finished = FINISHED.includes(end.stopReason);
    // A turn that planned a flow hands over to the page-by-page build.
    if (this.flows.current?.status === "building") {
      if (finished) await this.flows.run(model);
      else await this.flows.pause();
      return this.endJob(finished ? "done" : end.stopReason === "aborted" ? "stopped" : "failed");
    } else if (this.pendingReview) {
      const ids = this.pendingReview;
      const second = this.pendingSecondOpinion;
      this.pendingReview = null;
      this.pendingSecondOpinion = null;
      if (second)
        await this.reviews.run(msg.sessionId, ids, msg.text, model, 0, undefined, {
          reviewer: second,
          label: "Second opinion",
          note: SECOND_OPINION_NOTE,
        });
      else await this.reviews.run(msg.sessionId, ids, msg.text, model, 2);
    } else if (finished && this.autoReview() && this.newRoots.size) {
      // Only after a new design: an edit of existing work is the user's own iteration, and each review
      // is several more model turns. One fix round (plus one more for P0/P1 issues left open).
      const plan = this.plans.forReview();
      await this.reviews.run(
        this.currentSessionId,
        [...this.renderedRoots],
        msg.text,
        model,
        1,
        plan ? planContext(plan) : undefined,
      );
    }
    await this.endJob(finished ? "done" : end.stopReason === "aborted" ? "stopped" : "failed");
  }

  private async prompt(
    sessionId: string | null,
    text: string,
    context: PromptContext,
    model: ModelRef | null,
    /** Added to the model's message only (an approved plan). */
    note = "",
  ): Promise<TurnEnd> {
    if (this.turn) {
      this.send({ type: "error", message: "A turn is already running" });
      return endWith("busy");
    }

    const trimmed = text.trim();
    // Only what the user typed counts: attached files and canvas content never open a site.
    this.linkedHosts = [...new Set([...this.linkedHosts, ...promptHosts(trimmed)])].slice(-20);
    if (trimmed.startsWith("/")) return runCommand(this, sessionId, trimmed, context, model);

    // A prompt-scoped photo rule lasts until the user's next message; an approved plan's build keeps it.
    if (!note) this.promptStockPhotos = null;

    const attached = this.attachments.length && this.attachmentsFresh ? attachmentsNote(this.attachments) : "";
    this.attachmentsFresh = false;
    const files = this.files.size && this.filesFresh ? filesNote(this.files) : "";
    this.filesFresh = false;
    return this.modelTurn(
      sessionId,
      trimmed,
      trimmed + note + attached + files,
      context,
      DEFAULT_LOCAL_TOOLS,
      model,
      true,
    );
  }

  /** The model to run, or why none can (sent as an error): not set up, invalid, unavailable or over budget. */
  private async readyModel(requested: ModelRef | null): Promise<ModelRef | TurnEnd> {
    const ref = requested ?? this.catalog.defaultModel(await this.catalog.list());
    const fail = (message: string, stopReason = "error"): TurnEnd => {
      this.send({ type: "error", message });
      return endWith(stopReason);
    };
    if (!ref)
      return fail("No model is set up yet. Add an API key or sign in to Claude Code or Codex (Project → Models).");

    try {
      this.catalog.checkRef(ref);
    } catch (err) {
      return fail(errorMessage(err));
    }
    const problem = await this.catalog.problem(ref.provider);
    if (problem) return fail(problem);

    // The monthly budget covers what 9design can price: Claude models on the API.
    const budget = this.config.budgetUsd;
    if (
      budget &&
      turnCost(ref, { inputTokens: 1, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }) !== undefined
    ) {
      const spent = await monthSpend();
      if (spent.usd >= budget)
        return fail(
          `This month's budget of $${budget} is used up ($${spent.usd.toFixed(2)} spent). Raise it in Models, or use Claude Code on your plan.`,
          "budget",
        );
    }
    return ref;
  }

  /** One prompt on the chosen model. Every prompt may use another model; sessions keep one thread per model. */
  /** The images attached to this prompt, if not yet shown to a model: the number of them (and they count as shown). */
  takeFreshAttachments(): number {
    const n = this.attachmentsFresh ? this.attachments.length : 0;
    this.attachmentsFresh = false;
    return n;
  }

  async modelTurn(
    sessionId: string | null,
    displayText: string,
    modelText: string,
    context: PromptContext,
    localTools: LocalToolName[],
    requested: ModelRef | null,
    /** Attach the selected layers (normal prompts and skill invocations; not /init). */
    withSelection = displayText === modelText,
    opts: TurnOptions = {},
  ): Promise<TurnEnd> {
    const ready = await this.readyModel(requested);
    if ("type" in ready) return ready;
    await this.designSystems.settled();
    // A turn that did not pick its own tools gets every canvas tool this editor can actually run.
    const canvasTools = opts.canvasTools ?? chatCanvasTools(this.context.editor);
    opts = { ...opts, ...(canvasTools ? { canvasTools } : {}) };
    // Before the prompt is built: a file with its own design system gets the section that says to use it.
    await this.designSystems.detect();
    const ref = ready;

    const session =
      (sessionId ? await loadSession(this.projectId, sessionId) : null) ?? createSession(this.projectId, displayText);
    this.send({ type: "session", session: summary(session) });
    this.flows.follow(session);
    this.plans.follow(session);
    this.plans.turnStarted();
    // A selected design is existing work: references then compare with it (second opinion), not research.
    this.referenceBudget.turnStarted(!!opts.secondOpinion || context.selection.length > 0);
    this.currentSessionId = session.id;

    const key = threadKey(ref);
    // Compaction is for API threads that are kept: a CLI compacts its own session, and the reviewer's thread is thrown away.
    const limit = isApiProvider(ref.provider) && !opts.ephemeral ? await this.compactAt(ref) : 0;
    // Ephemeral turns (the reviewer) start a fresh thread: no build conversation, no recap.
    const own = session.threads[key];
    const ownCaughtUp = own?.logIndex === session.log.length;
    const thread: Thread = opts.ephemeral
      ? { provider: ref.provider, model: ref.model, messages: [], logIndex: session.log.length }
      : threadFor(session, ref);
    if (!opts.ephemeral) {
      this.renderedRoots = [];
      this.newRoots.clear();
    }

    this.turnModel = ref;
    const { text: request, full: fullRequest } = await this.userMessage(
      session,
      thread,
      modelText,
      context,
      withSelection,
      !!opts.ephemeral,
      ref,
    );
    const recorder = new Recorder(session.log, opts.label ? `${opts.label} · ${modelLabel(ref)}` : modelLabel(ref));
    // The log as it was before this prompt: what a recap for it may cover.
    const asked = session.log.length;
    session.log.push({ role: "user", text: displayText });

    const turn = new AbortController();
    this.turn = turn;
    // Compaction may move the turn to a new thread: `api.thread` is the one it ended on.
    const api = isApiProvider(ref.provider)
      ? {
          session,
          ref: { ...ref, provider: ref.provider },
          thread,
          request,
          fullRequest,
          asked,
          limit,
          ephemeral: !!opts.ephemeral,
          reviewer: !!opts.reviewer,
          localTools,
          ...(opts.canvasTools ? { canvasTools: opts.canvasTools } : {}),
          recorder,
          signal: turn.signal,
        }
      : null;
    let end = endWith("error");
    browserPool.warm();
    try {
      const result = api
        ? await runApiTurn(this, api)
        : await runCliTurn(
            this,
            thread,
            // A CLI session that does not exist yet has seen nothing of this thread.
            joinParts(
              threadOpening(session, thread, asked, !!opts.ephemeral),
              thread.cliSessionId ? request : fullRequest,
            ),
            localTools,
            recorder,
            turn.signal,
            opts.canvasTools,
          );
      if (result.contextTokens && !opts.ephemeral) (api?.thread ?? thread).contextTokens = result.contextTokens;
      end = await this.reportTurn(ref, result);
    } catch (err) {
      this.send({ type: "error", message: errorMessage(err) });
    } finally {
      this.turn = null;
      this.turnModel = null;
      this.tools.rejectAll("Turn ended", "agent");
      await this.closeTurn(session, api?.thread ?? thread, ref, context, opts, own && ownCaughtUp ? own : undefined);
    }
    return end;
  }

  /**
   * The user message of a turn: the designer's hand edits and responsive notes first (kept
   * threads only), then the request with its context and, if asked, the selected layers.
   */
  private async userMessage(
    session: Session,
    thread: Thread,
    modelText: string,
    context: PromptContext,
    withSelection: boolean,
    ephemeral: boolean,
    ref: ModelRef,
  ): Promise<{ text: string; full: string }> {
    if (ephemeral) {
      const text = formatUserMessage(modelText, context);
      return { text, full: text };
    }
    const illustrations = [
      illustrationContext(illustrationMode(ref.provider)),
      ...((this.promptStockPhotos ?? (await projectStockPhotos(this.projectId))) ? [] : [NO_STOCK_PHOTOS_CONTEXT]),
    ].join("\n");

    // A normal prompt with a selection carries the selected layers, so the model can edit them right away.
    const snapshot = withSelection && context.selection.length ? await selectionSnapshot(this.agentCall) : undefined;
    // The same layers, unchanged, as the thread last saw them: up to 24k chars a prompt that every
    // later step would re-send. Any edit (by the user or the model) changes the hash and sends them again.
    const hash = snapshot ? createHash("sha256").update(snapshot).digest("hex").slice(0, 16) : undefined;
    const seen = !!snapshot && hash === thread.selectionHash;
    if (hash) thread.selectionHash = hash;
    const edits = editTracking() ? await designerEdits(this.agentCall, session, await this.userChangedFrames()) : "";
    // Selected versions of a responsive design: their shared source, so edits reach every width.
    const responsive = snapshot
      ? await responsiveNotes(
          this.projectId,
          context.selection.map((n) => n.id),
        )
      : "";
    const message = (selection?: string) =>
      joinParts(edits, responsive, formatUserMessage(modelText, context, selection, illustrations));
    // `full` is for a thread that never saw them (one that compaction or an overflow starts mid-turn).
    const full = message(snapshot);
    return { text: seen ? message(SELECTION_UNCHANGED) : full, full };
  }

  /**
   * The frames the user edited since the last prompt. The first ask of a connection reads every
   * tracked frame (edits made while the plugin was closed), and so does a plugin that cannot tell.
   */
  private async userChangedFrames(): Promise<Set<string> | null> {
    const changed = await changedFrames(this.agentCall, false);
    if (!this.editsSeenSinceOpen) {
      this.editsSeenSinceOpen = true;
      return null;
    }
    return changed;
  }
  private editsSeenSinceOpen = false;

  /** Errors for unusual stop reasons, the turn's cost in the monthly ledger, and the turn_end message. */
  private async reportTurn(ref: ModelRef, result: TurnResult): Promise<TurnEnd> {
    if (result.stopReason === "refusal") this.send({ type: "error", message: "The model declined this request." });
    else if (result.stopReason === "max_steps")
      this.send({ type: "error", message: "Stopped after the maximum number of steps." });
    else if (result.stopReason === "max_tokens")
      this.send({ type: "error", message: "The reply hit the model's output limit." });

    const cost = turnCost(ref, result.usage);
    const end: TurnEnd = {
      ...endWith(result.stopReason, result.usage),
      model: ref,
      ...(cost !== undefined ? { costUsd: Math.round(cost * 10000) / 10000 } : {}),
    };

    const spent = await recordSpend(cost, result.usage);
    // What was spent before this turn, from the same read of the ledger.
    const before = spent.usd - (cost ?? 0);
    const budget = this.config.budgetUsd;
    if (budget && before < budget * 0.8 && spent.usd >= budget * 0.8)
      this.notify(`80% of this month's $${budget} budget used ($${spent.usd.toFixed(2)}).`);
    log(
      `${ref.provider}/${ref.model} ${result.stopReason}: in ${result.usage.inputTokens}, cached ${result.usage.cacheReadTokens}, out ${result.usage.outputTokens}`,
    );
    return end;
  }

  /**
   * After every turn, failed or not: the thread has seen the log, frames are snapshotted for edit
   * tracking, and the session is saved before the turn's end is announced (so an immediate
   * load_session sees it). `caughtUp`: the designer's thread, when the reviewer ran next to it.
   */
  private async closeTurn(
    session: Session,
    thread: Thread,
    ref: ModelRef,
    context: PromptContext,
    opts: TurnOptions,
    caughtUp: Thread | undefined,
  ) {
    thread.logIndex = session.log.length;
    // The summary went out with the thread's first message.
    if (thread.messages.length) delete thread.summary;

    if (!opts.ephemeral && editTracking()) {
      // Refresh the tracked frames the agent changed this turn: its own updates are not the designer's edits.
      const agentChanged = await changedFrames(this.agentCall, true);
      const tracked = Object.keys(session.snapshots ?? {}).filter((id) => !agentChanged || agentChanged.has(id));
      // The versions of a selected responsive design too, so a later hand edit can be synced.
      const selectedGroups = await selectedGroupFrames(
        this.projectId,
        context.selection.map((n) => n.id),
      );
      if (tracked.length || this.renderedRoots.length || selectedGroups.length)
        await snapshotRoots(this.agentCall, session, [...tracked, ...selectedGroups, ...this.renderedRoots]);
    }

    // The designer's thread does not need the reviewer's turn as a recap: the review comes in its next prompt.
    if (opts.ephemeral && caughtUp) caughtUp.logIndex = session.log.length;
    session.lastModel = ref;
    this.flows.storeIn(session);
    this.plans.storeIn(session);
    await saveSession(session);
  }

  /** How many tokens a thread of this model may hold before it is compacted (0: never). */
  private async compactAt(ref: ModelRef): Promise<number> {
    const forced = process.env.NINEDESIGN_COMPACT_AT;
    if (forced !== undefined) return Math.max(0, Number(forced) || 0);
    return compactLimit(await this.catalog.contextWindow(ref), this.config.compactAtTokens);
  }

  /** The model for reviews and routine jobs: the user's fast model when set. */
  async routine(requested: ModelRef | null): Promise<ModelRef | null> {
    if (this.config.fastModel) return this.config.fastModel;
    // No model named in the prompt: the default one, which is the one to swap.
    const model = requested ?? this.catalog.defaultModel(await this.catalog.list());
    // No routine model chosen: reviews and routine jobs leave Claude's top models for Sonnet, which checks
    // and adapts just as well at a fraction of the cost (and of a subscription's limits). Builds keep the
    // model the user picked.
    if (
      !model ||
      (model.provider !== "anthropic" && model.provider !== "claude-code") ||
      !HEAVY_CLAUDE.test(model.model)
    )
      return model;
    // Claude Code's alias follows the newest Sonnet; on the API, the newest Sonnet the key lists.
    if (model.provider === "claude-code") return { provider: "claude-code", model: "sonnet" };
    const listed = (await this.catalog.list()).find((p) => p.id === "anthropic")?.models ?? [];
    return { provider: "anthropic", model: listed.find((m) => /sonnet/.test(m.id))?.id ?? "claude-sonnet-5-5" };
  }

  /** Plans wait for the user's approval before they are built. Default on; tests turn it off (NINEDESIGN_APPROVE_PLANS=off). */
  approvePlans(): boolean {
    return this.config.approvePlans ?? process.env.NINEDESIGN_APPROVE_PLANS !== "off";
  }

  autoReview(): boolean {
    // Tests turn the default off (NINEDESIGN_AUTO_REVIEW=off) so scripted turns stay predictable.
    return this.config.autoReview ?? process.env.NINEDESIGN_AUTO_REVIEW !== "off";
  }

  // ---------- keys and context for tools ----------

  /**
   * The key for illustrations: only the running turn's own provider, when it has an image model
   * (OpenAI, Gemini). Any other model draws its illustrations as SVG. Never sent to the plugin.
   */
  async imageKeys(): Promise<ImageKeys> {
    const mode = illustrationMode(this.turnModel?.provider);
    if (mode === "draw") return {};
    const key = await resolveKey(this.config, mode);
    return key ? { [mode]: key } : {};
  }

  /** The user's photo service keys (never sent to the plugin). */
  photoKeys(): Promise<PhotoKeys> {
    return resolvePhotoKeys(this.config);
  }

  private async replyComment(commentId: string, message: string) {
    const token = await resolveFigmaToken(this.config);
    if (!token || !this.commentsFileKey) throw new Error("Only available while working through comments (/comments).");
    await replyToComment(token, this.commentsFileKey, commentId, message);
  }

  /** Hosts the model may browse besides the built-in reference sites: the user's saved links and the ones they linked in chat. */
  async referenceHosts(): Promise<readonly string[]> {
    return cleanHosts([...linkHosts(await loadReferenceLinks()), ...this.linkedHosts]);
  }

  /** Whether any reference site (built-in, saved or linked in the chat) shows designs for this platform. */
  async hasReferencesFor(target: DesignTarget): Promise<boolean> {
    const hosts = allowedHosts(await this.referenceHosts());
    return hostsFor(hosts, await loadReferenceLinks(), target).length > 0;
  }

  /**
   * What local tools run with, for the built-in agent and for MCP clients alike (`source`: whose
   * canvas calls they make). Turns the companion started build flows page by page; an external
   * terminal agent ("mcp") builds them itself.
   */
  toolContext(source: ToolSource): LocalToolContext {
    return {
      projectId: this.projectId,
      notify: (text, action) => this.notify(text, action),
      workspaceChanged: () => void this.sendWorkspace().catch(() => {}),
      callTool: (name, input) => this.callTool(name, input, source),
      flow: this.flows.hooks(source === "agent"),
      plan: this.plans.hooks(source),
      blocked: (name, input) => this.plans.blocked(source, name, input),
      ...(source === "agent"
        ? {
            references: {
              spend: (action: string) => this.referenceBudget.spend(action),
              mobile: () => this.mobileDesign(),
            },
          }
        : {}),
      review: this.reviews.hooks(),
      photoKeys: () => this.photoKeys(),
      stockPhotos: {
        allowed: async () => this.promptStockPhotos ?? (await projectStockPhotos(this.projectId)),
        setForPrompt: (allowed) => {
          this.promptStockPhotos = allowed;
        },
      },
      imageKeys: () => this.imageKeys(),
      editor: () => this.context.editor ?? "figma",
      attachment: (i) => this.attachments[i - 1] ?? null,
      attachedFile: (path) => this.files.get(path) ?? null,
      replyComment: (id, message) => this.replyComment(id, message),
      ...(this.usabilityHooks ? { usability: this.usabilityHooks } : {}),
      setDesignSystem: (system) => this.designSystems.setFromTool(system),
      ensureDesignSystem: () => this.designSystems.ensure(),
      referenceHosts: () => this.referenceHosts(),
    };
  }

  // ---------- canvas tools ----------

  /** Canvas calls made by the companion's own agent turns. */
  private readonly agentCall: CanvasCall = (name, input) => this.callTool(name, input, "agent");

  /** A layer as HTML + Tailwind (for job prompts that start from an existing frame). */
  nodeHtml(id: string): Promise<string | undefined> {
    return selectionSnapshot(this.agentCall, [id]);
  }

  /**
   * get_design_context lists the library components the file already uses; with the user's Figma token, the
   * whole catalog of those libraries (every component and style) comes from Figma's REST API too.
   */
  private async withLibraryCatalog(result: unknown): Promise<unknown> {
    const ctx = result as { library?: { components?: { id: string }[] } } | null;
    const keys = (ctx?.library?.components ?? []).map((c) => c.id.replace(/^lib:/, ""));
    if (!keys.length) return result;
    const token = await resolveFigmaToken(this.config);
    if (!token) {
      return {
        ...(result as object),
        libraryNote:
          "Only the library components this file already uses are listed. With a Figma token (Project panel) the whole library is listed.",
      };
    }
    try {
      const catalog = await libraryCatalog(token, keys);
      return catalog ? { ...(result as object), libraryCatalog: catalog } : result;
    } catch (err) {
      return { ...(result as object), libraryNote: `The full library list is not available: ${errorText(err)}.` };
    }
  }

  /** Run a canvas tool in this plugin. Used by the built-in agent and by MCP clients. */
  async callTool(name: CanvasToolName, input: unknown, source: ToolSource): Promise<unknown> {
    const ds = DS_TOOLS.has(name) ? await loadDesignSystem(this.projectId) : null;
    // With a design system, gaps and padding stay on the Tailwind spacing scale whoever writes the DSL.
    if (ds && (name === "render" || name === "update")) input = snapDslSpacing(name, input);
    const assets = await resolveAssets(name as ToolName, input);
    const result = await this.tools.call(name, input, assets, source);

    if (name === "get_selection") return this.withSelectionHtml(result, ds);
    if (name === "get_design_context") return this.withLibraryCatalog(result);
    if (name === "render" && source === "agent") this.noteRender(input, result);
    // Edits in place (update, duplicate, annotate…) are part of the job too: the recap says what was edited.
    else if (source === "agent" && this.job && writesCanvas(name, input)) this.job.edits++;
    return result;
  }

  /** get_selection also hands the selection over as HTML + Tailwind, the format render_html takes back. */
  private withSelectionHtml(result: unknown, ds: Awaited<ReturnType<typeof loadDesignSystem>>) {
    const nodes = (result as { nodes?: Record<string, unknown>[] } | null)?.nodes;
    if (!Array.isArray(nodes) || !nodes.length) return result;

    try {
      // The project's radius scale and kit components, so the HTML uses the same classes and components.
      const html = dslToHtml(nodes, {
        ...(ds
          ? {
              radius: radiusScale(ds.system),
              components: ds.components ?? [],
              icons: Object.fromEntries(Object.entries(ds.icons ?? {}).map(([icon, id]) => [id, icon])),
              fonts: [ds.system.font, ds.system.headingFont ?? ds.system.font],
            }
          : {}),
      }).map(({ id, html }) => ({ id, html }));
      return { ...(result as object), html };
    } catch {
      return result;
    }
  }

  /** A render by this connection's agent: remember the frame, and follow a replaced one in the flow and review. */
  private noteRender(input: unknown, result: unknown) {
    const rootId = (result as Partial<RenderResult> | null)?.rootId;
    if (!rootId) return;
    // Sheets on the design system page (icons, kit) are the system rebuilding itself, not a design to review or track.
    if ((input as { page?: string }).page === STYLE_GUIDE_PAGE) return;
    this.referenceBudget.drew();

    const replaced = (input as { replaceId?: string }).replaceId;
    if (replaced && replaced !== rootId) {
      this.flows.replaced(replaced, rootId);
      this.reviews.replaced(replaced, rootId);
      this.renderedRoots = this.renderedRoots.map((id) => (id === replaced ? rootId : id));
    }
    if (!this.renderedRoots.includes(rootId)) this.renderedRoots.push(rootId);
    // A new design, or a redraw of one made this turn, is new; a restyle of existing work is an edit.
    if (!replaced || this.newRoots.has(replaced)) {
      if (replaced) this.newRoots.delete(replaced);
      this.newRoots.add(rootId);
    }
    if (this.job) {
      // The root's layer name comes with the render: the recap names frames without asking the plugin.
      const nodes = (input as { nodes?: { parent?: string; name?: string }[] }).nodes ?? [];
      const name = nodes.find((n) => !n.parent)?.name ?? "Frame";
      const roots = this.job.roots.filter((r) => r.id !== replaced && r.id !== rootId);
      this.job.roots = [...roots, { id: rootId, name }];
    }
  }

  /** `reviewId`: the review the recap leaves out (one from before this job); defaults to the last one. */
  private startJob(reviewId: string | null = this.reviews.last?.id ?? null) {
    this.job = { roots: [], edits: 0, reviewId };
  }

  /**
   * The prompt's job is over: send the recap (what was made, the review, what is left) and keep it in the
   * session's log, so it is there when the session is opened again. Nothing for a job that drew nothing.
   */
  private endJob(end: JobSummary["status"]): Promise<void> {
    this.ending = this.recap(end).catch(() => undefined);
    return this.ending;
  }

  private async recap(end: JobSummary["status"]) {
    const job = this.job;
    this.job = null;
    if (!job) return;

    const flow = this.flows.current;
    const drawn = new Set(job.roots.map((r) => r.id));
    const flowHere =
      flow && (flow.pages.some((p) => p.frameId && drawn.has(p.frameId)) || drawn.has(flow.diagramId ?? ""))
        ? flow
        : null;
    const last = this.reviews.last;
    const review = last && last.id !== job.reviewId ? last : null;
    // Stopped on the way (Stop during the build or the review): not "done", whatever the turn said.
    const status = end === "done" && (flowHere?.status === "paused" || review?.status === "stopped") ? "stopped" : end;

    // Edited in place: the recap names what the user had selected (the edit's subject).
    const edited = job.edits ? this.context.selection.map((s) => s.name) : [];
    const summary = jobSummary({ end: status, frames: job.roots, edited, edits: job.edits, flow: flowHere, review });
    if (!summary) return;
    // Saved first: a session opened as soon as the recap shows already has it.
    const sessionId = this.currentSessionId;
    const session = sessionId ? await loadSession(this.projectId, sessionId).catch(() => null) : null;
    if (session) {
      // The recap is for the user: a thread that had seen everything still has (it would otherwise get the
      // recap as a missed turn, and lose its prompt cache).
      for (const thread of Object.values(session.threads))
        if (thread.logIndex === session.log.length) thread.logIndex++;
      session.log.push({ role: "summary", summary });
      await saveSession(session).catch(() => undefined);
    }
    this.send({ type: "summary", summary });
  }

  // ---------- workspace (Project panel) ----------

  async sendWorkspace() {
    this.send({ type: "workspace", workspace: await buildWorkspace(this) });
    this.kit.schedulePush();
  }
}
