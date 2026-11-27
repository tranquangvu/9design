import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readOptional, writePrivate } from "./config";
import { projectDir } from "./sessions";

/**
 * Responsive groups: the frames render_html drew from one HTML at several
 * breakpoints, and that HTML. Drawing again with breakpoints replaces the
 * group's frames instead of adding new ones, and an edit of one version can be
 * carried to the others from the shared source.
 */

export interface ResponsiveGroup {
  id: string;
  name: string;
  widths: number[];
  /** Figma frame id per width (as a string key). */
  frames: Record<string, string>;
  /** The responsive HTML the frames were drawn from. */
  html: string;
  updatedAt: string;
}

const MAX_GROUPS = 60;
const MAX_HTML = 200_000;
const file = (projectId: string) => join(projectDir(projectId), "responsive.json");

export async function loadGroups(projectId: string): Promise<ResponsiveGroup[]> {
  try {
    const parsed = JSON.parse((await readOptional(file(projectId))) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** The group a frame belongs to, if any. */
export async function groupOf(projectId: string, frameId: string | undefined): Promise<ResponsiveGroup | undefined> {
  if (!frameId) return undefined;
  return (await loadGroups(projectId)).find((g) => Object.values(g.frames).includes(frameId));
}

export async function saveGroup(projectId: string, group: Omit<ResponsiveGroup, "id" | "updatedAt"> & { id?: string }): Promise<ResponsiveGroup> {
  const groups = await loadGroups(projectId);
  const saved: ResponsiveGroup = { ...group, id: group.id ?? randomUUID(), html: group.html.slice(0, MAX_HTML), updatedAt: new Date().toISOString() };
  const frameIds = new Set(Object.values(saved.frames));
  // A frame belongs to one group: the newest drawing wins.
  const rest = groups.filter((g) => g.id !== saved.id && !Object.values(g.frames).some((f) => frameIds.has(f)));
  await writePrivate(file(projectId), JSON.stringify([saved, ...rest].slice(0, MAX_GROUPS)));
  return saved;
}

/** Prompt note for selected frames that are versions of a responsive group. */
export function responsiveNote(group: ResponsiveGroup, frameId: string): string {
  const width = Object.entries(group.frames).find(([, id]) => id === frameId)?.[0];
  const ids = group.widths.map((w) => `${w}px: ${group.frames[String(w)] ?? "missing"}`).join(", ");
  return `<responsive_source frame="${frameId}">
"${group.name}" is a responsive design: one HTML drawn at ${group.widths.join(", ")}px (${ids}); the selected frame is the ${width}px version. To change the design, edit this source and call render_html with breakpoints [${group.widths.join(", ")}] and replaceId "${frameId}": every version is redrawn in place. Only edit one version on its own (render_html without breakpoints) when the user asks for that width alone.
${group.html}
</responsive_source>`;
}

/** /responsive sync: carry hand edits of one version to the others. */
export function syncPrompt(group: ResponsiveGroup, frameId: string, currentHtml: string | undefined): string {
  const width = Object.entries(group.frames).find(([, id]) => id === frameId)?.[0];
  return `The designer edited the ${width}px version of "${group.name}" (Figma id ${frameId}) by hand. Bring those edits to every width:
1. Compare the frame as it is now (below) with the responsive source: find what the designer changed (copy, colors, spacing, order, added or removed elements).
2. Apply the same changes to the responsive source, using responsive variants where a change only makes sense at some widths. Keep everything else as it is.
3. Call render_html once with the updated source, breakpoints [${group.widths.join(", ")}] and replaceId "${frameId}".
4. Check the versions with screenshots and reply with one sentence on what changed.

<current_frame>
${currentHtml ?? "(could not be read: call get_selection with ids)"}
</current_frame>

<responsive_source>
${group.html}
</responsive_source>`;
}
