/** Dependency-free (config.ts imports it), so no import cycles. */

/** Claude models, for the API and for Claude Code (which takes the same ids with --model). */
export const ANTHROPIC_MODELS = [
  { id: "claude-opus-5-5", label: "Opus 5.5", note: "best quality" },
  { id: "claude-fable-5-2", label: "Fable 5.2" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", note: "fast, strong" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", note: "fastest, cheapest" },
];

/** Claude Code's aliases, as saved by earlier versions, and the models they stand for today. */
export const CLAUDE_ALIASES: Record<string, string> = {
  opus: "claude-opus-5-5",
  fable: "claude-fable-5-2",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};

/** Display name of a Claude model id or alias ("Opus 5.5"), or undefined for other ids. */
export const claudeModelLabel = (id: string) =>
  ANTHROPIC_MODELS.find((m) => m.id === (CLAUDE_ALIASES[id] ?? id))?.label;
