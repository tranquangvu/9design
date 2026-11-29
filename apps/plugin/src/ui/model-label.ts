import type { ModelRef, ProviderInfo } from "@9design/shared";

/** The name the chat shows for a model: its label in the provider's list, else its id. */
export function modelLabel(providers: ProviderInfo[], ref: ModelRef | null | undefined): string {
  if (!ref) return "";

  const p = providers.find((x) => x.id === ref.provider);
  const m = p?.models.find((x) => x.id === ref.model);
  if (ref.model === "default") return p?.label ?? ref.provider;

  // Older sessions may name a Claude Code alias ("opus").
  return m ? m.label : (p?.models.find((x) => x.id.startsWith(`claude-${ref.model}-`))?.label ?? ref.model);
}
