/** Dependency-free (config.ts imports it), so no import cycles. */

/** Claude models, for the API and for Claude Code (which takes the same ids with --model). */
export const ANTHROPIC_MODELS = [
  { id: "claude-opus-5-5", label: "Opus 5.5", note: "best quality" },
  { id: "claude-fable-5-2", label: "Fable 5.2" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", note: "fast, strong" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", note: "fastest, cheapest" },
];

/**
 * Claude Code's aliases and the models they stood for when this list was written. Claude Code itself moves an
 * alias to the newest model of its line (its --help: "Use an alias for the latest model"), so the picker offers
 * the aliases and needs no update when a model comes out. The ids here only price API turns and name replies.
 */
export const CLAUDE_ALIASES: Record<string, string> = {
  opus: "claude-opus-5-5",
  fable: "claude-fable-5-2",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};

/** What the Claude Code picker offers: the aliases, which follow the newest models. */
export const CLAUDE_CODE_MODELS = [
  { id: "opus", label: "Opus", note: "latest · best quality" },
  { id: "fable", label: "Fable", note: "latest" },
  { id: "sonnet", label: "Sonnet", note: "latest · fast, strong" },
  { id: "haiku", label: "Haiku", note: "latest · fastest, cheapest" },
];

/** Names of models the Anthropic API listed (newer than this file); kept by the catalog. */
const listed = new Map<string, string>();
export function rememberClaudeModels(models: { id: string; label: string }[]) {
  for (const m of models) listed.set(m.id, m.label);
}

/** Display name of a Claude model id or alias ("Opus 5.5", "Opus" for the alias), or undefined for other ids. */
export const claudeModelLabel = (id: string) =>
  CLAUDE_CODE_MODELS.find((m) => m.id === id)?.label ??
  listed.get(id) ??
  ANTHROPIC_MODELS.find((m) => m.id === id)?.label;
