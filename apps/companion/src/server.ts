import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { WebSocket, WebSocketServer } from "ws";
import {
  PROTOCOL_VERSION,
  type ClaudeCodeStatus,
  type ClientMessage,
  type Engine,
  type MemoryScope,
  type PromptContext,
  type ServerMessage,
  type ToolName,
  type ToolSource,
  type Usage,
  type Workspace,
} from "@9design/shared";
import { runTurn, summarizeSession, validateApiKey } from "./agent";
import { resolveAssets } from "./assets";
import { claudeCodeStatus, findClaude, mcpConfigJson, runClaudeTurn } from "./claudeCode";
import { HOME, readOptional, resolveApiKey, saveConfig, storeApiKey, writePrivate, type Config } from "./config";
import { DEFAULT_LOCAL_TOOLS, type LocalToolName } from "./localTools";
import { addMemory, deleteMemory, readMemory } from "./memory";
import { buildClaudeCodeSystem, buildSystem, COMPACT_REQUEST, formatUserMessage, INIT_PROMPT } from "./prompt";
import {
  createSession,
  isSafeId,
  listSessions,
  loadSession,
  projectDir,
  saveSession,
  sessionEngine,
  sessionHistory,
  type Session,
} from "./sessions";
import { handleMcpRequest, PluginHub } from "./mcp";
import { loadSkills } from "./skills";

const AUTH_TIMEOUT_MS = 10_000;
const TOOL_TIMEOUT_MS = 120_000;
const MAX_PAYLOAD = 32 * 1024 * 1024; // screenshots come back through here
const MAX_DOC_CHARS = 50_000;

/**
 * Figma plugin iframes have an opaque ("null") origin. Real websites send their
 * own origin, so rejecting those blocks drive-by connections from browser tabs.
 * The pairing token is still the actual security boundary.
 */
const ALLOWED_ORIGINS = new Set([undefined, "null", "https://www.figma.com", "https://figma.com"]);

export const COMMANDS_HELP = "/init (write the project brief), /compact (summarize into a new session), /remember <text>, /clear, /help";

/**
 * One port, two endpoints:
 *  - WebSocket for the Figma plugin
 *  - POST /mcp (Streamable HTTP) for external agents such as the user's own Claude Code
 */
export function startServer(config: Config): Server {
  const hub = new PluginHub();
  const http = createServer();
  const port = () => (http.address() as AddressInfo | null)?.port ?? config.port;
  http.on("request", (req, res) => {
    if (req.url?.split("?")[0] === "/mcp") return void handleMcpRequest(req, res, { config, hub, port: port() });
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_PAYLOAD,
    verifyClient: ({ origin }: { origin?: string }) => ALLOWED_ORIGINS.has(origin),
  });
  wss.on("connection", (ws) => new Connection(ws, config, hub, port));
  http.listen(config.port, "127.0.0.1");
  return http;
}

type TurnEnd = Extract<ServerMessage, { type: "turn_end" }>;
const zeroUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
const endWith = (stopReason: string, usage = zeroUsage()): TurnEnd => ({ type: "turn_end", stopReason, usage });

interface PendingCall {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  source: ToolSource;
}

export class Connection {
  private authed = false;
  projectId = "";
  /** Latest file/page/selection reported by the plugin. */
  context: PromptContext = { fileName: "", pageName: "", selection: [] };
  private turn: AbortController | null = null;
  private pending = new Map<string, PendingCall>();

