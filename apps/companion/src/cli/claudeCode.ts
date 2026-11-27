import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import type { ClaudeCodeStatus, HistoryItem, Usage } from "@9design/shared";

/**
 * "claude-code" engine: chats in the plugin are answered by the user's own,
 * unmodified Claude Code CLI, run headless (`claude -p`) on their machine and
 * signed in with their own Claude plan.
 *
 * Boundaries (see AGENTS.md, "Claude subscriptions"):
 * - We never read, copy or handle Claude Code's credentials. Claude Code
 *   authenticates itself; we only run `claude auth status` to show whether
 *   the user is signed in, and keep no account details from it.
 * - The child gets no built-in tools (`--tools ""`), only the 9design MCP
 *   server (`--strict-mcp-config`), and `dontAsk` permissions with only
 *   `mcp__9design` allowed. It cannot run shell commands or touch files.
 */

export const MCP_SERVER_NAME = "9design";
const MCP_PREFIX = `mcp__${MCP_SERVER_NAME}__`;
const STATUS_TTL_MS = 60_000;
const PROBE_TIMEOUT_MS = 10_000;

/** Where `claude` usually lives. launchd agents get a minimal PATH, so look beyond it. */
function candidates(): string[] {
  const fromEnv = process.env.NINEDESIGN_CLAUDE_BIN;
  if (fromEnv) return [fromEnv];
  const exe = process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  const dirs = [
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean),
    join(homedir(), ".local", "bin"),
    join(homedir(), ".claude", "local"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  return dirs.flatMap((d) => exe.map((e) => join(d, e)));
}

export async function findClaude(): Promise<string | undefined> {
  for (const path of candidates()) {
    try {
      await access(path, constants.X_OK);
      return path;
    } catch {
      // keep looking
    }
  }
  return undefined;
}

function run(bin: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: PROBE_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr) }),
    );
  });
}

let cached: { at: number; status: ClaudeCodeStatus } | null = null;

/** Is Claude Code installed and signed in? Cached for a minute; `force` re-checks. */
export async function claudeCodeStatus(force = false): Promise<ClaudeCodeStatus> {
  if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.status;
  const status = await probe();
  cached = { at: Date.now(), status };
  return status;
}

async function probe(): Promise<ClaudeCodeStatus> {
  const bin = await findClaude();
  if (!bin) return { installed: false, loggedIn: false };
  const version = await run(bin, ["--version"]);
  if (!version.ok) return { installed: false, loggedIn: false, error: `\`claude --version\` failed: ${clip(version.stderr)}` };
  const status: ClaudeCodeStatus = { installed: true, version: version.stdout.trim().split(/\s+/)[0], loggedIn: false };
  const auth = await run(bin, ["auth", "status", "--json"]);
  try {
    // Only these three fields are kept. Email, org and ids are dropped on purpose.
    const j = JSON.parse(auth.stdout) as { loggedIn?: boolean; authMethod?: string; subscriptionType?: string };
    status.loggedIn = j.loggedIn === true;
    if (typeof j.authMethod === "string") status.authMethod = j.authMethod;
    if (typeof j.subscriptionType === "string") status.plan = j.subscriptionType;
  } catch {
    status.error = "Could not read `claude auth status`. Update Claude Code (`claude update`).";
  }
  return status;
}

// ---------- one turn ----------

export interface ClaudeTurnOptions {
  bin: string;
  /** Working directory. Claude Code stores sessions per cwd, so keep it stable per project. */
  cwd: string;
  /** JSON file with the 9design MCP server (url + per-turn bearer token). Omit for a tool-less turn. */
  mcpConfigPath?: string;
  systemPromptPath: string;
  /** Claude Code session id: created with --session-id, continued with --resume. */
  sessionId: string;
  resume: boolean;
  prompt: string;
  model?: string;
  signal: AbortSignal;
  onText: (delta: string) => void;
}

export interface ClaudeTurnResult {
  stopReason: string;
  usage: Usage;
  /** Final assistant text of the turn. */
  text: string;
  /** Assistant text and tool calls in order, for the session's display history. */
  history: HistoryItem[];
  /** True once Claude Code reported the session as started (safe to --resume later). */
  started: boolean;
  error?: string;
}

