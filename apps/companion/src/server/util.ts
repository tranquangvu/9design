import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { ModelRef, ServerMessage, Usage } from "@9design/shared";

import { providerLabel } from "../providers";
import { claudeModelLabel } from "../providers/claude-models";
import { zeroUsage } from "../tools";

export { zeroUsage };

export type TurnEnd = Extract<ServerMessage, { type: "turn_end" }>;

export const endWith = (stopReason: string, usage = zeroUsage()): TurnEnd => ({ type: "turn_end", stopReason, usage });

/** Stop reasons after which a follow-up (flow build, review) must not start. */
export const STOPPED = ["aborted", "error", "busy"];

export function addUsage(into: Usage, from: Usage) {
  into.inputTokens += from.inputTokens;
  into.outputTokens += from.outputTokens;
  into.cacheReadTokens += from.cacheReadTokens;
  into.cacheWriteTokens += from.cacheWriteTokens;
}

/** Chat label of the model that answered: "Opus 5.5" for Claude models, else the model id. */
export const modelLabel = (ref: ModelRef) =>
  ref.model === "default"
    ? providerLabel(ref.provider)
    : ((ref.provider === "anthropic" || ref.provider === "claude-code" ? claudeModelLabel(ref.model) : undefined) ??
      ref.model);

/** Error text for the UI. Never includes request headers, so keys cannot leak. */
export function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status ?? ""}: ${err.message}`;
  if (err instanceof OpenAI.APIError) return `API error ${err.status ?? ""}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/** The bare message of an error (canvas and file errors, which carry no request data). */
export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function log(message: string) {
  console.log(`[9design ${new Date().toLocaleTimeString()}] ${message}`);
}

/**
 * `promise`, or a "timeout" rejection after `ms`. The timer is cleared either way: a bare
 * `Promise.race` with `setTimeout` keeps every timer (and what it closes over) alive until it fires.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
