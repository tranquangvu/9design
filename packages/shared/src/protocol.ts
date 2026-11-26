/**
 * WebSocket protocol between the Figma plugin UI and the local companion.
 * Plugin = client, companion = server on ws://localhost:<port>.
 */

export const DEFAULT_PORT = 7777;
export const PROTOCOL_VERSION = 1;

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

// ---------- plugin -> companion ----------
export type ClientMessage =
  | { type: "hello"; token: string; projectId: string; protocol: number }
  | { type: "set_api_key"; key: string }
  | { type: "prompt"; sessionId: string | null; text: string; context: PromptContext }
  | { type: "tool_result"; callId: string; ok: true; result: unknown }
  | { type: "tool_result"; callId: string; ok: false; error: string }
  | { type: "abort" }
  | { type: "list_sessions" }
  | { type: "load_session"; sessionId: string };

export interface PromptContext {
  fileName: string;
  pageName: string;
  selection: { id: string; name: string; type: string }[];
}

// ---------- companion -> plugin ----------
export type ServerMessage =
  | { type: "hello_ok"; hasApiKey: boolean; model: string; protocol: number }
  | { type: "auth_error"; message: string }
  | { type: "api_key_saved" }
  | { type: "session"; session: SessionSummary }
  | { type: "sessions"; items: SessionSummary[] }
  | { type: "history"; sessionId: string; items: HistoryItem[] }
  | { type: "text_delta"; text: string }
  | { type: "tool_call"; callId: string; name: string; input: unknown }
  | { type: "turn_end"; stopReason: string; usage: Usage }
  | { type: "error"; message: string };

/** Simplified transcript entry for displaying a past session in the UI. */
export type HistoryItem =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string }
  | { role: "tool"; name: string };
