import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { HOME, writePrivate } from "../config";
import { zeroUsage } from "../tools";
import { claudeArgs, claudeLine, type ClaudeLineState } from "./claude-code";
import { MCP_SERVER_NAME, childEnv, noResultError, type CliTurnResult } from "./common";
import { launchSpec } from "./launcher";

/**
 * A Claude Code process kept alive between the turns of one chat (`claude -p` in stream-json
 * mode reads one user message per line and answers each with a `result`). Starting Claude Code,
 * connecting it to our MCP server and loading the session costs seconds on every prompt; a warm
 * process skips that. Same binary, same public flags as a one-shot run (AGENTS.md, "Subscription
 * CLIs").
 *
 * - The MCP token belongs to the process but only works while one of its turns runs: the caller
 *   binds it at turn start and unbinds it at turn end (`ToolHub.bindTurn`).
 * - Its private run directory (system prompt, MCP config) lives as long as the process.
 * - A different system prompt, model or project starts a new process (resuming the session).
 * - Idle processes exit after a while; abort kills the process (the next turn resumes).
 */

/** How long a warm process waits for the next prompt. */
const IDLE_MS = 10 * 60_000;
/** Warm processes at most (one per open chat); the oldest idle one goes first. */
const MAX_PROCESSES = 3;

export interface ClaudeProcessSpec {
  bin: string;
  cwd: string;
  systemPrompt: string;
  mcpUrl?: string;
  model?: string;
  /** Claude Code's session to resume; undefined starts a new one. */
  resumeId?: string;
}

export interface ClaudeTurnHandlers {
  signal: AbortSignal;
  onText(delta: string): void;
  onStreamEvent?(event: unknown): void;
}

export const keepAliveEnabled = () => process.env.NINEDESIGN_CLI_KEEPALIVE !== "off";

const fingerprint = (s: ClaudeProcessSpec) =>
  createHash("sha256")
    .update(JSON.stringify([s.bin, s.cwd, s.systemPrompt, s.mcpUrl ?? "", s.model ?? ""]))
    .digest("hex");

export class ClaudeProcess {
  readonly token = randomBytes(24).toString("base64url");
  readonly sessionId: string;
  readonly fingerprint: string;
  lastUsed = Date.now();
  private child?: ChildProcessWithoutNullStreams;
  private runDir = join(HOME, "run", randomUUID());
  private stderr = "";
  private exited = false;
  /** Claude Code confirmed the session (init): only then may later turns resume it. */
  private confirmed: boolean;
  private idle?: NodeJS.Timeout;
  private current?: {
    state: ClaudeLineState;
    handlers: ClaudeTurnHandlers;
    done(r: CliTurnResult): void;
  };

  constructor(
    private spec: ClaudeProcessSpec,
    private onExit: (p: ClaudeProcess) => void,
  ) {
    this.sessionId = spec.resumeId ?? randomUUID();
    this.confirmed = !!spec.resumeId;
    this.fingerprint = fingerprint(spec);
  }

  get busy() {
    return !!this.current;
  }

  get alive() {
    return !this.exited;
  }

