import type { Fill, Shadow } from "@9design/shared";
import { snapSpacing } from "@9design/shared";
import { px } from "./css";
import type { RawEl, RawRect, RawRun, RawStyle } from "./extract";

/**
 * The converter's intermediate tree (what convert.ts builds from the RawEl tree before it emits
 * DSL nodes) and the pure geometry and item helpers that work on it.
 */

export type Sizing = number | "fill" | "hug";
export type Dir = "vertical" | "horizontal";
export type Out = Record<string, unknown>;
/** Top, right, bottom, left. */
export type Pad = [number, number, number, number];

/** Measurement tolerance in px: layouts land on fractional pixels. */
export const EPS = 1;

export interface Visual {
  fills: Fill[];
  stroke?: Out;
  /** The stroke comes from CSS borders (border-box), not from a ring. */
  borderStroke?: boolean;
  effectStyle?: string;
  radius?: number | number[];
  shadows: Shadow[];
  blur: number;
  backdrop: number;
  opacity: number;
  clip: boolean;
  /** overflow: auto / scroll → a scrolling frame in the prototype. */
  scroll?: "vertical" | "horizontal" | "both";
}

export interface Base extends RawRect {
  el?: RawEl;
  grow: boolean;
  autoW: boolean;
  autoH: boolean;
  absolute: boolean;
  /** position: fixed → stays in place while the screen scrolls (hoisted to the root). */
  fixed: boolean;
  z: number;
  names: string[];
  /** Clockwise degrees, kept only on absolutely positioned items (rotation fights auto layout). */
  rot: number;
}

export interface TextItem extends Base {
  k: "text";
  runs: RawRun[];
  lines: number;
  last?: number;
  /** Style source for alignment, line height, case and truncation. */
  holder: RawStyle;
  attrs: Record<string, string>;
  /** Width the text wraps at (content box of its holder). */
  wrapW: number;
  /** Left edge of its holder's box, when the text took the holder's place (a flex-1 label is wider than its glyphs). */
  boxX?: number;
}

export interface BoxItem extends Base {
  k: "box";
  el: RawEl;
  vis: Visual;
  pad: Pad;
  flow: Item[];
  abs: Item[];
  /** Forced direction for synthetic row frames. */
  dir?: Dir;
  gapHint?: number;
}

export interface LeafItem extends Base {
  k: "img" | "svg" | "icon" | "instance" | "field";
  el: RawEl;
}

export type Item = TextItem | BoxItem | LeafItem;

/** An emitted frame, as its children see it. */
export interface Frame {
  id: string;
  auto: boolean;
  width: Sizing;
  height: Sizing;
}

/** How a child is sized and placed in its parent frame. */
export interface Placement {
  width: Sizing;
  height: Sizing;
  absolute?: { x: number; y: number };
  /** Clockwise degrees (absolute children only). */
  rotation?: number;
  /** Space absorbed from the parent's uneven gaps, added outside the child's own geometry. */
  extraPad?: Pad;
}

/** The parent auto-layout context a child is sized in. */
export interface Fit {
  dir: Dir;
  frame: Frame;
  crossExtent: number;
  mainSizing: Sizing;
  crossSizing: Sizing;
}

/** A Base with no element and no geometry (spacers). */
export const EMPTY_BASE: Base = {
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  grow: false,
  autoW: false,
  autoH: false,
  absolute: false,
  fixed: false,
  z: 0,
  names: [],
  rot: 0,
};

// ---------- geometry ----------

export const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * CSS turns a box around its center, Figma around the x/y the layer is placed at. Both helpers
 * convert between those two placements of the same rotated box (degrees clockwise, as CSS counts).
 */
export function rotatedTopLeft(x: number, y: number, w: number, h: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { x: x + w / 2 - (w / 2) * cos + (h / 2) * sin, y: y + h / 2 - (w / 2) * sin - (h / 2) * cos };
}

export function unrotatedTopLeft(x: number, y: number, w: number, h: number, degrees: number) {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { x: x + (w / 2) * cos - (h / 2) * sin - w / 2, y: y + (w / 2) * sin + (h / 2) * cos - h / 2 };
}

export const meets = (a: RawRect, b: RawRect) =>
  a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

export const covers = (a: RawRect, b: RawRect) =>
  a.x <= b.x + EPS && a.y <= b.y + EPS && a.x + a.w >= b.x + b.w - EPS && a.y + a.h >= b.y + b.h - EPS;

export const bump = (s: Sizing, by: number): Sizing => (typeof s === "number" && by ? r2(s + by) : s);

export const start = (r: RawRect, axis: "x" | "y") => (axis === "x" ? r.x : r.y);

export const end = (r: RawRect, axis: "x" | "y") => (axis === "x" ? r.x + r.w : r.y + r.h);

export const sameRect = (a: RawRect, b: RawRect) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

/** Rows of items, by vertical overlap (reading order). */
export function groupRows(items: Item[] | RawRect[]): Item[][] {
  const sorted = [...(items as Item[])].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Item[][] = [];
  let bottom = -Infinity;
  for (const it of sorted) {
    const row = rows.at(-1);
    if (row && it.y < bottom - EPS) {
      row.push(it);
      bottom = Math.max(bottom, it.y + it.h);
    } else {
      rows.push([it]);
      bottom = it.y + it.h;
    }
  }

  for (const row of rows) row.sort((a, b) => a.x - b.x);
  return rows;
}

/** Where a child sits on the cross axis of its frame's content box. */
export function crossAlignOf(
  item: Item,
  axis: "x" | "y",
  c0: number,
  c1: number,
): "start" | "center" | "end" | "stretch" | "any" {
  const before = start(item, axis) - c0;
  const after = c1 - end(item, axis);
  if (Math.abs(before) < EPS && Math.abs(after) < EPS) {
    if (item.k === "text" && item.lines === 1) return "any";
    return "stretch";
  }
  if (Math.abs(before - after) < 1.5) return "center";
  return before < after ? "start" : "end";
}

