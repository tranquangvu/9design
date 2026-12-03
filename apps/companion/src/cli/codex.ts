import { zeroUsage } from "../tools";
import {
  DEFAULT_MODEL,
  childEnv,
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
 * OpenAI Codex CLI (`codex exec --json`), signed in with the user's ChatGPT
 * plan (or their own key configured in Codex).
 *
 * - `--ignore-user-config`: none of the user's own MCP servers or settings load (auth still does).
 * - No shell (`features.shell_tool=false`), no image viewer, no web search,
 *   read-only sandbox, approval policy `never`. `apply_patch` cannot be turned
 *   off, but the read-only sandbox blocks writes.
 * - Our MCP server is the only one, with every tool pre-approved; the bearer
 *   token reaches Codex through an env var, never argv.
 * - 9design's prompt goes in as developer instructions (Codex keeps its own
 *   base instructions, which its models are tuned for).
 * - `codex exec --json` emits whole messages (no token deltas).
 */

const LABEL = "Codex";
const LOGIN_HINT = "Run `codex login` in a terminal.";
/** MCP server alias in Codex config (no leading digit). */
const SERVER = "ninedesign";
const TOKEN_ENV = "NINEDESIGN_MCP_TOKEN";

/** TOML basic string (JSON string escapes are valid TOML). */
const toml = (s: string) => JSON.stringify(s);

export function codexArgs(p: Pick<CliTurnParams, "systemPrompt" | "mcp" | "model" | "resumeId" | "effort">): string[] {
  const c = (kv: string) => ["-c", kv];
  const args = [
    "exec",
    "--json",
    "--ignore-user-config",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    ...c(`approval_policy="never"`),
    ...c("features.shell_tool=false"),
    ...c("features.view_image=false"),
    ...c(`web_search="disabled"`),
    ...c(`developer_instructions=${toml(p.systemPrompt)}`),
  ];
  if (p.mcp) {
    args.push(
      ...c(`mcp_servers.${SERVER}.url=${toml(p.mcp.url)}`),
      ...c(`mcp_servers.${SERVER}.bearer_token_env_var="${TOKEN_ENV}"`),
      ...c(`mcp_servers.${SERVER}.required=true`),
      ...c(`mcp_servers.${SERVER}.default_tools_approval_mode="approve"`),
    );
  }
  if (p.model) args.push("-m", p.model);
  if (p.effort) args.push(...c(`model_reasoning_effort="${p.effort}"`));
  // Flags go before the subcommand; "-" reads the prompt from stdin.
  if (p.resumeId) args.push("resume", p.resumeId);
  args.push("-");
  return args;
}

interface CodexEvent {
  type?: string;
  thread_id?: string;
  item?: { type?: string; text?: string; status?: string };
  usage?: {
    input_tokens?: number;
    cached_input_tokens?: number;
    cache_write_input_tokens?: number;
    output_tokens?: number;
  };
  error?: { message?: string };
  message?: string;
}

async function run(bin: string, p: CliTurnParams): Promise<CliTurnResult> {
  const result: CliTurnResult = { stopReason: "error", usage: zeroUsage() };
  let wroteText = false;
  let completed = false;
  const errors: string[] = [];

  const exit = await spawnJsonl(bin, codexArgs(p), {
    cwd: p.cwd,
    env: childEnv(p.mcp ? { [TOKEN_ENV]: p.mcp.token } : {}),
    stdin: p.prompt,
    signal: p.signal,
    onLine(value) {
      const ev = value as CodexEvent;
      switch (ev.type) {
        case "thread.started":
          if (ev.thread_id) result.sessionId = ev.thread_id;
          break;
        case "item.completed":
          if (ev.item?.type === "agent_message" && ev.item.text) {
            p.onText((wroteText ? "\n\n" : "") + ev.item.text);
            wroteText = true;
          }
          break;
        case "turn.completed": {
          completed = true;
          const u = ev.usage ?? {};
          const cached = u.cached_input_tokens ?? 0;
          result.usage = {
            inputTokens: Math.max(0, (u.input_tokens ?? 0) - cached),
            cacheReadTokens: cached,
            cacheWriteTokens: u.cache_write_input_tokens ?? 0,
            outputTokens: u.output_tokens ?? 0,
          };
          result.stopReason = "end_turn";
          break;
        }
        case "turn.failed":
          if (ev.error?.message) errors.push(ev.error.message);
          break;
        case "error":
          if (ev.message) errors.push(ev.message);
          break;
      }
    },
  });

  if (exit.aborted) return { ...result, stopReason: "aborted" };
  if (exit.spawnError) result.error = `Could not start ${LABEL}: ${exit.spawnError}`;
  else if (!completed) {
    const text = errors.join(" ") || exit.stderr;
    result.error =
      loginError(LABEL, LOGIN_HINT, text) ??
      (errors.length ? `${LABEL}: ${clip(errors.join(" "))}` : noResultError(LABEL, exit.code, exit.stderr));
  }
  return result;
}

async function probe(bin: string) {
  const status = await probeVersion(bin);
  if (!status.installed) return status;
  // Prints to stderr: "Logged in using ChatGPT" / "API key configured - …" (exit 0) or "Not logged in" (exit 1).
  const login = await runQuiet(bin, ["login", "status"]);
  const text = `${login.stdout}\n${login.stderr}`;
  status.loggedIn = login.ok && /logged in|configured/i.test(text) && !/not logged in/i.test(text);
  if (status.loggedIn)
    status.authMethod = /chatgpt/i.test(text) ? "chatgpt" : /api key/i.test(text) ? "api-key" : "other";
  if (status.authMethod === "chatgpt") status.plan = "ChatGPT";
  return status;
}

export const codex: CliDriver = {
  id: "codex",
  label: LABEL,
  binNames: process.platform === "win32" ? ["codex.cmd", "codex.exe", "codex"] : ["codex"],
  binEnv: "NINEDESIGN_CODEX_BIN",
  installHint: "Install Codex: npm install -g @openai/codex",
  loginHint: LOGIN_HINT,
  models: [DEFAULT_MODEL],
  probe,
  run,
};
