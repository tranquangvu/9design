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
  /** The effort the user chose for this model, if any (adapters whose provider has its own default use only this). */
  explicitEffort?: Effort | undefined;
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
  /**
   * Stop between two steps (after a step's tool results are in the transcript) once a request held
   * more tokens than this, with stopReason "context_limit": the caller compacts and continues.
   */
  contextLimit?: number;
  /** A smaller reply budget than the adapter's default (the summary request, made on a nearly full thread). */
  maxOutputTokens?: number;
}

export interface TurnResult {
  /** end_turn | aborted | refusal | max_steps | max_tokens | context_limit | error | provider-specific */
  stopReason: string;
  usage: Usage;
  /** Tokens the latest request held, prompt and reply together: how full the thread is (API adapters). */
  contextTokens?: number;
}

export type ApiAdapter = (params: ApiTurnParams) => Promise<TurnResult>;