  constructor(
    private ws: WebSocket,
    private config: Config,
    private hub: PluginHub,
    private port: () => number,
  ) {
    const authTimer = setTimeout(() => !this.authed && ws.close(4001, "auth timeout"), AUTH_TIMEOUT_MS);
    ws.on("message", (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return this.send({ type: "error", message: "Malformed message" });
      }
      this.handle(msg).catch((err) => this.send({ type: "error", message: errorMessage(err) }));
    });
    ws.on("close", () => {
      clearTimeout(authTimer);
      this.turn?.abort();
      this.rejectPending("The Figma plugin disconnected");
      this.hub.remove(this);
    });
  }

  send(msg: ServerMessage) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private async handle(msg: ClientMessage) {
    if (msg.type === "hello") return this.hello(msg.token, msg.projectId, msg.protocol);
    if (!this.authed) {
      this.send({ type: "auth_error", message: "Not paired" });
      return this.ws.close(4003, "unauthorized");
    }

    switch (msg.type) {
      case "set_api_key":
        return this.setApiKey(msg.key);
      case "prompt":
        this.context = msg.context;
        this.hub.touch(this);
        return this.send(await this.prompt(msg.sessionId, msg.text, msg.context));
      case "focus":
        this.context = msg.context;
        return this.hub.touch(this);
      case "tool_result": {
        const p = this.pending.get(msg.callId);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(msg.callId);
        return msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
      }
      case "abort":
        this.turn?.abort();
        return this.rejectPending("Aborted by the user", "agent");
      case "list_sessions":
        return this.send({ type: "sessions", items: await listSessions(this.projectId) });
      case "load_session": {
        const s = await loadSession(this.projectId, msg.sessionId);
        if (!s) return this.send({ type: "error", message: "Session not found" });
        this.send({ type: "session", session: summary(s) });
        return this.send({ type: "history", sessionId: s.id, items: sessionHistory(s) });
      }
      case "get_workspace":
        return this.sendWorkspace();
      case "save_brief":
        await writePrivate(join(projectDir(this.projectId), "PROJECT.md"), clipDoc(msg.text));
        return this.sendWorkspace();
      case "save_instructions":
        await writePrivate(join(HOME, "INSTRUCTIONS.md"), clipDoc(msg.text));
        return this.sendWorkspace();
      case "delete_memory":
        await deleteMemory(checkScope(msg.scope), this.projectId, msg.index);
        return this.sendWorkspace();
      case "set_engine":
        return this.setEngine(msg.engine);
      case "check_claude_code":
        return this.sendEngine(true);
    }
  }

  private async hello(token: string, projectId: string, protocol: number) {
    const ok =
      typeof token === "string" &&
      token.length === this.config.token.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(this.config.token));
    if (!ok) {
      this.send({ type: "auth_error", message: "Invalid pairing token" });
      return this.ws.close(4003, "unauthorized");
    }
    if (protocol !== PROTOCOL_VERSION) {
      this.send({ type: "auth_error", message: `Protocol mismatch: plugin ${protocol}, companion ${PROTOCOL_VERSION}. Update both.` });
      return this.ws.close(4004, "protocol mismatch");
    }
    if (!isSafeId(projectId)) {
      this.send({ type: "auth_error", message: "Invalid project id" });
      return this.ws.close(4005, "bad project");
    }
    this.authed = true;
    this.projectId = projectId;
    const { engine, hasApiKey, claudeCode } = await this.engineState();
    this.hub.add(this);
    this.send({
      type: "hello_ok",
      hasApiKey,
      model: this.config.model,
      protocol: PROTOCOL_VERSION,
      mcpUrl: `http://localhost:${this.port()}/mcp`,
      engine,
      claudeCode,
    });
    log(`plugin connected (project ${projectId})`);
  }

  private async setApiKey(key: string) {
    const trimmed = key.trim();
    try {
      await validateApiKey(trimmed, this.config.model);
    } catch (err) {
      const message =
        err instanceof Anthropic.AuthenticationError ? "That API key was rejected by Anthropic." : `Could not verify key: ${errorMessage(err)}`;
      return this.send({ type: "error", message });
    }
    const storage = await storeApiKey(this.config, trimmed);
    if (this.config.engine !== "api") {
      // Saving a key is an explicit choice of the built-in agent.
      this.config.engine = "api";
      await saveConfig(this.config);
    }
    this.send({ type: "api_key_saved", storage });
    await this.sendEngine(false);
    log(`API key saved (${storage})`);
  }

  // ---------- prompts and commands ----------

  private async prompt(sessionId: string | null, text: string, context: PromptContext): Promise<TurnEnd> {
    if (this.turn) {
      this.send({ type: "error", message: "A turn is already running" });
      return endWith("busy");
    }
    const trimmed = text.trim();
    if (!trimmed.startsWith("/")) return this.modelTurn(sessionId, trimmed, trimmed, context, DEFAULT_LOCAL_TOOLS);

    const command = trimmed.split(/\s+/, 1)[0]!.toLowerCase();
    const arg = trimmed.slice(command.length).trim();
    switch (command) {
      case "/init":
        return this.modelTurn(sessionId, "/init", INIT_PROMPT, context, [...DEFAULT_LOCAL_TOOLS, "write_project_brief"]);
      case "/compact":
        return this.compact(sessionId);
      case "/remember": {
        if (!arg) {
          this.send({ type: "error", message: "Usage: /remember <something to keep in mind for this project>" });
          return endWith("error");
        }
        await addMemory("project", this.projectId, arg);
        this.send({ type: "notice", text: `Remembered (project): ${arg}` });
        await this.sendWorkspace();
        return endWith("command");
      }
      default:
        this.send({ type: "error", message: `Unknown command ${command}. Available: ${COMMANDS_HELP}` });
        return endWith("error");
    }
  }

  private async modelTurn(
    sessionId: string | null,
    title: string,
    modelText: string,
    context: PromptContext,
    localTools: LocalToolName[],
  ): Promise<TurnEnd> {
    const { engine, hasApiKey, claudeCode } = await this.engineState();
    const notReady = engine === "api" ? (hasApiKey ? "" : "No API key configured") : claudeCodeProblem(claudeCode);
    if (notReady) {
      this.send({ type: "error", message: notReady });
      return endWith("error");
    }

    let session = sessionId ? await loadSession(this.projectId, sessionId) : null;
    if (session && sessionEngine(session) !== engine) {
      this.send({ type: "notice", text: `That chat used ${ENGINE_LABEL[sessionEngine(session)]}. Started a new one with ${ENGINE_LABEL[engine]}.` });
      session = null;
    }
    if (!session) session = createSession(this.projectId, title, engine);
    this.send({ type: "session", session: summary(session) });

    const turn = new AbortController();
    this.turn = turn;
    let end = endWith("error");
    try {
      const result =
        engine === "api"
          ? await this.apiTurn(session, modelText, context, localTools, turn.signal)
          : await this.claudeCodeTurn(session, title, modelText, context, localTools, turn.signal);
      if (result.stopReason === "refusal") this.send({ type: "error", message: "The model declined this request." });
      else if (result.stopReason === "max_steps") this.send({ type: "error", message: "Stopped after the maximum number of steps." });
      end = endWith(result.stopReason, result.usage);
      log(`${engine} turn ${result.stopReason}: in ${result.usage.inputTokens}, cached ${result.usage.cacheReadTokens}, out ${result.usage.outputTokens}`);
    } catch (err) {
      this.send({ type: "error", message: errorMessage(err) });
    } finally {
      this.turn = null;
      this.rejectPending("Turn ended", "agent");
      // Persist before announcing the end so an immediate load_session sees this turn.
      await saveSession(session);
    }
    return end;
  }

  /** Built-in agent loop with the user's API key. */
  private async apiTurn(session: Session, modelText: string, context: PromptContext, localTools: LocalToolName[], signal: AbortSignal) {
    const apiKey = await resolveApiKey(this.config);
    if (!apiKey) throw new Error("No API key configured");
    return runTurn({
      apiKey,
      config: this.config,
      session,
      system: await buildSystem(this.projectId),
      localTools,
      localContext: {
        projectId: this.projectId,
        notify: (text) => this.send({ type: "notice", text }),
        workspaceChanged: () => void this.sendWorkspace().catch(() => {}),
      },
      userText: formatUserMessage(modelText, context),
      signal,
      io: {
        sendText: (delta) => this.send({ type: "text_delta", text: delta }),
        callTool: (name, input) => this.callTool(name, input, "agent"),
      },
    });
  }

  /**
   * The user's own Claude Code, run headless for this one turn. It reaches the
   * canvas through our MCP endpoint with a token that only works for this turn
   * and only routes to this plugin.
   */
  private async claudeCodeTurn(
    session: Session,
    displayText: string,
    modelText: string,
    context: PromptContext,
    localTools: LocalToolName[],
    signal: AbortSignal,
  ) {
    const turnToken = randomBytes(24).toString("base64url");
    const files = await this.claudeRunFiles(turnToken);
    this.hub.bindTurn(turnToken, { connection: this, localTools });
    session.history ??= [];
    session.history.push({ role: "user", text: displayText });
    let prompt = formatUserMessage(modelText, context);
    if (session.preamble && !session.claudeStarted) prompt = `${previousSummary(session.preamble)}\n\n${prompt}`;
    try {
      const r = await runClaudeTurn({
        bin: files.bin,
        cwd: files.cwd,
        mcpConfigPath: files.mcp,
        systemPromptPath: files.system,
        sessionId: session.id,
        resume: !!session.claudeStarted,
        prompt,
        model: this.config.claudeCodeModel,
        signal,
        onText: (delta) => this.send({ type: "text_delta", text: delta }),
      });
      if (r.started) session.claudeStarted = true;
      session.history.push(...r.history);
      if (r.error) this.send({ type: "error", message: r.error });
      return { stopReason: r.stopReason, usage: r.usage };
    } finally {
      this.hub.unbindTurn(turnToken);
      await files.cleanup();
    }
  }

  /** Per-turn files for Claude Code: MCP config (holds the turn token) and the system prompt. Both 0600, removed afterwards. */
  private async claudeRunFiles(turnToken: string | null) {
    const bin = await findClaude();
    if (!bin) throw new Error(claudeCodeProblem({ installed: false, loggedIn: false }));
    const cwd = projectDir(this.projectId);
    await mkdir(cwd, { recursive: true, mode: 0o700 });
    const base = join(HOME, "run", randomUUID());
    const system = `${base}.system.md`;
    await writePrivate(system, await buildClaudeCodeSystem(this.projectId));
    let mcp: string | undefined;
    if (turnToken) {
      mcp = `${base}.mcp.json`;
      await writePrivate(mcp, mcpConfigJson(`http://127.0.0.1:${this.port()}/mcp`, turnToken));
    }
    const cleanup = async () => {
      await Promise.all([system, mcp].filter((f): f is string => !!f).map((f) => rm(f, { force: true })));
    };
    return { bin, cwd, system, mcp, cleanup };
  }

  /** /compact: summarize the session into a new one (the old session is not rewritten). */
  private async compact(sessionId: string | null): Promise<TurnEnd> {
    const old = sessionId ? await loadSession(this.projectId, sessionId) : null;
    const engine = old ? sessionEngine(old) : "api";
    const empty = !old || (engine === "api" ? old.messages.length < 2 : !old.claudeStarted);
    if (!old || empty) {
      this.send({ type: "error", message: "Nothing to compact yet." });
      return endWith("error");
    }
    this.turn = new AbortController();
    try {
      const summaryText = engine === "api" ? await this.apiSummary(old) : await this.claudeCodeSummary(old, this.turn.signal);
      const next: Session = createSession(this.projectId, `${old.title} (continued)`, engine);
      if (engine === "api") {
        next.messages.push({ role: "user", content: previousSummary(summaryText) });
      } else {
        next.preamble = summaryText;
        next.history = [{ role: "assistant", text: `Summary of the previous session:\n\n${summaryText}` }];
      }
      await saveSession(next);
      this.send({ type: "session", session: summary(next) });
      this.send({ type: "history", sessionId: next.id, items: [{ role: "assistant", text: `Summary of the previous session:\n\n${summaryText}` }] });
      this.send({ type: "sessions", items: await listSessions(this.projectId) });
      return endWith("command");
    } catch (err) {
      this.send({ type: "error", message: errorMessage(err) });
      return endWith("error");
    } finally {
      this.turn = null;
    }
  }

  private async apiSummary(old: Session): Promise<string> {
    const apiKey = await resolveApiKey(this.config);
    if (!apiKey) throw new Error("No API key configured");
    return summarizeSession(apiKey, this.config, old.messages);
  }

  /** Ask Claude Code itself (resuming the session, no tools) for the summary. */
  private async claudeCodeSummary(old: Session, signal: AbortSignal): Promise<string> {
    const files = await this.claudeRunFiles(null);
    try {
      const r = await runClaudeTurn({
        bin: files.bin,
        cwd: files.cwd,
        systemPromptPath: files.system,
        sessionId: old.id,
        resume: true,
        prompt: COMPACT_REQUEST,
        model: this.config.claudeCodeModel,
        signal,
        onText: () => {},
      });
      if (r.error) throw new Error(r.error);
      if (!r.text.trim()) throw new Error("Claude Code returned an empty summary.");
      return r.text.trim();
    } finally {
      await files.cleanup();
    }
  }

  // ---------- engine ----------

  private async engineState(force = false) {
    const [claudeCode, apiKey] = await Promise.all([claudeCodeStatus(force), resolveApiKey(this.config)]);
    const hasApiKey = !!apiKey;
    const engine: Engine =
      this.config.engine ?? (hasApiKey ? "api" : claudeCode.installed && claudeCode.loggedIn ? "claude-code" : "api");
    return { engine, hasApiKey, claudeCode };
  }

  private async setEngine(engine: Engine) {
    if (engine !== "api" && engine !== "claude-code") throw new Error("Invalid engine");
    this.config.engine = engine;
    await saveConfig(this.config);
    log(`engine: ${engine}`);
    return this.sendEngine(true);
  }

  private async sendEngine(force: boolean) {
    const { engine, claudeCode } = await this.engineState(force);
    this.send({ type: "engine", engine, claudeCode });
  }

  // ---------- canvas tools ----------

  /** Run a canvas tool in this plugin. Used by the built-in agent and by MCP clients. */
  async callTool(name: ToolName, input: unknown, source: ToolSource): Promise<unknown> {
    const assets = await resolveAssets(name, input);
    const callId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(callId);
        reject(new Error(`Tool ${name} timed out`));
      }, TOOL_TIMEOUT_MS);
      this.pending.set(callId, { resolve, reject, timer, source });
      this.send({ type: "tool_call", callId, name, input, assets, source });
    });
  }

  /** Reject pending tool calls, optionally only those of one source (an agent turn ending must not cancel MCP calls). */
  private rejectPending(reason: string, source?: ToolSource) {
    for (const [id, p] of this.pending) {
      if (source && p.source !== source) continue;
      clearTimeout(p.timer);
      p.reject(new Error(reason));
      this.pending.delete(id);
    }
  }

  notify(text: string) {
    this.send({ type: "notice", text });
  }

  // ---------- workspace (Project panel) ----------

  async sendWorkspace() {
    const [brief, instructions, user, project, skills] = await Promise.all([
      readOptional(join(projectDir(this.projectId), "PROJECT.md")),
      readOptional(join(HOME, "INSTRUCTIONS.md")),
      readMemory("user", this.projectId),
      readMemory("project", this.projectId),
      loadSkills(this.projectId),
    ]);
    const workspace: Workspace = {
      projectId: this.projectId,
      brief: brief ?? "",
      instructions: instructions ?? "",
      memory: { user, project },
      skills: skills.map(({ name, description, source }) => ({ name, description, source })),
      paths: { home: HOME, project: projectDir(this.projectId) },
    };
    this.send({ type: "workspace", workspace });
  }
}

const summary = (s: Session) => ({ id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt, engine: sessionEngine(s) });
const previousSummary = (text: string) =>
  `<previous_session_summary>\n${text}\n</previous_session_summary>\n\nThis session continues the work summarized above.`;

const ENGINE_LABEL: Record<Engine, string> = { api: "your API key", "claude-code": "Claude Code" };

/** Why the claude-code engine can't run right now, or "" if it can. */
function claudeCodeProblem(s: ClaudeCodeStatus): string {
  if (!s.installed) return "Claude Code is not installed. Install it (https://claude.com/claude-code), sign in, then press Check again.";
  if (!s.loggedIn) return s.error ?? "Claude Code is not signed in. Run `claude` in a terminal and use /login, then press Check again.";
  return "";
}
const clipDoc = (text: string) => (text.trim() ? text.trim().slice(0, MAX_DOC_CHARS) + "\n" : "");

function checkScope(scope: MemoryScope): MemoryScope {
  if (scope !== "user" && scope !== "project") throw new Error("Invalid memory scope");
  return scope;
}

/** Error text for the UI. Never includes request headers, so the key cannot leak. */
function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status ?? ""}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

export function log(message: string) {
  console.log(`[9design ${new Date().toLocaleTimeString()}] ${message}`);
}
