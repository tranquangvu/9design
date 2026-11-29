import { join } from "node:path";
import type { ModelRef, Usage } from "@9design/shared";
import { HOME, readOptional, writePrivate } from "./config";
import { CLAUDE_ALIASES } from "./providers/claude-models";

/**
 * What API turns cost: list prices per million tokens for Claude models (from
 * Anthropic's model docs), summed per calendar month in ~/.9design/spend.json,
 * checked against the user's monthly budget. CLI turns run on the user's plan
 * and other providers' prices are unknown: they count tokens only.
 */

interface Price {
  input: number;
  output: number;
  cacheRead: number;
  /** 5-minute cache writes: 1.25 × input. */
  cacheWrite: number;
}

const price = (input: number, output: number, cacheRead: number): Price => ({
  input,
  output,
  cacheRead,
  cacheWrite: input * 1.25,
});

export const PRICES: Record<string, Price> = {
  "claude-opus-5-5": price(4, 20, 0.2),
  "claude-fable-5-2": price(8, 40, 0.2),
  "claude-sonnet-5-5": price(2, 10, 0.1),
  // Haiku 5.5: prompts up to 100K tokens (9design's turns stay well below).
  "claude-haiku-5-5": price(0.1, 0.5, 0.01),
};

/** US dollars for a turn, or undefined when the price is unknown (other providers) or not billed per token (CLIs). */
export function turnCost(ref: ModelRef, usage: Usage): number | undefined {
  if (ref.provider !== "anthropic") return undefined;
  const p = PRICES[CLAUDE_ALIASES[ref.model] ?? ref.model];
  if (!p) return undefined;
  return (
    (usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheReadTokens * p.cacheRead +
      usage.cacheWriteTokens * p.cacheWrite) /
    1e6
  );
}

const FILE = join(HOME, "spend.json");
const month = () => new Date().toISOString().slice(0, 7);

interface Ledger {
  month: string;
  usd: number;
  tokens: number;
}

export async function monthSpend(): Promise<Ledger> {
  const raw = await readOptional(FILE);
  try {
    const l = JSON.parse(raw ?? "") as Ledger;
    if (l.month === month()) return l;
  } catch {
    // new or unreadable: start the month at zero
  }
  return { month: month(), usd: 0, tokens: 0 };
}

export async function recordSpend(usd: number | undefined, usage: Usage): Promise<Ledger> {
  const l = await monthSpend();
  l.usd += usd ?? 0;
  l.tokens += usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  await writePrivate(FILE, JSON.stringify(l));
  return l;
}
