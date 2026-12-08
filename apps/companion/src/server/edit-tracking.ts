import type { CanvasToolName, UserEdits } from "@9design/shared";

import { describeEdits, EDITS_NOTE, trimSnapshot, type Snap } from "../edits";
import {
  applyTextEdits,
  loadGroups,
  responsiveNote,
  saveGroup,
  textOnlyEdits,
  type ResponsiveGroup,
} from "../responsive";
import { listSessions, loadSession, saveSession, type Session } from "../sessions";
import { withTimeout } from "./util";

/**
 * The designer's hand edits between turns: snapshots of the frames a turn drew (kept in the
 * session), compared with the canvas before the next prompt, and the selection as prompt HTML.
 */

export type CanvasCall = (name: CanvasToolName, input: unknown) => Promise<unknown>;

const SELECTION_TIMEOUT_MS = 8_000;
const MAX_SELECTION_CHARS = 24_000;
/** Frames whose snapshots a session keeps (the most recent ones). */
const MAX_SNAPSHOTS = 8;

export const editTracking = () => process.env.NINEDESIGN_EDIT_TRACKING !== "off";

interface RootsRead {
  roots: Map<string, Snap[]>;
  truncated: Set<string>;
}

/**
 * The DSL of whole frames, one read per frame (get_selection caps each read at 400 nodes, so a
 * shared read would cut every frame short). A frame over the cap comes back in `truncated`:
 * comparing a partial snapshot would report the missing layers as edits. Null when the plugin
 * does not answer quickly.
 */
async function readRoots(call: CanvasCall, ids: string[]): Promise<RootsRead | null> {
  const roots = new Map<string, Snap[]>();
  const truncated = new Set<string>();

  try {
    // One after the other: the plugin serializes on Figma's single thread, so parallel reads
    // would only share each read's time budget.
    for (const id of ids.slice(0, 10)) {
      const result = (await withTimeout(call("get_selection", { ids: [id] }), SELECTION_TIMEOUT_MS)) as {
        nodes?: Snap[];
        truncated?: boolean;
      };
      const nodes = result.nodes ?? [];
      if (!nodes.some((n) => n.id === id)) continue; // gone
      if (result.truncated) truncated.add(id);
      else roots.set(id, nodes);
    }
    return { roots, truncated };
  } catch {
    return null;
  }
}

/** Keep the DSL of the frames this turn drew, to notice the designer's edits before the next prompt. */
export async function snapshotRoots(call: CanvasCall, session: Session, roots: string[]) {
  const ids = [...new Set(roots)].slice(-10);
  const read = await readRoots(call, ids);
  if (!read) return;

  session.snapshots ??= {};
  for (const id of ids) {
    const nodes = read.roots.get(id);
    if (nodes) {
      // Re-insert so the most recent frames are kept last.
      delete session.snapshots[id];
      session.snapshots[id] = trimSnapshot(nodes);
    } else delete session.snapshots[id]; // gone, or too large to compare whole
  }

  const keys = Object.keys(session.snapshots);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SNAPSHOTS))) delete session.snapshots[k];
}

/**
 * The frames (with every ancestor) the plugin saw change since the last ask, by the user's hand or
 * by the agent's tools; null when every tracked frame must be read: a change it could not place,
 * or a plugin that does not report changes.
 */
export async function changedFrames(call: CanvasCall, agent: boolean): Promise<Set<string> | null> {
  try {
    const r = (await withTimeout(call("user_edits", agent ? { agent } : {}), SELECTION_TIMEOUT_MS)) as UserEdits;
    return r.all || !Array.isArray(r.ids) ? null : new Set(r.ids);
  } catch {
    return null;
  }
}

/**
 * What the designer changed by hand since the frames were drawn, as a prompt block (and refresh the snapshots).
 * `changed`: the frames the plugin saw the user edit (`changedFrames`); only those are read. Null: all of them.
 */
export async function designerEdits(
  call: CanvasCall,
  session: Session,
  changed: Set<string> | null = null,
): Promise<string> {
  const snaps = session.snapshots;
  if (!snaps || !Object.keys(snaps).length) return "";
  // Each read serializes a whole frame in the plugin: frames nobody touched are not read.
  const ids = Object.keys(snaps).filter((id) => !changed || changed.has(id));
  if (!ids.length) return "";
  const read = await readRoots(call, ids);
  if (!read) return "";

  const lines: string[] = [];
  for (const [id, before] of Object.entries(snaps)) {
    if (!ids.includes(id)) continue;
    if (read.truncated.has(id)) {
      delete snaps[id]; // grew past what can be compared
      continue;
    }

    const after = read.roots.get(id);
    if (!after) {
      lines.push(`Deleted the whole frame "${String(before[0]?.name ?? id)}"`);
      delete snaps[id];
      continue;
    }

    const trimmed = trimSnapshot(after);
    for (const l of describeEdits(before as Snap[], trimmed)) lines.push(`${String(before[0]?.name ?? id)}: ${l}`);
    snaps[id] = trimmed;
  }

  if (!lines.length) return "";
  const listed = lines
    .slice(0, 30)
    .map((l) => `- ${l}`)
    .join("\n");
  return `<designer_edits>\n${EDITS_NOTE}\n${listed}\n</designer_edits>`;
}