  /** Writes the private files and starts Claude Code; it waits on stdin for the first prompt. */
  async start() {
    await mkdir(this.runDir, { recursive: true, mode: 0o700 });
    const systemPromptPath = join(this.runDir, "system.md");
    await writePrivate(systemPromptPath, this.spec.systemPrompt);
    let mcpConfigPath: string | undefined;
    if (this.spec.mcpUrl) {
      mcpConfigPath = join(this.runDir, "mcp.json");
      await writePrivate(
        mcpConfigPath,
        JSON.stringify({
          mcpServers: {
            [MCP_SERVER_NAME]: {
              type: "http",
              url: this.spec.mcpUrl,
              headers: { Authorization: `Bearer ${this.token}` },
            },
          },
        }),
      );
    }
    const args = claudeArgs({
      systemPromptPath,
      mcpConfigPath,
      model: this.spec.model,
      sessionId: this.sessionId,
      resume: !!this.spec.resumeId,
    });
    const { file, prefix } = await launchSpec(this.spec.bin);
    const child = spawn(file, [...prefix, ...args], {
      cwd: this.spec.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: childEnv(),
    });
    this.child = child;
    child.stderr.on("data", (d: Buffer) => {
      this.stderr = (this.stderr + d.toString()).slice(-4000);
    });
    child.stdin.on("error", () => {}); // it may exit before reading
    child.on("error", (err) => {
      this.stderr += `\n${err.message}`;
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (!line.startsWith("{") || !this.current) return;
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        return;
      }
      const turn = this.current;
      claudeLine(value, turn.state, turn.handlers);
      if (turn.state.started) this.confirmed = true;
      if (turn.state.gotResult) this.finish(turn.state.result);
    });
    child.on("close", (code) => {
      this.exited = true;
      clearTimeout(this.idle);
      const turn = this.current;
      if (turn) {
        const r = turn.state.result;
        if (turn.handlers.signal.aborted) this.finish({ ...r, stopReason: "aborted", error: undefined });
        else this.finish({ ...r, error: r.error ?? noResultError("Claude Code", code, this.stderr) });
      }
      void rm(this.runDir, { recursive: true, force: true });
      this.onExit(this);
    });
  }

  /** One prompt on the warm process. Resolves on its `result`, or when the process dies. */
  turn(prompt: string, handlers: ClaudeTurnHandlers): Promise<CliTurnResult> {
    if (this.current) throw new Error("Claude Code is still answering the previous prompt.");
    clearTimeout(this.idle);
    this.lastUsed = Date.now();
    return new Promise((resolve) => {
      const state: ClaudeLineState = {
        result: { stopReason: "error", usage: zeroUsage() },
        started: false,
        gotResult: false,
      };
      const onAbort = () => this.kill();
      handlers.signal.addEventListener("abort", onAbort, { once: true });
      this.current = {
        state,
        handlers,
        done: (r) => {
          handlers.signal.removeEventListener("abort", onAbort);
          resolve(this.confirmed ? { ...r, sessionId: this.sessionId } : r);
        },
      };
      if (handlers.signal.aborted) return this.kill();
      if (this.exited) return this.finish({ ...state.result, error: noResultError("Claude Code", null, this.stderr) });
      this.child!.stdin.write(
        JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: prompt }] } }) + "\n",
      );
    });
  }

  private finish(r: CliTurnResult) {
    const turn = this.current;
    if (!turn) return;
    this.current = undefined;
    this.lastUsed = Date.now();
    turn.done(r);
    if (!this.exited) this.idle = setTimeout(() => this.close(), IDLE_MS).unref();
  }

  /** Lets an idle process exit on its own (end of input), killing it if it lingers. */
  close() {
    if (this.exited || !this.child) return;
    this.child.stdin.end();
    setTimeout(() => this.kill(), 5_000).unref();
  }

  kill() {
    if (!this.exited) this.child?.kill("SIGTERM");
  }
}

/** Warm Claude Code processes, by the session they hold. */
export class ClaudeProcessPool {
  private bySession = new Map<string, ClaudeProcess>();

  /**
   * The warm process for this session when it still fits the spec, else a fresh one (resuming
   * the session). The returned process is started and idle.
   */
  async acquire(spec: ClaudeProcessSpec): Promise<ClaudeProcess> {
    const known = spec.resumeId ? this.bySession.get(spec.resumeId) : undefined;
    if (known?.alive && !known.busy && known.fingerprint === fingerprint(spec)) return known;
    if (known) {
      this.bySession.delete(known.sessionId);
      if (!known.busy) known.close();
    }
    this.evict();
    const proc = new ClaudeProcess(spec, (p) => {
      if (this.bySession.get(p.sessionId) === p) this.bySession.delete(p.sessionId);
    });
    this.bySession.set(proc.sessionId, proc);
    await proc.start();
    return proc;
  }

  /** Makes room: closes the least recently used idle processes beyond the limit. */
  private evict() {
    const idle = [...this.bySession.values()].filter((p) => !p.busy).sort((a, b) => a.lastUsed - b.lastUsed);
    while (this.bySession.size >= MAX_PROCESSES && idle.length) {
      const p = idle.shift()!;
      this.bySession.delete(p.sessionId);
      p.close();
    }
  }

  get size() {
    return this.bySession.size;
  }

  /** Companion shutdown. */
  closeAll() {
    for (const p of this.bySession.values()) p.kill();
    this.bySession.clear();
  }
}

export const claudeProcesses = new ClaudeProcessPool();
process.once("exit", () => claudeProcesses.closeAll());
