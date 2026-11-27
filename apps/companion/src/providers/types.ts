import type { Usage } from "@9design/shared";
import type { Effort } from "../config";
import type { ToolContext, ToolSpec } from "../tools";

/** One user turn on an API provider. Every adapter implements the same loop: stream, run tools, repeat. */
export interface ApiTurnParams {
  apiKey: string;
  /** OpenAI-compatible endpoints (and tests). */
  baseUrl?: string;
  model: string;
  effort: Effort;
  /** Stable base prompt and the workspace block (brief, memory, skills). Adapters cache them where they can. */
  system: { base: string; workspace: string };
  /**
   * The provider's native transcript for this thread, appended in place and
   * never rewritten (keeps caching and reasoning state valid).
   */
  messages: unknown[];
  userText: string;
  tools: ToolSpec[];
  toolContext: ToolContext;
  sendText(delta: string): void;
  /** Raw Anthropic-format stream events (tool input as it streams), for adapters that have them. */
  onStreamEvent?(event: unknown): void;
  signal: AbortSignal;
}

export interface TurnResult {
  /** end_turn | aborted | refusal | max_steps | max_tokens | error | provider-specific */
  stopReason: string;
  usage: Usage;
}

export type ApiAdapter = (params: ApiTurnParams) => Promise<TurnResult>;
