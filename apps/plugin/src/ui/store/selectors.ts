import type { ModelRef, ProviderInfo, SkillSummary } from "@9design/shared";
import type { AppState } from "./app-store";

/** Stable empty list: a selector that returned a fresh `[]` would re-render its component on every change. */
const NO_SKILLS: SkillSummary[] = [];

/** A turn runs, or a flow or review keeps the chat busy across its turns. */
export const selectWorking = (s: AppState): boolean =>
  s.busy || s.flow?.status === "building" || s.review?.status === "reviewing" || s.review?.status === "fixing";

/** The first-run steps wait for this user (an older companion never says so: done). */
export const selectNeedsOnboarding = (s: AppState): boolean => s.workspace?.onboarded === false;

/** The companion knows providers but none can run a prompt yet. */
export const selectNeedsSetup = (s: AppState): boolean => s.providers.length > 0 && !s.providers.some((p) => p.ready);

export const selectModelReady = (s: AppState): boolean => s.providers.some((p) => p.ready);

/** A prompt can run: the chosen model's provider is set up (no model chosen: any provider is). */
export const selectCanPrompt = (s: AppState): boolean =>
  s.model ? s.providers.some((p) => p.id === s.model!.provider && p.ready) : selectModelReady(s);

/**
 * The model to use: the current one while its provider is ready, else the saved default, else the
 * first ready provider's default. A model whose key was removed or CLI signed out is never kept,
 * so a prompt never goes to a provider that cannot answer.
 */
export function usableModel(
  providers: readonly ProviderInfo[],
  current: ModelRef | null,
  saved: ModelRef | null,
): ModelRef | null {
  const ready = (m: ModelRef | null) => !!m && providers.some((p) => p.id === m.provider && p.ready);
  if (ready(current)) return current;
  if (ready(saved)) return saved;
  const first = providers.find((p) => p.ready);
  return first ? { provider: first.id, model: first.defaultModel } : null;
}

/** The preference that remembers "this file already has its own styles" for the project. */
export const designSystemSkipKey = (projectId: string) => `ds-skipped:${projectId}`;

/** A new project starts with its design system: an empty page, no system yet, the Design editor. */
export const selectNeedsDesignSystem = (s: AppState): boolean =>
  !!s.workspace &&
  !s.workspace.designSystem &&
  !s.workspace.fileDesignSystem &&
  (s.context.editor ?? "figma") === "figma" &&
  !s.hasDesigns &&
  !s.prefs[designSystemSkipKey(s.projectId)] &&
  s.items.length === 0;

/** Errors go into the screen the user is looking at when it has room for them, else into the chat. */
export const selectErrorsInPanel = (s: AppState): boolean =>
  selectNeedsSetup(s) ||
  selectNeedsOnboarding(s) ||
  s.panel === "models" ||
  s.panel === "design" ||
  s.panel === "skills";

export const selectSkills = (s: AppState): SkillSummary[] => s.workspace?.skills ?? NO_SKILLS;