/** The one solid color painted behind rect (the topmost box covering it), or null when text, media, gradients or partial boxes show there. */
export function solidBehind(root: BoxItem, rect: RawRect): string | null {
  const solid = (v: Visual) =>
    v.fills.length === 1 && typeof v.fills[0] === "string" && v.opacity >= 1 ? (v.fills[0] as string) : null;
  let color = solid(root.vis);
  const walk = (box: BoxItem): boolean => {
    for (const k of [...box.flow, ...box.abs]) {
      if (!meets(k, rect)) continue;
      if (k.k !== "box") return false;
      if (k.vis.fills.length) {
        const c = solid(k.vis);
        if (!c || !covers(k, rect)) return false;
        color = c;
      }
      if (!walk(k)) return false;
    }
    return true;
  };
  return walk(root) ? color : null;
}

// ---------- padding and borders ----------

const borderWidth = (el: RawEl, side: string) => {
  const style = el.s[`border-${side}-style`];
  return style === "none" || style === "hidden" ? 0 : px(el.s[`border-${side}-width`]);
};

/** Border widths per side [top, right, bottom, left]. */
export function borders(el: RawEl): Pad {
  return [borderWidth(el, "top"), borderWidth(el, "right"), borderWidth(el, "bottom"), borderWidth(el, "left")];
}

/** CSS padding + border width: the content box offset used for geometry. */
export function pads(el: RawEl): Pad {
  const side = (n: string) => px(el.s[`padding-${n}`]) + borderWidth(el, n);
  return [side("top"), side("right"), side("bottom"), side("left")];
}

/** Borders become inside strokes that take layout space: take them out of the padding. */
export function subtractBorders(pad: Pad, el: RawEl) {
  const b = borders(el);
  for (let i = 0; i < 4; i++) pad[i] = Math.max(0, pad[i]! - b[i]!);
}

/** Snap padding to the Tailwind scale; sides that were (nearly) equal stay equal. */
export function snapPads(pad: Pad) {
  for (const [a, b] of [
    [0, 2],
    [1, 3],
  ] as const) {
    if (Math.abs(pad[a]! - pad[b]!) < 1.5) pad[a] = pad[b] = snapSpacing((pad[a]! + pad[b]!) / 2);
    else {
      pad[a] = snapSpacing(pad[a]!);
      pad[b] = snapSpacing(pad[b]!);
    }
  }
}

export function padValue(p: Pad): number | number[] {
  const v = p.map(r2);
  return v.every((x) => x === v[0]) ? v[0]! : v;
}

// ---------- visuals ----------

export function hasVisuals(v: Visual): boolean {
  return !!(v.fills.length || v.stroke || v.shadows.length || v.blur || v.backdrop || v.opacity < 0.999 || v.clip);
}

export function applyVisual(out: Out, v: Visual) {
  if (v.fills.length) out.fill = v.fills.length === 1 ? v.fills[0] : v.fills;
  if (v.stroke) out.stroke = v.stroke;
  if (v.radius !== undefined) out.radius = v.radius;
  if (v.shadows.length) out.shadow = v.shadows.length === 1 ? v.shadows[0] : v.shadows;
  if (v.effectStyle) out.effectStyle = v.effectStyle;
  if (v.blur) out.blur = v.blur;
  if (v.backdrop) out.backdropBlur = v.backdrop;
  if (v.opacity < 0.999) out.opacity = r2(v.opacity);
  if (v.clip) out.clip = true;
  if (v.scroll) out.scroll = v.scroll;
}

export const isColorValue = (v: string) =>
  /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v) || (v.startsWith("$") && v.length > 1);

export const truncates = (s: RawStyle) => s["white-space"] === "nowrap" && s["text-overflow"] === "ellipsis";

/** Does a box have flow children spanning its full content width (blocks, images, wrapped text)? */
export function stretchesKids(item: BoxItem): boolean {
  const contentW = item.w - item.pad[1] - item.pad[3];
  return item.flow.some((f) => Math.abs(f.w - contentW) < EPS && !(f.k === "text" && f.lines === 1) && f.k !== "icon");
}

// ---------- components and names ----------

/** data-component / data-variant on an element make its frame a main component (variant). */
export function markComponent(out: Out, el: RawEl) {
  const name = el.a["data-component"]?.trim();
  if (!name) return;
  out.component = name;
  if (el.a["data-variant"]) out.variant = el.a["data-variant"];
}

/** Kit blocks with no component of their own: they become components only through data-shared. */
export const KIT_BLOCKS = new Set([
  "ds-card",
  "ds-table",
  "ds-dialog",
  "ds-empty",
  "ds-menu",
  "ds-alert",
  "ds-toast",
  "ds-sidebar",
]);

const TAG_NAMES: Record<string, string> = {
  header: "Header",
  nav: "Navigation",
  main: "Main",
  section: "Section",
  footer: "Footer",
  aside: "Sidebar",
  article: "Article",
  form: "Form",
  button: "Button",
  a: "Link",
  ul: "List",
  ol: "List",
  li: "Item",
  table: "Table",
  tr: "Row",
  td: "Cell",
  th: "Cell",
  figure: "Figure",
  label: "Label",
};

/** The layer name of an element the markup does not name: its aria-label, or a name for its tag. */
export function layerName(el: RawEl): string {
  if (el.a["aria-label"]) return el.a["aria-label"];
  return TAG_NAMES[el.tag] ?? "Frame";
}
