import { randomUUID, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { WebSocket, WebSocketServer } from "ws";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type PromptContext,
  type ServerMessage,
  type ToolName,
} from "@9design/shared";
import { resolveApiKey, saveConfig, type Config } from "./config";
import { runTurn, validateApiKey } from "./agent";
import { buildSystem, formatUserMessage } from "./prompt";
import {
  createSession,
  isSafeId,
  listSessions,
  loadSession,
  saveSession,
  toHistory,
  type Session,
} from "./sessions";

const AUTH_TIMEOUT_MS = 10_000;
const TOOL_TIMEOUT_MS = 120_000;
const MAX_PAYLOAD = 32 * 1024 * 1024; // screenshots come back through here

/**
 * Figma plugin iframes have an opaque ("null") origin. Real websites send their
 * own origin, so rejecting those blocks drive-by connections from browser tabs.
 * The pairing token is still the actual security boundary.
 */
const ALLOWED_ORIGINS = new Set([undefined, "null", "https://www.figma.com", "https://figma.com"]);

export function startServer(config: Config): WebSocketServer {
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: config.port,
    maxPayload: MAX_PAYLOAD,
    verifyClient: ({ origin }: { origin?: string }) => ALLOWED_ORIGINS.has(origin),
  });
  wss.on("connection", (ws) => new Connection(ws, config));
  return wss;
}

class Connection {
  private authed = false;
  private projectId = "";
  private session: Session | null = null;
  private turn: AbortController | null = null;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

  constructor(
    private ws: WebSocket,
    private config: Config,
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
      this.rejectPending("Plugin disconnected");
    });
  }

  private send(msg: ServerMessage) {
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
        return this.prompt(msg.sessionId, msg.text, msg.context);
      case "tool_result": {
        const p = this.pending.get(msg.callId);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(msg.callId);
        return msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
      }
      case "abort":
        this.turn?.abort();
        return this.rejectPending("Aborted by the user");
      case "list_sessions":
        return this.send({ type: "sessions", items: await listSessions(this.projectId) });
      case "load_session": {
        const s = await loadSession(this.projectId, msg.sessionId);
        if (!s) return this.send({ type: "error", message: "Session not found" });
        this.session = s;
        this.send({ type: "session", session: summary(s) });
        return this.send({ type: "history", sessionId: s.id, items: toHistory(s.messages) });
      }
    }
  }

  private hello(token: string, projectId: string, protocol: number) {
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
    this.send({ type: "hello_ok", hasApiKey: !!resolveApiKey(this.config), model: this.config.model, protocol: PROTOCOL_VERSION });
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
    this.config.apiKey = trimmed;
    await saveConfig(this.config);
    this.send({ type: "api_key_saved" });
    log("API key saved");
  }

  private async prompt(sessionId: string | null, text: string, context: PromptContext) {
    if (this.turn) return this.send({ type: "error", message: "A turn is already running" });
    const apiKey = resolveApiKey(this.config);
    if (!apiKey) return this.send({ type: "error", message: "No API key configured" });

    let session = sessionId ? await loadSession(this.projectId, sessionId) : null;
    if (!session) session = createSession(this.projectId, text);
    this.session = session;
    this.send({ type: "session", session: summary(session) });

    const turn = new AbortController();
    this.turn = turn;
    let end: ServerMessage = { type: "turn_end", stopReason: "error", usage: zeroUsage() };
    try {
      const result = await runTurn({
        apiKey,
        config: this.config,
        session,
        system: await buildSystem(this.projectId),
        userText: formatUserMessage(text, context),
        signal: turn.signal,
        io: {
          sendText: (delta) => this.send({ type: "text_delta", text: delta }),
          callTool: (name, input) => this.callTool(name, input),
        },
      });
      if (result.stopReason === "refusal") {
        this.send({ type: "error", message: "The model declined this request." });
      } else if (result.stopReason === "max_steps") {
        this.send({ type: "error", message: "Stopped after the maximum number of steps." });
      }
      end = { type: "turn_end", stopReason: result.stopReason, usage: result.usage };
      log(`turn ${result.stopReason}: in ${result.usage.inputTokens}, cached ${result.usage.cacheReadTokens}, out ${result.usage.outputTokens}`);
    } catch (err) {
      this.send({ type: "error", message: errorMessage(err) });
    } finally {
      this.turn = null;
      this.rejectPending("Turn ended");
      // Persist before announcing the end so an immediate load_session sees this turn.
      await saveSession(session);
    }
    this.send(end);
  }

  private callTool(name: ToolName, input: unknown): Promise<unknown> {
    const callId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(callId);
        reject(new Error(`Tool ${name} timed out`));
      }, TOOL_TIMEOUT_MS);
      this.pending.set(callId, { resolve, reject, timer });
      this.send({ type: "tool_call", callId, name, input });
    });
  }

  private rejectPending(reason: string) {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
      this.pending.delete(id);
    }
  }
}

const summary = (s: Session) => ({ id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt });
const zeroUsage = () => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

/** Error text for the UI. Never includes request headers, so the key cannot leak. */
function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status ?? ""}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

export function log(message: string) {
  console.log(`[9design ${new Date().toLocaleTimeString()}] ${message}`);
}
