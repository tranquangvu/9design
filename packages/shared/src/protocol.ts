import type { AssetMap } from "./constants";

/**
 * WebSocket protocol between the Figma plugin UI and the local companion.
 * Plugin = client, companion = server on ws://localhost:<port>.
 */

export const DEFAULT_PORT = 7777;
export const PROTOCOL_VERSION = 4;

/**
 * Who runs the model for chats in the plugin:
 *  - "api": the companion's own agent loop with the user's Anthropic API key
 *  - "claude-code": the user's own Claude Code CLI (signed in with their Claude plan), run headless by the companion
 */
export type Engine = "api" | "claude-code";

/** Local Claude Code install as seen by the companion. Never includes account details. */
export interface ClaudeCodeStatus {
  installed: boolean;
  version?: string;
  loggedIn: boolean;
  /** e.g. "claude.ai" or "console" */
  authMethod?: string;
  /** e.g. "pro", "max" */
  plan?: string;
  error?: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  engine?: Engine;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export type MemoryScope = "user" | "project";
export type ToolSource = "agent" | "mcp";

/** Claude Code command that registers the companion's MCP endpoint (user scope, all directories). */
export const claudeMcpAddCommand = (mcpUrl: string, token: string) =>
  `claude mcp add --transport http --scope user 9design ${mcpUrl} --header "Authorization: Bearer ${token}"`;

export interface SkillSummary {
  name: string;
  description: string;
  source: "builtin" | "user" | "project";
}

/** Everything the "Project" panel shows: the Claude Code-style per-project files. */
export interface Workspace {
  projectId: string;
  brief: string;
  instructions: string;
  memory: Record<MemoryScope, string[]>;
  skills: SkillSummary[];
  paths: { home: string; project: string };
}

export interface PromptContext {
  fileName: string;
  pageName: string;
  selection: { id: string; name: string; type: string }[];
}

// ---------- plugin -> companion ----------
export type ClientMessage =
  | { type: "hello"; token: string; projectId: string; protocol: number }
  | { type: "set_api_key"; key: string }
  /** Text starting with "/" is a command: /init, /compact, /remember <text>. */
  | { type: "prompt"; sessionId: string | null; text: string; context: PromptContext }
  | { type: "tool_result"; callId: string; ok: true; result: unknown }
  | { type: "tool_result"; callId: string; ok: false; error: string }
  | { type: "abort" }
  | { type: "list_sessions" }
  | { type: "load_session"; sessionId: string }
  | { type: "get_workspace" }
  | { type: "save_brief"; text: string }
  | { type: "save_instructions"; text: string }
  | { type: "delete_memory"; scope: MemoryScope; index: number }
  /** The user is working in this file (selection/page changed). Routes MCP tool calls here. */
  | { type: "focus"; context: PromptContext }
  /** Choose who runs chats in the plugin. Replies `engine`. */
  | { type: "set_engine"; engine: Engine }
  /** Re-check the local Claude Code install and sign-in. Replies `engine`. */
  | { type: "check_claude_code" };

// ---------- companion -> plugin ----------
export type ServerMessage =
  /** mcpUrl: Streamable HTTP endpoint for external agents such as Claude Code. */
  | {
      type: "hello_ok";
      hasApiKey: boolean;
      model: string;
      protocol: number;
      mcpUrl: string;
      engine: Engine;
      claudeCode: ClaudeCodeStatus;
    }
  | { type: "engine"; engine: Engine; claudeCode: ClaudeCodeStatus }
  | { type: "auth_error"; message: string }
  | { type: "api_key_saved"; storage: "keychain" | "file" }
  | { type: "session"; session: SessionSummary }
  | { type: "sessions"; items: SessionSummary[] }
  | { type: "history"; sessionId: string; items: HistoryItem[] }
  | { type: "text_delta"; text: string }
  /**
   * assets: icons/images the companion already downloaded for this call.
   * source: "agent" = the companion's own agent loop, "mcp" = an external agent (e.g. Claude Code).
   */
  | { type: "tool_call"; callId: string; name: string; input: unknown; assets?: AssetMap; source: ToolSource }
  | { type: "turn_end"; stopReason: string; usage: Usage }
  | { type: "workspace"; workspace: Workspace }
  /** Short, user-visible notification (e.g. "Remembered: …"). */
  | { type: "notice"; text: string }
  | { type: "error"; message: string };

/** Simplified transcript entry for displaying a past session in the UI. */
export type HistoryItem =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string }
  | { role: "tool"; name: string };