/** The session holding a snapshot of the frame: the open one, else one of the latest ten (a reopened plugin starts a new session). */
async function sessionWithSnapshot(
  projectId: string,
  sessionId: string | null,
  frameId: string,
): Promise<Session | null> {
  const open = sessionId ? await loadSession(projectId, sessionId) : null;
  if (open?.snapshots?.[frameId]) return open;

  // One by one, newest first: sessions are large (their transcripts) and the first match ends the search.
  for (const s of await listSessions(projectId, 10)) {
    if (s.id === sessionId) continue;
    const candidate = await loadSession(projectId, s.id);
    if (candidate?.snapshots?.[frameId]) return candidate;
  }
  return null;
}

/**
 * /responsive sync when the designer only changed copy: compare the edited version with its
 * snapshot from the last turn, update the same texts in the other versions and in the shared
 * source. Null when the edits are more than copy (the model rewrites the source then).
 */
export async function quickTextSync(
  call: CanvasCall,
  projectId: string,
  sessionId: string | null,
  group: ResponsiveGroup,
  editedId: string,
): Promise<string | null> {
  if (!editTracking()) return null;

  const session = await sessionWithSnapshot(projectId, sessionId, editedId);
  const before = session?.snapshots?.[editedId];
  if (!session || !before) return null;

  const frames = Object.values(group.frames);
  const read = await readRoots(call, frames);
  const after = read?.roots.get(editedId);
  if (!read || !after || read.truncated.size) return null;

  const edits = textOnlyEdits(before as Snap[], trimSnapshot(after));
  if (!edits?.length) return null;
  const html = applyTextEdits(group.html, edits);
  if (!html) return null;

  const changes: { id: string; set: { text: string } }[] = [];
  for (const frame of frames) {
    if (frame === editedId) continue;
    for (const n of read.roots.get(frame) ?? []) {
      const e = n.type === "text" ? edits.find((x) => x.from === n.text) : undefined;
      if (e) changes.push({ id: n.id, set: { text: e.to } });
    }
  }
  if (changes.length) await call("update", { changes });
  await saveGroup(projectId, { ...group, html });
  await snapshotRoots(call, session, frames);
  await saveSession(session);

  const others = frames.length - 1;
  return `Synced ${edits.length} text change${edits.length > 1 ? "s" : ""} to the other ${others} version${others > 1 ? "s" : ""} (${changes.length} layer${changes.length === 1 ? "" : "s"}) and the responsive source, without redrawing.`;
}

/** Every version of the selected responsive designs (the first three selected), to snapshot them. */
export async function selectedGroupFrames(projectId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  // The groups file is read once, not once per selected frame.
  const groups = await loadGroups(projectId);
  return ids.slice(0, 3).flatMap((id) => {
    const group = groups.find((g) => Object.values(g.frames).includes(id));
    return group ? Object.values(group.frames) : [];
  });
}

/** Notes on the shared source of the selected responsive designs, once per group. */
export async function responsiveNotes(projectId: string, ids: string[]): Promise<string> {
  const notes: string[] = [];
  const seen = new Set<string>();
  const groups = ids.length ? await loadGroups(projectId) : [];

  for (const id of ids.slice(0, 10)) {
    const group = groups.find((g) => Object.values(g.frames).includes(id));
    if (!group || seen.has(group.id)) continue;
    seen.add(group.id);
    notes.push(responsiveNote(group, id));
  }

  return notes.join("\n\n");
}

/** The selection (or the given layers) as HTML for the prompt; undefined when it cannot be read quickly. */
interface Interaction {
  nodeId: string;
  layer: string;
  trigger: string;
  action: string;
  targetId?: string;
  target?: string;
  url?: string;
  delayMs?: number;
}

/**
 * What the selection already does in the prototype. The HTML cannot carry it (an interaction is a
 * Figma reaction, not a style), so it comes as comments beside it: without them a restyle is written
 * by a model that cannot see the wiring it is keeping, and "make this button open the sheet instead"
 * has nothing to go on.
 */
function interactionNote(interactions?: Interaction[]): string {
  if (!interactions?.length) return "";
  const lines = interactions.map((i) => {
    const to = i.target ? ` to "${i.target}"${i.targetId ? ` (${i.targetId})` : ""}` : i.url ? ` ${i.url}` : "";
    const delay = i.delayMs ? ` after ${i.delayMs}ms` : "";
    return `<!-- "${i.layer}" ${i.nodeId}: ${i.trigger}${delay} → ${i.action}${to} -->`;
  });
  return `\n\n<!-- These layers already react in the prototype. Keep them unless the request is about them; change them with the prototype tool (replace false to add), not by rewriting the HTML. -->\n${lines.join("\n")}`;
}

export async function selectionSnapshot(call: CanvasCall, ids?: string[]): Promise<string | undefined> {
  try {
    const result = (await withTimeout(call("get_selection", ids ? { ids } : {}), SELECTION_TIMEOUT_MS)) as {
      html?: { id: string; html: string }[];
      truncated?: boolean;
      interactions?: Interaction[];
    };
    if (!result.html?.length) return undefined;

    const text = result.html.map((h) => `<!-- Figma id ${h.id} -->\n${h.html}`).join("\n\n");
    if (text.length > MAX_SELECTION_CHARS || result.truncated) {
      return `${text.slice(0, MAX_SELECTION_CHARS)}\n<!-- truncated: call get_selection for the rest -->`;
    }
    return text + interactionNote(result.interactions);
  } catch {
    return undefined;
  }
}
