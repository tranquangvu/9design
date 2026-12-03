import type { ModelRef, ProviderId, ProviderInfo } from "@9design/shared";

/**
 * /second-opinion: a design looked at by another model than the one that drew it. Models of
 * one family share blind spots, so the reviewer comes from another vendor when one is set up.
 */

const VENDOR: Record<ProviderId, string> = {
  anthropic: "anthropic",
  "claude-code": "anthropic",
  openai: "openai",
  codex: "openai",
  gemini: "google",
  compatible: "other",
};

/** API keys before CLIs: a review is short, and an API answers without starting a process. */
const ORDER: ProviderId[] = ["openai", "gemini", "anthropic", "codex", "claude-code", "compatible"];

/**
 * The model for a second opinion. With words ("gpt-5", "gemini", "codex", "opus"), the first
 * ready model they name; else the default model of a ready provider of another vendor, else
 * another model of the same vendor. Null when no other model is set up.
 */
export function pickSecondOpinion(providers: ProviderInfo[], current: ModelRef | null, words = ""): ModelRef | null {
  const ready = providers.filter((p) => p.ready);
  const wanted = words.trim().toLowerCase();
  if (wanted) {
    for (const p of ready) {
      const model = p.models.find((m) => m.id.toLowerCase() === wanted || m.label.toLowerCase() === wanted);
      if (model) return { provider: p.id, model: model.id };
    }
    for (const p of ready) {
      if (p.id === wanted || p.label.toLowerCase() === wanted) return { provider: p.id, model: p.defaultModel };
      const model = p.models.find((m) => m.id.toLowerCase().includes(wanted) || m.label.toLowerCase().includes(wanted));
      if (model) return { provider: p.id, model: model.id };
    }
    // Any model id on a provider that takes typed ids ("gpt-5.5" before the list knows it).
    const typed = ready.find((p) => p.customModels && p.kind === "api" && guessVendor(wanted) === VENDOR[p.id]);
    return typed ? { provider: typed.id, model: words.trim() } : null;
  }

  const vendor = current ? VENDOR[current.provider] : undefined;
  const sorted = [...ready].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  const other = sorted.find((p) => VENDOR[p.id] !== vendor);
  if (other) return { provider: other.id, model: other.defaultModel };
  // Same vendor only: at least another model than the one that drew.
  for (const p of sorted) {
    const model = p.models.find((m) => m.id !== "default" && !(p.id === current?.provider && m.id === current.model));
    if (model) return { provider: p.id, model: model.id };
  }
  return null;
}

function guessVendor(words: string): string | undefined {
  if (/gpt|^o\d/.test(words)) return "openai";
  if (/gemini/.test(words)) return "google";
  if (/claude|opus|sonnet|haiku|fable/.test(words)) return "anthropic";
  return undefined;
}

/** What the reviewer is told on top of the usual review: it is an outside look. */
export const SECOND_OPINION_NOTE =
  "You are giving a second opinion: another model designed this. Judge it with fresh eyes against the request and the rubric, name what works and what does not, and be specific. Do not fix anything yourself.";
