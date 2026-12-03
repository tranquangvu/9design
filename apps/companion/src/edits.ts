/**
 * Learning from the designer's edits: after a turn the companion keeps the
 * DSL of the frames it drew; before the next prompt it reads them again and
 * describes what the designer changed by hand. The model treats those
 * changes as preferences (and may remember the general ones).
 */

export type Snap = Record<string, unknown> & { id: string; parent?: string | null; name?: string; type?: string };

const MAX_NODES = 400;
const MAX_LINES = 25;
/** Properties worth noticing (layout, type, color); positions and computed sizes are noise. */
const PROPS = [
  "text",
  "fill",
  "color",
  "stroke",
  "fontSize",
  "fontWeight",
  "fontFamily",
  "lineHeight",
  "letterSpacing",
  "padding",
  "gap",
  "radius",
  "opacity",
  "visible",
  "align",
  "textStyle",
  "shadow",
  "effectStyle",
  "gridStyle",
  "layout",
];

export const trimSnapshot = (nodes: Snap[]): Snap[] =>
  nodes
    .slice(0, MAX_NODES)
    .map((n) =>
      Object.fromEntries(
        Object.entries(n).filter(
          ([k]) => k === "id" || k === "parent" || k === "name" || k === "type" || PROPS.includes(k),
        ),
      ),
    ) as Snap[];

const show = (v: unknown): string => {
  if (v === undefined) return "none";
  const s = typeof v === "string" ? `"${v}"` : JSON.stringify(v);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
};
const label = (n: Snap) => `"${String(n.name ?? n.type ?? n.id).slice(0, 40)}"`;

export function describeEdits(before: Snap[], after: Snap[]): string[] {
  const was = new Map(before.map((n) => [n.id, n]));
  const now = new Map(after.map((n) => [n.id, n]));
  const lines: string[] = [];
  for (const [id, b] of was) {
    const a = now.get(id);
    // A removed parent explains its children: report only the top of a deleted subtree.
    if (!a) {
      if (!b.parent || now.has(String(b.parent)) || !was.has(String(b.parent)))
        lines.push(`Deleted ${label(b)}${b.type === "text" && b.text ? ` (text ${show(b.text)})` : ""}`);
      continue;
    }
    for (const k of PROPS) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) lines.push(`${label(a)} ${k}: ${show(b[k])} → ${show(a[k])}`);
    }
    if (a.name !== b.name && a.name && b.name) lines.push(`Renamed ${label(b)} to ${label(a)}`);
  }
  for (const [id, a] of now) {
    if (was.has(id)) continue;
    const parent = a.parent ? now.get(String(a.parent)) : undefined;
    if (parent && !was.has(parent.id)) continue; // inside an added subtree
    lines.push(
      `Added ${a.type ?? "layer"} ${label(a)}${parent ? ` in ${label(parent)}` : ""}${a.type === "text" && a.text ? ` (text ${show(a.text)})` : ""}`,
    );
  }
  return lines.length > MAX_LINES
    ? [...lines.slice(0, MAX_LINES), `…and ${lines.length - MAX_LINES} more changes`]
    : lines;
}

export const EDITS_NOTE =
  "Since your last turn, the designer edited your design by hand. Treat these edits as their preferences: keep them, and design the same way from now on. If one is a general rule for this project (spacing, colors, type, components, things to avoid), save it with remember (scope project) in one short sentence.";
