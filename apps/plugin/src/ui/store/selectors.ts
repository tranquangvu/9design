import type { SkillSummary } from "@9design/shared";
import type { AppState } from "./app-store";

/** Stable empty list: a selector that returned a fresh `[]` would re-render its component on every change. */
const NO_SKILLS: SkillSummary[] = [];

/** A turn runs, or a flow or review keeps the chat busy across its turns. */
export const selectWorking = (s: AppState): boolean =>
  s.busy || s.flow?.status === "building" || s.review?.status === "reviewing" || s.review?.status === "fixing";

/** The companion knows providers but none can run a prompt yet. */
export const selectNeedsSetup = (s: AppState): boolean => s.providers.length > 0 && !s.providers.some((p) => p.ready);

export const selectModelReady = (s: AppState): boolean => s.providers.some((p) => p.ready);

/** The preference that remembers "this file already has its own styles" for the project. */
export const designSystemSkipKey = (projectId: string) => `ds-skipped:${projectId}`;

/** A new project starts with its design system: an empty page, no system yet, the Design editor. */
export const selectNeedsDesignSystem = (s: AppState): boolean =>
  !!s.workspace &&
  !s.workspace.designSystem &&
  (s.context.editor ?? "figma") === "figma" &&
  !s.hasDesigns &&
  !s.prefs[designSystemSkipKey(s.projectId)] &&
  s.items.length === 0;

/** Errors go into the screen the user is looking at when it has room for them, else into the chat. */
export const selectErrorsInPanel = (s: AppState): boolean =>
  selectNeedsSetup(s) || s.panel === "models" || s.panel === "design" || s.panel === "skills";

export const selectSkills = (s: AppState): SkillSummary[] => s.workspace?.skills ?? NO_SKILLS;
