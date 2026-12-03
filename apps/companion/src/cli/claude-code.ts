import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { writePrivate } from "../config";
import { CLAUDE_CODE_MODELS } from "../providers/claude-models";
import { zeroUsage } from "../tools";
import {
  DEFAULT_MODEL,
  MCP_SERVER_NAME,
  clip,
  loginError,
  noResultError,
  probeVersion,
  runQuiet,
  spawnJsonl,
  type CliDriver,
  type CliTurnParams,
  type CliTurnResult,
} from "./common";

/**
 * Claude Code (`claude -p`, stream-json in and out), signed in with the user's
 * Claude plan.
 *
 * - No built-in tools (`--tools ""`), only our MCP server (`--strict-mcp-config`),
 *   `dontAsk` permissions with only `mcp__9design` allowed.
 * - 9design's system prompt replaces Claude Code's coding prompt (`--system-prompt-file`).
 * - Sessions: we pick the id on the first turn (`--session-id`) and `--resume` it later.
 */

const LABEL = "Claude Code";
const LOGIN_HINT = "Run `claude` in a terminal and use /login.";

export function claudeArgs(o: {
  systemPromptPath: string;
  mcpConfigPath?: string;
  model?: string;
  sessionId: string;
  resume: boolean;
}): string[] {
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools",
    "",
    "--strict-mcp-config",
    "--permission-mode",
    "dontAsk",
    "--system-prompt-file",
    o.systemPromptPath,
  ];
  if (o.mcpConfigPath) args.push("--mcp-config", o.mcpConfigPath, "--allowedTools", `mcp__${MCP_SERVER_NAME}`);
  if (o.model) args.push("--model", o.model);
  args.push(o.resume ? "--resume" : "--session-id", o.sessionId);
  return args;
}

interface StreamLine {
  type?: string;
  subtype?: string;
  /** Set on events from subagents; we only show the main agent. */
  parent_tool_use_id?: string | null;
  event?: { type?: string; delta?: { type?: string; text?: string } } & Record<string, unknown>;
  is_error?: boolean;
  result?: string;
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
}

export interface ClaudeLineState {
  result: CliTurnResult;
  /** Claude Code started the session (system init). */
  started: boolean;
  gotResult: boolean;
}

/** One stream-json line of a turn: text and stream events out, usage and outcome into state. */
export function claudeLine(
  value: unknown,
  state: ClaudeLineState,
  p: { onText(delta: string): void; onStreamEvent?(event: unknown): void },
) {
  const ev = value as StreamLine;
  if (ev.parent_tool_use_id) return;
  if (ev.type === "stream_event") p.onStreamEvent?.(ev.event);
  if (ev.type === "system" && ev.subtype === "init") state.started = true;
  else if (
    ev.type === "stream_event" &&
    ev.event?.type === "content_block_delta" &&
    ev.event.delta?.type === "text_delta" &&
    ev.event.delta.text
  ) {
    p.onText(ev.event.delta.text);
  } else if (ev.type === "result") {
    state.gotResult = true;
    const { result } = state;
    const u = ev.usage ?? {};
    result.usage = {
      inputTokens: u.input_tokens ?? 0,
      outputTokens: u.output_tokens ?? 0,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
    };
    if (ev.is_error) {
      const text = (ev.result ?? "").trim();
      result.error = loginError(LABEL, LOGIN_HINT, text) ?? `${LABEL}: ${clip(text) || ev.subtype || "error"}`;
    } else if (ev.subtype === "error_max_turns") result.stopReason = "max_steps";
    else result.stopReason = ev.stop_reason === "refusal" ? "refusal" : "end_turn";
  }
}

async function run(bin: string, p: CliTurnParams): Promise<CliTurnResult> {
  const systemPromptPath = join(p.runDir, "system.md");
  await writePrivate(systemPromptPath, p.systemPrompt);
  let mcpConfigPath: string | undefined;
  if (p.mcp) {
    mcpConfigPath = join(p.runDir, "mcp.json");
    await writePrivate(
      mcpConfigPath,
      JSON.stringify({
        mcpServers: {
          [MCP_SERVER_NAME]: { type: "http", url: p.mcp.url, headers: { Authorization: `Bearer ${p.mcp.token}` } },
        },
      }),
    );
  }
  const sessionId = p.resumeId ?? randomUUID();
  const state: ClaudeLineState = {
    result: { stopReason: "error", usage: zeroUsage() },
    started: false,
    gotResult: false,
  };
  const { result } = state;

  const exit = await spawnJsonl(
    bin,
    claudeArgs({ systemPromptPath, mcpConfigPath, model: p.model, sessionId, resume: !!p.resumeId }),
    {
      cwd: p.cwd,
      signal: p.signal,
      // One user message per process; closing stdin lets Claude Code exit after the turn.
      stdin:
        JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: p.prompt }] } }) + "\n",
      onLine: (value) => claudeLine(value, state, p),
    },
  );

  if (state.started) result.sessionId = sessionId;
  if (exit.aborted) return { ...result, stopReason: "aborted", error: undefined };
  if (exit.spawnError) result.error = `Could not start ${LABEL}: ${exit.spawnError}`;
  else if (!state.gotResult && !result.error) result.error = noResultError(LABEL, exit.code, exit.stderr);
  return result;
}

async function probe(bin: string) {
  const status = await probeVersion(bin);
  if (!status.installed) return status;
  const auth = await runQuiet(bin, ["auth", "status", "--json"]);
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

export const claudeCode: CliDriver = {
  id: "claude-code",
  label: LABEL,
  binNames: process.platform === "win32" ? ["claude.cmd", "claude.exe", "claude"] : ["claude"],
  binEnv: "NINEDESIGN_CLAUDE_BIN",
  installHint: "Install Claude Code: claude.com/claude-code",
  loginHint: LOGIN_HINT,
  models: [
    DEFAULT_MODEL,
    // Aliases: Claude Code moves each to the newest model of its line, so new models need no update here.
    // With an Anthropic key, the catalog adds the exact models the API lists.
    ...CLAUDE_CODE_MODELS,
  ],
  probe,
  run,
};
