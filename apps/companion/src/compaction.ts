import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

/**
 * Compaction: when an API model's thread nears its context window, the model writes a summary of
 * the conversation and continues on a new thread that starts from it. The old thread is dropped
 * whole (transcripts are append-only, nothing is trimmed out of one). It happens before a prompt,
 * or between two steps of a long turn. Agent CLIs compact their own sessions.
 */

/**
 * Used when the provider does not report the model's window (OpenAI, most compatible endpoints).
 * Sized for the large current models (OpenAI's hold about a million tokens), which a low limit
 * would compact long before they are full. A model that holds less refuses the request once; the
 * thread then follows what fit (`Catalog.noteOverflow`).
 */
export const FALLBACK_COMPACT_AT = 500_000;
/**
 * Where a thread is compacted unless the user sets compactAtTokens. Every step re-sends the whole
 * thread: at 600k tokens a step costs ~60k even fully cached, and all of it on a miss (an expired
 * cache, a model switch). The summary carries the work forward, so a large window is no reason to
 * fill it. The user can raise it up to the window's own limit.
 */
export const DEFAULT_COMPACT_AT = 200_000;
/** Room kept free below the window: a full reply (the Anthropic adapter asks for up to 64k) plus one step's tool results. */
const RESERVE = 80_000;
/** Above this share of the window a thread counts as nearly full. */
const NEARLY_FULL = 0.8;
/** The summary request is made on the full thread, so its reply gets a small budget. */
export const SUMMARY_MAX_TOKENS = 16_000;
/** A reply shorter than this is not a summary (an empty answer, a refusal in a few words). */
const MIN_SUMMARY_CHARS = 200;
/** Compactions inside one turn; the last continuation runs without a limit so it cannot loop. */
export const MAX_COMPACTIONS_PER_TURN = 2;

/**
 * How many tokens a thread may hold before it is compacted: 80% of the window, less on windows
 * where that leaves no room for a reply, never under half, and at most `cap`: the user's own limit
 * (`compactAtTokens`, up to the window's), else DEFAULT_COMPACT_AT. 0 switches compaction off.
 */
export function compactLimit(window: number | undefined, cap?: number): number {
  if (cap !== undefined && cap <= 0) return 0;
  const byWindow =
    window && window > 0
      ? Math.max(Math.floor(window / 2), Math.min(Math.floor(window * NEARLY_FULL), window - RESERVE))
      : FALLBACK_COMPACT_AT;
  return Math.min(byWindow, cap ?? DEFAULT_COMPACT_AT);
}

/** A rough token count for text that has not been sent yet (dense HTML runs under four characters a token). */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);

/** How Anthropic, OpenAI (and compatible endpoints) and Gemini word it. */
const OVERFLOW =
  /prompt is too long|context[ _-]?(length|window|limit)|maximum context|too many (input )?tokens|input token count|reduce the length/i;

/** The provider refused a request because it does not fit the model's context window. */
export function isContextOverflow(err: unknown): boolean {
  const status =
    err instanceof Anthropic.APIError || err instanceof OpenAI.APIError
      ? err.status
      : (err as { status?: unknown } | null)?.status;
  if (typeof status === "number" && status !== 400 && status !== 413 && status !== 422) return false;
  const code = (err as { code?: unknown } | null)?.code;
  return code === "context_length_exceeded" || OVERFLOW.test(err instanceof Error ? err.message : String(err));
}

/** Tool calls made during the summary request are answered with this. */
export const SUMMARY_NO_TOOLS = "No tools now: reply with the summary as text only.";

/**
 * The summary request, sent as the last message of the thread being compacted (same system prompt
 * and tools, so the provider's prompt cache still covers the conversation).
 */
export function summaryPrompt(midTurn: boolean): string {
  return `<compaction>
This conversation is close to the limit of what you can hold in context. It will continue in a new context where you see only the summary you write now, the canvas (through tools) and the next message. Write that summary. Do not call any tool, and do not address the user: this text is for yourself.

Cover, in this order and with these headings:

1. **Goal**: what the user is making and for whom (product, platform, sizes), and every requirement or preference they stated. Quote short instructions word for word.
2. **Canvas**: each frame, page or component you created or changed that still matters: name, node id, what it is, its state (done, partial, rejected). Node ids must be exact, they are how you find the work again.
3. **Design decisions**: direction, layout ideas, colors, fonts, spacing, radius, components, copy tone, and the reason for the ones that were discussed. Include what was tried and rejected, so you do not repeat it.
4. **Feedback**: what the user or a review said about the design, and what is still open.
5. **${midTurn ? "In progress" : "Latest"}**: ${
    midTurn
      ? "the request you are in the middle of: what you already did for it (with node ids), what you were about to do, and what remains, as concrete steps."
      : "the last request and how it ended; anything you promised or left unfinished."
  }

Be specific and complete rather than short (up to about 1500 words). Leave out tool mechanics, screenshots and anything the canvas itself shows.
</compaction>`;
}

/** The summary text of a reply, or "" when the reply is not usable as one. */
export function cleanSummary(text: string): string {
  const summary = text.replace(/<\/?(compaction|summary|conversation_summary)>/g, "").trim();
  return summary.length >= MIN_SUMMARY_CHARS ? summary : "";
}

/** How a compacted thread opens: the summary, as data from the model's own earlier context. */
export function summaryBlock(summary: string): string {
  return `<conversation_summary>\nThis session was compacted: the earlier conversation is no longer in your context. This is the summary you wrote of it. The canvas holds the result; re-read it with tools (get_page_overview, screenshot) when you need details.\n\n${summary}\n</conversation_summary>`;
}

/** Placed before the request when a turn continues after a compaction between two of its steps. */
export const CONTINUE_NOTE =
  "<continue>\nThe conversation was compacted while you were working on the request below. Part of the work is already on the canvas (see what came before this note): do not start over and do not redraw what exists. Check the canvas with tools if you are unsure, then finish what remains and reply to the user as usual.\n</continue>";