export function claudeArgs(o: Omit<ClaudeTurnOptions, "bin" | "cwd" | "prompt" | "signal" | "onText">): string[] {
  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools", "",
    "--strict-mcp-config",
    "--permission-mode", "dontAsk",
    "--system-prompt-file", o.systemPromptPath,
  ];
  if (o.mcpConfigPath) args.push("--mcp-config", o.mcpConfigPath, "--allowedTools", `mcp__${MCP_SERVER_NAME}`);
  if (o.model) args.push("--model", o.model);
  args.push(o.resume ? "--resume" : "--session-id", o.sessionId);
  return args;
}

export function runClaudeTurn(o: ClaudeTurnOptions): Promise<ClaudeTurnResult> {
  return new Promise((resolve) => {
    const child = spawn(o.bin, claudeArgs(o), { cwd: o.cwd, stdio: ["pipe", "pipe", "pipe"], env: childEnv() });
    const result: ClaudeTurnResult = { stopReason: "error", usage: zero(), text: "", history: [], started: false };
    let gotResult = false;
    let stderr = "";
    let aborted = false;

    const onAbort = () => {
      aborted = true;
      child.kill("SIGTERM");
    };
    if (o.signal.aborted) onAbort();
    o.signal.addEventListener("abort", onAbort, { once: true });

    child.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-4000);
    });
    child.on("error", (err) => {
      result.error = `Could not start Claude Code: ${err.message}`;
    });

    createInterface({ input: child.stdout }).on("line", (line) => {
      let ev: StreamLine;
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      handleLine(ev, o, result);
      if (ev.type === "result") gotResult = true;
    });

    child.on("close", (code) => {
      o.signal.removeEventListener("abort", onAbort);
      if (aborted) {
        result.stopReason = "aborted";
        delete result.error;
      } else if (!gotResult && !result.error) {
        result.error = `Claude Code exited (code ${code}) without a result${stderr.trim() ? `: ${clip(stderr)}` : ""}`;
      }
      resolve(result);
    });

    // One user message per process; closing stdin lets Claude Code exit after the turn.
    child.stdin.on("error", () => {}); // the child may exit before reading (e.g. bad flags)
    child.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: o.prompt }] } }) + "\n");
  });
}

interface StreamLine {
  type?: string;
  subtype?: string;
  session_id?: string;
  /** Set on events from subagents; we only show the main agent. */
  parent_tool_use_id?: string | null;
  event?: { type?: string; delta?: { type?: string; text?: string } };
  message?: { content?: { type: string; text?: string; name?: string }[] };
  is_error?: boolean;
  result?: string;
  stop_reason?: string;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
}

function handleLine(ev: StreamLine, o: ClaudeTurnOptions, r: ClaudeTurnResult) {
  if (ev.parent_tool_use_id) return;
  switch (ev.type) {
    case "system":
      if (ev.subtype === "init") r.started = true;
      return;
    case "stream_event":
      if (ev.event?.type === "content_block_delta" && ev.event.delta?.type === "text_delta" && ev.event.delta.text) {
        o.onText(ev.event.delta.text);
      }
      return;
    case "assistant":
      // Complete blocks (live text already arrived as deltas); used for the display history.
      for (const block of ev.message?.content ?? []) {
        if (block.type === "text" && block.text?.trim()) r.history.push({ role: "assistant", text: block.text });
        else if (block.type === "tool_use" && block.name) r.history.push({ role: "tool", name: toolName(block.name) });
      }
      return;
    case "result": {
      const u = ev.usage ?? {};
      r.usage = {
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      };
      r.text = typeof ev.result === "string" ? ev.result : "";
      if (ev.is_error) {
        r.stopReason = "error";
        r.error = claudeError(ev);
      } else if (ev.subtype === "error_max_turns") {
        r.stopReason = "max_steps";
      } else {
        r.stopReason = ev.stop_reason === "refusal" ? "refusal" : "end_turn";
      }
      return;
    }
  }
}

function claudeError(ev: StreamLine): string {
  const text = (ev.result ?? "").trim();
  if (/log ?in|logged in|authenticat/i.test(text)) return `Claude Code is not signed in. Run \`claude\` in a terminal and use /login. (${clip(text)})`;
  return `Claude Code: ${clip(text) || ev.subtype || "error"}`;
}

/** "mcp__9design__render" → "render" */
export const toolName = (name: string) => (name.startsWith(MCP_PREFIX) ? name.slice(MCP_PREFIX.length) : name);

/** MCP config handed to the child. The token only lives for one turn. */
export const mcpConfigJson = (url: string, token: string) =>
  JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } });

/**
 * The user's environment, minus the API key the companion may hold: this
 * engine is meant to run on the user's Claude plan, and our key must not leak
 * into another process.
 */
function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  return env;
}

const zero = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
const clip = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 300);
