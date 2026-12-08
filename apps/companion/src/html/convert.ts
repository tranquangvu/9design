import type { DslNode } from "@9design/shared";
import { snapSpacing } from "@9design/shared";
import { illustrationMarker } from "../illustrations";
import { photoMarker } from "../photos";
import { Binder } from "./convert-binder";
import {
  applyVisual,
  bump,
  crossAlignOf,
  EMPTY_BASE,
  end,
  EPS,
  groupRows,
  hasVisuals,
  isColorValue,
  KIT_BLOCKS,
  layerName,
  markComponent,
  padValue,
  pads,
  r2,
  rotatedTopLeft,
  sameRect,
  snapPads,
  solidBehind,
  start,
  stretchesKids,
  subtractBorders,
  truncates,
  type Base,
  type BoxItem,
  type Dir,
  type Fit,
  type Frame,
  type Item,
  type LeafItem,
  type Out,
  type Pad,
  type Placement,
  type Sizing,
  type TextItem,
} from "./convert-items";
import { buildText, iconsOf, plainText, textsOf, withIcons } from "./convert-text";
import { visualOf } from "./convert-visual";
import { colorHex } from "./color";
import { px } from "./css";
import type { RawEl, RawRun, RawText } from "./extract";

/**
 * Laid-out DOM (RawEl tree from extract.ts) → flat DSL nodes.
 *
 * Boxes become auto-layout frames: flex and grid map directly, block flow is
 * inferred from geometry (stacked → vertical, side by side → horizontal,
 * wrapped → rows). Spacing comes from measured positions, so margins,
 * space-y and gap all end up as padding, gap or (when gaps differ) spacers.
 * Inline content becomes text nodes with rich-text spans.
 *
 * The intermediate tree and its helpers live in convert-items.ts, text in convert-text.ts,
 * box styling in convert-visual.ts and token binding in convert-binder.ts.
 */

export { buildText } from "./convert-text";
export { groupRows } from "./convert-items";

export interface ConvertOptions {
  width: number;
  height?: number;
  name?: string;
  maxNodes?: number;
  /** Theme tokens (name → hex, current appearance): matching colors become "$name" so they bind to variables. */
  tokens?: Record<string, string>;
  /** Class → token that class paints its fill with (component kits), checked before guessing from the color. */
  classTokens?: Record<string, string>;
  /** File token → the color of the page's CSS variable of that name: it binds by name, whatever its value. */
  cssVars?: Record<string, string>;
  /** Text styles in the file: text whose font, size, weight and line height match gets the style. */
  textStyles?: {
    name: string;
    fontFamily: string;
    fontWeight: number;
    fontSize: number;
    lineHeight: number;
    letterSpacing?: number;
  }[];
  /** Shadows equal to a Tailwind shadow-* get the file's "shadow/<step>" effect style. */
  effectStyles?: boolean;
  /** Snap gaps and padding to the Tailwind spacing scale. */
  snapSpacing?: boolean;
  /** Turn an element into an instance of a file component (e.g. kit classes → the design system's components). */
  instance?: (info: InstanceInfo) => {
    componentId: string;
    properties: Record<string, string | boolean>;
    fixedHeight?: boolean;
    name?: string;
  } | null;
  /** Icons become instances of icon components: componentId is `prefix + icon id` (resolved after conversion), scaled from `size`. */
  iconInstances?: { prefix: string; size: number };
}

export interface InstanceInfo {
  classes: string[];
  /** The element's text when it holds nothing but text ("" when empty, null when it has other content). */
  text: string | null;
  field?: RawEl["field"];
  /** Text with icons around it (buttons): the label and the Iconify ids before / after it, or the only icon. */
  icons?: { text: string; leading?: string; trailing?: string; only?: string };
  /** How the element looks, for buttons drawn without kit classes: its tag, fill and stroke tokens (or hex) and height. */
  look?: { tag: string; fill?: string; stroke?: string; height: number };
  /** Every text inside the element, in reading order (titles and descriptions of alerts, toasts). */
  texts?: string[];
  /** Every icon inside the element, in reading order. */
  iconIds?: string[];
}

/** A layout problem the browser measured (Figma has no line metrics), reported with the DSL id of the layer. */
export interface ConvertCheck {
  id: string;
  rule: "straggler" | "unbalanced-heading";
  detail: string;
}

export interface ConvertResult {
  nodes: DslNode[];
  warnings: string[];
  checks: ConvertCheck[];
  /** <img data-photo="…">: photos to find for these layers, with their laid-out size. */
  photos: { id: string; query: string; width: number; height: number; kind?: "photo" | "illustration" }[];
  /** HTML id attribute → DSL id (for reporting Figma ids back to the model). */
  ids: Record<string, string>;
  /** Blocks marked data-shared="Name": DSL ids of every copy, in document order (they become one component). */
  shared: { id: string; name: string }[];
}

type MainAlign = "start" | "center" | "end" | "space-between";
type CrossAlign = "start" | "center" | "end";

const DEFAULT_MAX_NODES = 1500;
const HTML_ID = /^[A-Za-z][\w-]{0,40}$/;
const LINK_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const ICON_ID = /^[a-z0-9-]+:[a-z0-9-]+$/;
const IMAGE_URL = /^(https:\/\/|figma:\/\/node\/)/;

export function convert(body: RawEl, opts: ConvertOptions): ConvertResult {
  return new Converter(opts).run(body);
}

class Converter {
  private nodes: Out[] = [];
  private notes = new Map<string, number>();
  private ids: Record<string, string> = {};
  private checks: ConvertCheck[] = [];
  private shared: { id: string; name: string }[] = [];
  private drawnKit: { id: string; kind: string }[] = [];
  private photos: ConvertResult["photos"] = [];
  private used = new Set<string>();
  private counter = 0;
  /** position: fixed items, lifted to the root. */
  private fixed: Item[] = [];

  private binder: Binder;
  private bindText = (hex: string, classes?: string) => this.binder.bind(hex, "text", classes);

  constructor(private opts: ConvertOptions) {
    this.binder = new Binder(opts.tokens ?? {}, opts.classTokens ?? {}, opts.cssVars ?? {});
  }

  run(body: RawEl): ConvertResult {
    const items = this.normalize(body).filter((i) => !(i.fixed && this.fixed.push(i)));
    const fixed = this.fixed;
    let root = items.length === 1 && items[0]!.k === "box" ? (items[0] as BoxItem) : this.wrapBody(body, items);

    // <body> holding one full-width element: that element is the design (body only lends its background).
    const only = root.el === body && !root.abs.length && root.flow.length === 1 ? root.flow[0] : undefined;
    if (only?.k === "box" && Math.abs(only.w - root.w) < 1 && root.pad.every((p) => p < 0.5)) {
      root = { ...only, vis: only.vis.fills.length ? only.vis : { ...only.vis, fills: root.vis.fills } };
    }
    const bodyFill = root.vis.fills.length ? [] : this.visual(body).fills;
    if (!root.vis.fills.length) root.vis.fills = bodyFill.length ? bodyFill : ["#FFFFFF"];
    const name = this.opts.name ?? root.el.a["data-name"] ?? "Design";

    // A fixed-height screen (a phone) with more content than fits scrolls in the prototype.
    const contentBottom = Math.max(root.y + root.h, ...root.flow.map((k) => k.y + k.h));
    if (this.opts.height && contentBottom > root.y + this.opts.height + EPS && !root.vis.scroll)
      root.vis = { ...root.vis, clip: true, scroll: "vertical" };

    // A transparent status bar over scrolling content collides with it. Give it the solid color
    // that is behind it at rest: identical before scrolling, readable after.
    const bar = root.vis.scroll
      ? fixed.find((i): i is BoxItem => i.k === "box" && i.names.includes("Status bar"))
      : undefined;
    if (bar && !bar.vis.fills.length) {
      const behind = solidBehind(root, bar);
      if (behind) bar.vis = { ...bar.vis, fills: [behind] };
    }

    root = { ...root, names: [name], abs: [...root.abs, ...fixed] };
    // The screen's grid may sit on <body> when its only child became the screen.
    const bodyGrid = body.a["data-grid-style"];
    if (bodyGrid && root.el !== body && !root.el.a["data-grid-style"])
      root = { ...root, el: { ...root.el, a: { ...root.el.a, "data-grid-style": bodyGrid } } };
    this.emitBox(root, null, {
      width: this.opts.width,
      height: this.opts.height ?? (root.autoH ? "hug" : r2(root.h)),
    });

    const warnings = [...this.notes].map(([text, n]) => (n > 1 ? `${text} (${n}×)` : text));
    return {
      nodes: this.nodes as DslNode[],
      warnings: [...warnings, ...this.drawnKitWarning(), ...this.offTokenWarning()],
      ids: this.ids,
      checks: this.checks,
      photos: this.photos,
      shared: this.shared,
    };
  }

  /** A lone word on the last line leaves a hole under a paragraph; a heading's last line should not be a stub. */
  private checkLines(item: TextItem, id: string, text: string) {
    if (item.lines < 2 || item.last === undefined || px(item.holder["-webkit-line-clamp"] ?? "") > 0) return;
    const size = px(item.holder["font-size"]);
    const lastWords = text.trim().split(/\s+/).length;
    if (size >= 20 && item.last < 0.4)
      this.checks.push({
        id,
        rule: "unbalanced-heading",
        detail: `Heading wraps onto ${item.lines} lines with a short last line (${Math.round(item.last * 100)}% of the line above). Edit the copy or the width so the lines are even.`,
      });
    else if (size < 20 && item.lines >= 2 && item.last < 0.18 && lastWords > 3)
      this.checks.push({
        id,
        rule: "straggler",
        detail: "The last line holds a single word or two. Edit the copy or the width to pull another word down.",
      });
  }

  private note(text: string) {
    this.notes.set(text, (this.notes.get(text) ?? 0) + 1);
  }

  private visual(el: RawEl) {
    return visualOf(el, { binder: this.binder, note: (t) => this.note(t), effectStyles: this.opts.effectStyles });
  }

  private wrapBody(body: RawEl, items: Item[]): BoxItem {
    const flow = items.filter((i) => !i.absolute);
    return {
      ...this.base(body),
      k: "box",
      el: body,
      vis: this.visual(body),
      pad: pads(body),
      flow,
      abs: items.filter((i) => i.absolute),
    };
  }

  // ---------- phase 1: normalize ----------

  private base(el: RawEl): Base {
    const pos = el.s.position;
    return {
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      el,
      grow: px(el.s["flex-grow"]) > 0,
      autoW: !!el.autoW,
      autoH: !!el.autoH,
      absolute: pos === "absolute" || pos === "fixed",
      fixed: pos === "fixed",
      z: parseInt(el.s["z-index"] ?? "", 10) || 0,
      names: [el.a["data-name"] ?? ""].filter(Boolean),
      rot: el.rot ?? 0,
    };
  }

  private normalize(el: RawEl): Item[] {
    if (el.s.visibility === "hidden") return [];
    // Plain text and url() pseudo-elements became real boxes before measuring (PSEUDO_SCRIPT);
    // what is left here is content a copy cannot carry.
    if (el.pseudo) this.note("::before/::after with counter() or attr() content is not converted");
    // Tailwind v4 writes rotate-*, scale-* and translate-* as the individual properties, not `transform`.
    if (["transform", "rotate", "scale", "translate"].some((p) => el.s[p] && el.s[p] !== "none"))
      this.note("CSS transforms are ignored");

    const base = this.base(el);
    // Figma re-lays out a rotated child by its bounding box, which is wider and taller than the
    // layer: in a flow it would push its siblings around. Only absolute layers keep the angle.
    if (base.rot && !base.absolute) {
      this.note("rotation is kept only on absolutely positioned layers (it fights auto layout)");
      base.rot = 0;
    }
    if (el.src !== undefined) return [{ ...base, k: "img", el }];
    if (el.svg !== undefined) return [{ ...base, k: "svg", el }];
    if (el.icon !== undefined) return [{ ...base, k: "icon", el }];
    if (el.component) return [{ ...base, k: "instance", el }];
    if (el.field) return [{ ...base, k: "field", el }];
    if (["video", "canvas", "iframe"].includes(el.tag)) this.note(`<${el.tag}> becomes an empty frame`);

    const vis = this.visual(el);
    const pad = pads(el);
    const kids: Item[] = [];
    for (const k of el.kids) kids.push(...(k.t === "text" ? [this.textItem(k, el)] : this.normalize(k)));
    // position: fixed belongs to the screen, not to the element it sits in: lift it to the root
    // (before its container can be dropped as empty).
    for (let i = kids.length - 1; i >= 0; i--) if (kids[i]!.fixed) this.fixed.push(...kids.splice(i, 1));
    const flow = kids.filter((k) => !k.absolute && k.w >= 0.5 && k.h >= 0.5);
    // Grid cells are sized by their tracks, not their content.
    if ((el.s.display ?? "").endsWith("grid")) for (const k of flow) k.autoW = false;
    const abs = kids.filter((k) => k.absolute);
    // line-clamp and truncate clip only to cut the text; maxLines does that in Figma.
    const clampsText = parseInt(el.s["-webkit-line-clamp"] ?? "", 10) > 0 || truncates(el.s);
    const visible = hasVisuals(clampsText ? { ...vis, clip: false } : vis);
    const noPad = pad.every((p) => p < 0.5);
    const only = flow[0];
    const plain = flow.length === 1 && !abs.length && !visible && noPad && !el.a["data-component"];

    // An element holding only text and no box styling is just that text.
    if (plain && only!.k === "text") {
      const text = this.asText(el, base, only!);
      if (text) return [text];
    }
    // Wrappers that add nothing (no styling, no padding, same box as their only child) disappear.
    if (plain && sameRect(el, only!)) {
      return [
        {
          ...only!,
          absolute: base.absolute,
          fixed: base.fixed || only!.fixed,
          z: base.z,
          rot: base.rot || only!.rot,
          names: [...base.names, ...only!.names],
          grow: only!.grow || base.grow,
        },
      ];
    }
    if (!flow.length && !abs.length && !visible) return [];
    return [{ ...base, k: "box", el, vis, pad, flow, abs }];
  }

  /** The text of an element that holds nothing else, taking the element's place (null when it must stay a box). */
  private asText(el: RawEl, base: Base, t: TextItem): TextItem | null {
    const fixedW = !el.autoW && t.lines === 1 && Math.abs(el.w - t.w) > EPS;
    if (!el.autoH || fixedW) return null;
    const single = t.lines === 1;
    return {
      ...t,
      ...base,
      x: single ? t.x : el.x,
      w: single ? t.w : el.w,
      k: "text",
      holder: el.s,
      attrs: el.a,
      wrapW: el.w,
      boxX: el.x,
      names: [...base.names, ...t.names],
    };
  }

  private textItem(t: RawText, parent: RawEl): TextItem {
    const pad = pads(parent);
    // Range rects are glyph boxes; the layout uses line boxes (half-leading above and below).
    const lineHeight = px(parent.s["line-height"]);
    const boxH = lineHeight ? lineHeight * t.lines : t.h;
    const y = t.y + (t.h - boxH) / 2;
    // In block flow, text wraps at the parent's content width; as a flex item it is as wide as it laid out.
    const flexRow =
      (parent.s.display ?? "").endsWith("flex") && !(parent.s["flex-direction"] ?? "").startsWith("column");
    // Wrapped block text spans its container's content box (that is where its lines break).
    const wraps = t.lines > 1 && !flexRow;
    return {
      ...EMPTY_BASE,
      x: wraps ? parent.x + pad[3] : t.x,
      y,
      w: wraps ? parent.w - pad[1] - pad[3] : t.w,
      h: boxH,
      autoW: true,
      autoH: true,
      names: [],
      k: "text",
      runs: t.runs,
      lines: t.lines,
      ...(t.last !== undefined ? { last: t.last } : {}),
      holder: parent.s,
      attrs: {},
      wrapW: flexRow ? t.w : Math.max(t.w, parent.w - pad[1] - pad[3]),
    };
  }

  /** Kit blocks drawn as plain layers outside any shared block, as one warning for the model. */
  private drawnKitWarning(): string[] {
    if (!this.drawnKit.length) return [];
    const parentOf = new Map(this.nodes.map((n) => [n.id as string, n.parent as string | undefined]));
    const shared = new Set(this.shared.map((m) => m.id));
    const inShared = (id: string) => {
      for (let p = parentOf.get(id); p; p = parentOf.get(p)) if (shared.has(p)) return true;
      return false;
    };

    const counts = new Map<string, number>();
    for (const d of this.drawnKit) if (!inShared(d.id)) counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
    if (!counts.size) return [];
    const list = [...counts].map(([k, n]) => `${k} ×${n}`).join(", ");
    return [
      `Drawn, not components: ${list}. Put data-shared="<Name>" on each (the same name for blocks of the same kind) so they become instances of a component.`,
    ];
  }

  /**
   * Solid colors that did not bind to a token while the file has a design system. They look close
   * enough in the screenshot but drift from the theme and break in the other mode, so the model is
   * told. Imagery keeps its own paint (svg and image nodes are skipped), gradients are atmosphere,
   * and pure black/white are left out: the device chrome draws with them.
   */
  private offTokenWarning(): string[] {
    const theme = new Set(Object.values(this.opts.tokens ?? {}).map((h) => h.toUpperCase().slice(0, 7)));
    if (!theme.size) return [];
    const off = new Set<string>();
    // A theme color left unbound on purpose (no token of that use, e.g. ring-foreground/5) is not off-system.
    const raw = (v: unknown) => {
      if (typeof v !== "string" || !v.startsWith("#")) return;
      const key = v.toUpperCase();
      if (key.length === 9 && key.endsWith("00")) return;
      if (/^#(000000|FFFFFF)(FF)?$/.test(key) || theme.has(key.slice(0, 7))) return;
      off.add(key);
    };
    const paints = (v: unknown) => (Array.isArray(v) ? v.forEach(raw) : raw(v));
    for (const n of this.nodes) {
      if (n.type === "svg" || n.type === "image") continue;
      paints(n.fill);
      raw(n.color);
      raw((n.stroke as { color?: unknown } | undefined)?.color);
      if (Array.isArray(n.spans)) for (const s of n.spans as Record<string, unknown>[]) raw(s.color);
    }
    if (!off.size) return [];
    const list = [...off].slice(0, 6).join(", ");
    return [
      `Colors outside the design system: ${list}${off.size > 6 ? ` (+${off.size - 6})` : ""}. They stay unbound and break in the other mode: use the semantic classes (bg-primary, text-muted-foreground, border-border, bg-primary/10, …) instead of palette colors or hex.`,
    ];
  }

  // ---------- phase 2: emit ----------

  private newId(item: Base): string {
    const htmlId = item.el?.a.id;
    if (htmlId && HTML_ID.test(htmlId) && !this.used.has(htmlId)) {
      this.used.add(htmlId);
      this.ids[htmlId] = htmlId;
      return htmlId;
    }

    let id: string;
    do id = `n${++this.counter}`;
    while (this.used.has(id));
    this.used.add(id);
    return id;
  }

  private push(node: Out) {
    this.nodes.push(node);
    const max = this.opts.maxNodes ?? DEFAULT_MAX_NODES;
    if (this.nodes.length > max) {
      throw new Error(
        `The HTML produces more than ${max} layers. Render the page in parts (one section per render_html call).`,
      );
    }
  }

  private emit(item: Item, parent: Frame, place: Placement) {
    if (this.emitAsInstance(item, parent, place)) return;
    switch (item.k) {
      case "box":
        return this.emitBox(item, parent, place);
      case "text":
        return this.emitText(item, parent, place);
      default:
        return this.emitLeaf(item, parent, place);
    }
  }

  /** An element the design system has a component for becomes an instance of it. */
  private emitAsInstance(item: Item, parent: Frame, place: Placement): boolean {
    if (!this.opts.instance || !item.el || item.el.a["data-component"]) return false;
    const icons = withIcons(item);
    const look =
      item.k === "box"
        ? {
            tag: item.el.tag,
            height: item.h,
            ...(typeof item.vis.fills[0] === "string" && item.vis.fills.length === 1
              ? { fill: item.vis.fills[0] }
              : {}),
            ...(typeof item.vis.stroke?.color === "string" ? { stroke: item.vis.stroke.color as string } : {}),
          }
        : undefined;
    const inst = this.opts.instance({
      classes: (item.el.a.class ?? "").split(/\s+/).filter(Boolean),
      text: plainText(item),
      field: item.el.field,
      ...(icons ? { icons } : {}),
      ...(look ? { look } : {}),
      ...(item.k === "box" ? { texts: textsOf(item), iconIds: iconsOf(item) } : {}),
    });
    if (!inst) return false;

    // Named after its component unless the markup names it (data-name).
    const out = this.common(item, parent, place, inst.name ?? layerName(item.el));
    Object.assign(out, { type: "instance", componentId: inst.componentId, width: place.width });
    if (inst.fixedHeight) out.height = place.height;
    if (Object.keys(inst.properties).length) out.properties = inst.properties;
    this.push(out);
    return true;
  }

  private common(item: Base, parent: Frame | null, place: Placement, fallbackName: string): Out {
    const out: Out = { id: this.newId(item), name: item.names[0] ?? fallbackName };
    if (parent) out.parent = parent.id;
    const attrs = item.el?.a ?? (item as TextItem).attrs ?? {};
    const link = attrs["data-link"];
    if (link && LINK_ID.test(link)) out.link = link;
    // Component sheets: hidden slots and the boolean property that shows them.
    if (attrs["data-hidden"] !== undefined) out.visible = false;
    const toggle = attrs["data-toggle"]?.trim();
    if (toggle) out.toggle = toggle.slice(0, 40);
    if (place.absolute) {
      if (parent?.auto) out.position = "absolute";
      out.x = r2(place.absolute.x);
      out.y = r2(place.absolute.y);
      if (place.rotation) out.rotation = r2(place.rotation);
      if (item.fixed) out.fixed = true;
    }
    return out;
  }

  private emitBox(item: BoxItem, parent: Frame | null, place: Placement) {
    const { el, vis } = item;
    const out = this.common(item, parent, place, layerName(el));
    const width = bump(place.width, place.extraPad ? place.extraPad[1] + place.extraPad[3] : 0);
    const height = bump(place.height, place.extraPad ? place.extraPad[0] + place.extraPad[2] : 0);

    // A real CSS grid of rows and columns becomes Figma's grid auto layout; everything else (a single
    // row or column of grid items included) reads better as a plain horizontal or vertical frame.
    const grid = item.flow.length ? gridOf(item) : null;
    const layout = !grid && item.flow.length ? this.direction(item) : null;
    Object.assign(out, { type: "frame", layout: grid ? "grid" : (layout?.dir ?? "none"), width, height });
    applyVisual(out, vis);
    markComponent(out, el);
    const gridStyle = el.a["data-grid-style"]?.trim();
    if (gridStyle) out.gridStyle = gridStyle.slice(0, 120);
    const shared = el.a["data-shared"]?.trim();
    if (shared) this.shared.push({ id: out.id as string, name: shared.slice(0, 80) });
    // A kit block that is no component: the model is told to mark it (unless a shared block holds it).
    const kit =
      this.opts.instance && !shared ? (el.a.class ?? "").split(/\s+/).find((c) => KIT_BLOCKS.has(c)) : undefined;
    if (kit) this.drawnKit.push({ id: out.id as string, kind: kit });
    this.push(out);
    // Where the frame's children start in `nodes` (the frame was just pushed).
    const childrenAt = this.nodes.length;

    const frame: Frame = { id: out.id as string, auto: !!layout || !!grid, width, height };
    if (grid) this.gridChildren(item, grid, frame, out, place.extraPad);
    else if (layout) this.layoutChildren(item, layout, frame, out, place.extraPad);

    // Negative z-index children paint behind the flow: Figma paints children in order.
    const back = item.abs.filter((a) => a.z < 0).sort((a, b) => a.z - b.z);
    const front = item.abs.filter((a) => a.z >= 0).sort((a, b) => a.z - b.z);
    const position = (a: Item): Placement => ({
      width: a.k === "text" ? (a.lines > 1 ? r2(a.wrapW) : "hug") : r2(a.w),
      height: r2(a.h),
      // The measured rect is the unrotated box; Figma turns the layer around the corner it is placed at.
      absolute: a.rot
        ? rotatedTopLeft(a.x - item.x, a.y - item.y, a.w, a.h, a.rot)
        : { x: a.x - item.x, y: a.y - item.y },
      ...(a.rot ? { rotation: a.rot } : {}),
    });
    if (back.length && layout) {
      // Emitted after the flow they would end up on top; move them to just after the frame itself.
      const tail = this.nodes.splice(childrenAt);
      for (const a of back) this.emit(a, frame, position(a));
      this.nodes.push(...tail);
    } else for (const a of back) this.emit(a, frame, position(a));
    for (const a of front) this.emit(a, frame, position(a));
  }

  /**
   * Grid children name the cell they landed in. The browser resolved the tracks to pixels, so each
   * child's column and row come from which track boundaries its measured box sits between, and a card
   * that covers two tracks gets the span — the case that used to break the row grouping entirely.
   */
  private gridChildren(item: BoxItem, grid: Grid, frame: Frame, out: Out, extraPad?: Pad) {
    const pad: Pad = [...item.pad];
    if (extraPad) for (let i = 0; i < 4; i++) pad[i]! += extraPad[i]!;
    if (item.vis.borderStroke) {
      subtractBorders(pad, item.el);
      out.strokeInLayout = true;
    }
    if (this.opts.snapSpacing) snapPads(pad);
    const snap = (v: number) => (this.opts.snapSpacing ? snapSpacing(v) : v);
    const columnSizes = trackSizes(grid.columns, item.w - item.pad[1] - item.pad[3], grid.columnGap);
    Object.assign(out, {
      columns: grid.columns.length,
      ...(pad.some((p) => p > 0.01) ? { padding: padValue(pad) } : {}),
      ...(grid.rowGap > 0.01 ? { gap: r2(snap(grid.rowGap)) } : {}),
      ...(Math.abs(grid.columnGap - grid.rowGap) > 0.01 ? { columnGap: r2(snap(grid.columnGap)) } : {}),
      ...(columnSizes.some((c) => c !== "fill") ? { columnSizes } : {}),
    });

    // Track boundaries, so a measured box can say which cells it covers.
    const edges = (sizes: number[], from: number, gap: number) => {
      const starts: number[] = [];
      let at = from;
      for (const size of sizes) {
        starts.push(at);
        at += size + gap;
      }
      return starts;
    };
    const columnStarts = edges(grid.columns, item.x + item.pad[3], grid.columnGap);
    const rowStarts = edges(grid.rows, item.y + item.pad[0], grid.rowGap);
    const index = (starts: number[], at: number) => {
      let best = 0;
      for (let i = 0; i < starts.length; i++) if (at >= starts[i]! - 1) best = i;
      return best;
    };
    const span = (starts: number[], sizes: number[], from: number, extent: number) => {
      const first = index(starts, from);
      let last = first;
      for (let i = first; i < starts.length; i++) if (starts[i]! + sizes[i]! <= from + extent + 1) last = i;
      return Math.max(1, last - first + 1);
    };

    for (const child of [...item.flow].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const column = index(columnStarts, child.x);
      const row = index(rowStarts, child.y);
      const columnSpan = span(columnStarts, grid.columns, child.x, child.w);
      const rowSpan = span(rowStarts, grid.rows, child.y, child.h);
      // The width of the cells the child covers, gaps between them included.
      const cellW = grid.columns
        .slice(column, column + columnSpan)
        .reduce((sum, w) => sum + w, grid.columnGap * (columnSpan - 1));
      const fills = Math.abs(child.w - cellW) < 2 && columnSizes[column] === "fill";
      const place: Placement = {
        width:
          child.k === "text"
            ? fills
              ? "fill"
              : child.lines > 1
                ? r2(child.wrapW)
                : "hug"
            : fills
              ? "fill"
              : r2(child.w),
        // Rows hug their content in Figma, so a child cannot fill one without the two chasing each other.
        height: child.k === "text" ? "hug" : child.autoH ? "hug" : r2(child.h),
      };
      const at = this.nodes.length;
      this.emit(child, frame, place);
      const node = this.nodes[at];
      if (node)
        Object.assign(node, {
          column,
          row,
          ...(columnSpan > 1 ? { columnSpan } : {}),
          ...(rowSpan > 1 ? { rowSpan } : {}),
        });
    }
  }

  /** Flex maps directly; grid, tables and block flow are read from where the children ended up. */
  private direction(item: BoxItem): { dir: Dir; rows?: Item[][] } {
    if (item.dir) return { dir: item.dir };
    const s = item.el.s;
    const flow = item.flow;
    if ((s.display ?? "").endsWith("flex")) {
      const dir: Dir = (s["flex-direction"] ?? "").startsWith("column") ? "vertical" : "horizontal";
      if (dir === "horizontal" && s["flex-wrap"]?.startsWith("wrap")) {
        const rows = groupRows(flow);
        if (rows.length > 1) return { dir: "vertical", rows };
      }
      return { dir };
    }

    const rows = groupRows(flow);
    if (rows.length === 1) return { dir: flow.length > 1 ? "horizontal" : "vertical" };
    if (rows.every((r) => r.length === 1)) return { dir: "vertical" };
    return { dir: "vertical", rows };
  }

  private layoutChildren(item: BoxItem, layout: { dir: Dir; rows?: Item[][] }, frame: Frame, out: Out, extraPad?: Pad) {
    const dir = layout.dir;
    const pad: Pad = [...item.pad];
    let flow: Item[] = layout.rows
      ? layout.rows.map((row) => (row.length === 1 ? row[0]! : this.rowItem(row, item)))
      : [...item.flow];
    const main = dir === "vertical" ? "y" : "x";
    const cross = dir === "vertical" ? "x" : "y";
    flow.sort((a, b) => start(a, main) - start(b, main) || start(a, cross) - start(b, cross));

    const box = {
      x0: item.x + pad[3],
      x1: item.x + item.w - pad[1],
      y0: item.y + pad[0],
      y1: item.y + item.h - pad[2],
    };
    const c0 = main === "y" ? box.y0 : box.x0;
    const c1 = main === "y" ? box.y1 : box.x1;
    const mainSizing = main === "y" ? frame.height : frame.width;
    const crossSizing = cross === "y" ? frame.height : frame.width;

    // Main axis: alignment and gaps.
    const s = item.el.s;
    const flex = (s.display ?? "").endsWith("flex") && !layout.rows;
    const mainAlign = mainAlignOf(flex ? (s["justify-content"] ?? "normal") : "normal", flow.length, mainSizing);
    // A growing text (a flex-1 label) spans its holder's box, not just its glyphs: measured from the
    // glyphs, the room it takes would turn into a gap, different on every row.
    const spans = (f: Item) => main === "x" && f.k === "text" && f.grow && f.boxX !== undefined;
    const startOf = (f: Item) => (spans(f) ? Math.min(start(f, main), (f as TextItem).boxX!) : start(f, main));
    const endOf = (f: Item) =>
      spans(f) ? Math.max(end(f, main), (f as TextItem).boxX! + (f as TextItem).wrapW) : end(f, main);
    const gaps = flow.slice(1).map((it, i) => startOf(it) - endOf(flow[i]!));
    // Equal columns that fill the row (grid tracks, equal flex items) stretch together. Items spread
    // by justify-between always span the row, whatever their width, so they keep their own size.
    if (dir === "horizontal" && flow.length > 1 && mainSizing !== "hug" && mainAlign !== "space-between") {
      const equal = flow.every((f) => Math.abs(f.w - flow[0]!.w) < EPS && f.k !== "text");
      const used = flow.reduce((sum, f) => sum + f.w, 0) + gaps.reduce((sum, g) => sum + g, 0);
      if (equal && Math.abs(used - (c1 - c0)) < 2) flow = flow.map((f) => ({ ...f, grow: true }));
    }
    const gap = item.gapHint ?? (gaps.length ? Math.min(...gaps) : 0);
    const lead = startOf(flow[0]!) - c0;
    const trail = c1 - endOf(flow.at(-1)!);
    const mainStart = main === "y" ? 0 : 3;
    const mainEnd = main === "y" ? 2 : 1;
    if (mainAlign === "start" || mainAlign === "space-between") if (lead > 0.5) pad[mainStart]! += lead;
    if ((mainSizing === "hug" || mainAlign === "space-between") && trail > 0.5) pad[mainEnd]! += trail;
    if (mainAlign === "center" && mainSizing === "hug" && Math.abs(lead - trail) < EPS && lead > 0.5) {
      pad[mainStart]! += lead;
      pad[mainEnd]! += trail;
    }

    // Cross axis: per-child alignment; the majority sets the frame's, the rest get a wrapper.
    const cs0 = cross === "y" ? box.y0 : box.x0;
    const cs1 = cross === "y" ? box.y1 : box.x1;
    if (crossSizing === "hug" && flow.length) {
      const before = Math.min(...flow.map((f) => start(f, cross) - cs0));
      const after = Math.min(...flow.map((f) => cs1 - end(f, cross)));
      if (before > 0.5) pad[cross === "y" ? 0 : 3]! += before;
      if (after > 0.5) pad[cross === "y" ? 2 : 1]! += after;
    }
    const inner = {
      c0: cross === "y" ? item.y + pad[0] : item.x + pad[3],
      c1: cross === "y" ? item.y + item.h - pad[2] : item.x + item.w - pad[1],
    };
    const crossExtent = inner.c1 - inner.c0;
    const aligns = flow.map((f) => crossAlignOf(f, cross, inner.c0, inner.c1));
    const crossAlign = frameCrossAlign(flex ? (s["align-items"] ?? "normal") : "normal", aligns);

    // Space absorbed from the parent's uneven gaps sits outside this box's own geometry.
    if (extraPad) for (let i = 0; i < 4; i++) pad[i]! += extraPad[i]!;
    if (item.vis.borderStroke) {
      subtractBorders(pad, item.el);
      out.strokeInLayout = true;
    }
    if (this.opts.snapSpacing) snapPads(pad);
    const finalGap = this.opts.snapSpacing ? snapSpacing(gap) : gap;
    Object.assign(out, {
      ...(Math.abs(finalGap) > 0.01 && mainAlign !== "space-between" ? { gap: r2(finalGap) } : {}),
      ...(pad.some((p) => p > 0.01) ? { padding: padValue(pad) } : {}),
      ...(mainAlign !== "start" ? { mainAlign } : {}),
      ...(crossAlign !== "start" ? { crossAlign } : {}),
    });

    // Children, with uneven gaps absorbed into plain neighbours or turned into spacers.
    const ctx: Fit = { dir, frame, crossExtent, mainSizing, crossSizing };
    for (let i = 0; i < flow.length; i++) {
      const child = flow[i]!;
      // A growing neighbour (flex-1) already takes that space; its rect can be narrower than its
      // share (a text collapsed from a flex-1 span keeps its glyph width), so a spacer would squeeze it.
      const extra = mainAlign === "start" && i > 0 && !flow[i - 1]!.grow && !child.grow ? gaps[i - 1]! - gap : 0;
      let childPad: Pad | undefined;
      if (extra > 0.5) {
        if (child.k === "box" && !hasVisuals(child.vis) && child.flow.length > 0) {
          childPad = [0, 0, 0, 0];
          childPad[mainStart] = extra;
        } else this.spacer(frame, dir, extra);
      }

      const align = aligns[i]!;
      if (align !== "stretch" && align !== "any" && align !== crossAlign && flow.length > 1) {
        const wrapper = this.alignWrapper(frame, dir, align, crossSizing, crossExtent);
        const across: Dir = dir === "vertical" ? "horizontal" : "vertical";
        this.emit(
          child,
          wrapper,
          this.placeFor(child, { ...ctx, frame: wrapper, crossSizing: "hug", dir: across }, false, true),
        );
      } else {
        const place = this.placeFor(child, ctx, align === "stretch");
        if (childPad) place.extraPad = childPad;
        this.emit(child, frame, place);
      }
    }
  }

  /** Sizing of a child inside an auto-layout frame. */
  private placeFor(child: Item, f: Fit, stretch: boolean, wrapped = false): Placement {
    if (child.k === "text") {
      const crossIsX = f.dir === "vertical";
      let width: Sizing = "hug";
      if (child.lines > 1 || truncates(child.holder)) {
        // Cut text measures its whole line (the part past the ellipsis too): never wider than its room,
        // or it sticks out of its box in Figma, cut on the wrong side.
        const natural = Math.max(child.wrapW, child.w);
        const room = crossIsX && f.crossExtent > 0 ? f.crossExtent : natural;
        width =
          crossIsX && stretch && f.crossSizing !== "hug" && !wrapped
            ? "fill"
            : r2(truncates(child.holder) ? Math.min(natural, room) : natural);
      }
      // A flex-1 label fills its row whether it wraps or not.
      if (!crossIsX && child.grow && f.mainSizing !== "hug" && !wrapped) width = "fill";
      return { width, height: "hug" };
    }

    const mainAxis = f.dir === "vertical" ? "y" : "x";
    const along = (axis: "x" | "y"): Sizing => {
      const isMain = axis === mainAxis;
      const parentSizing = isMain ? f.mainSizing : f.crossSizing;
      const extent = axis === "x" ? child.w : child.h;
      const auto = axis === "x" ? child.autoW : child.autoH;
      if (wrapped) {
        // Inside an alignment wrapper the child keeps its own size.
        if (child.k === "box" && auto) return "hug";
        return r2(extent);
      }
      if (isMain && child.grow && parentSizing !== "hug") return "fill";
      if (!isMain && stretch && parentSizing !== "hug") return "fill";
      // A width-capped box (max-w-*) whose children stretch keeps its width, so they can fill it.
      if (child.k === "box" && auto && !(axis === "x" && stretchesKids(child))) return "hug";
      return r2(extent);
    };
    return { width: along("x"), height: along("y") };
  }

  /** A frame that puts one child at its own cross-axis position when its siblings align differently. */
  private alignWrapper(frame: Frame, dir: Dir, align: string, crossSizing: Sizing, crossExtent: number): Frame {
    const id = this.newId(EMPTY_BASE);
    const horizontalWrapper = dir === "vertical";
    const crossFill: Sizing = crossSizing === "hug" ? r2(crossExtent) : "fill";
    const node: Out = {
      id,
      parent: frame.id,
      type: "frame",
      name: "Align",
      layout: horizontalWrapper ? "horizontal" : "vertical",
      mainAlign: align,
      width: horizontalWrapper ? crossFill : "hug",
      height: horizontalWrapper ? "hug" : crossFill,
    };
    this.push(node);
    return { id, auto: true, width: node.width as Sizing, height: node.height as Sizing };
  }

  private spacer(frame: Frame, dir: Dir, size: number) {
    const length = r2(this.opts.snapSpacing ? snapSpacing(size) || 1 : size);
    this.push({
      id: this.newId(EMPTY_BASE),
      parent: frame.id,
      type: "frame",
      name: "Spacer",
      layout: "none",
      width: dir === "horizontal" ? length : 1,
      height: dir === "vertical" ? length : 1,
    });
  }

  /** Synthetic horizontal frame for one row of a grid or wrapped flow. */
  private rowItem(row: Item[], parent: BoxItem): BoxItem {
    const x0 = Math.min(...row.map((r) => r.x));
    const y0 = Math.min(...row.map((r) => r.y));
    const x1 = Math.max(...row.map((r) => r.x + r.w));
    const y1 = Math.max(...row.map((r) => r.y + r.h));
    const columnGap = px(parent.el.s["column-gap"]);
    const equal = row.every((r) => Math.abs(r.w - row[0]!.w) < EPS);
    const contentW = parent.w - parent.pad[1] - parent.pad[3];
    const fullWidth = Math.abs(x1 - x0 - contentW) < 2;
    return {
      ...EMPTY_BASE,
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
      autoW: !fullWidth,
      autoH: true,
      names: ["Row"],
      k: "box",
      el: {
        ...parent.el,
        a: {},
        s: {
          ...parent.el.s,
          display: "flex",
          "flex-direction": "row",
          "justify-content": "normal",
          "align-items": "normal",
        },
      },
      vis: { fills: [], shadows: [], blur: 0, backdrop: 0, opacity: 1, clip: false },
      pad: [0, 0, 0, 0],
      flow: row.map((r) => (equal && fullWidth ? { ...r, grow: true } : r)),
      abs: [],
      dir: "horizontal",
      ...(columnGap ? { gapHint: columnGap } : {}),
    };
  }

  private emitText(item: TextItem, parent: Frame | null, place: Placement) {
    const built = buildText(item.runs, this.bindText);
    const out = this.common(item, parent, place, built.text.slice(0, 40) || "Text");
    Object.assign(out, { type: "text", text: built.text }, built.style);
    const h = item.holder;
    this.checkLines(item, out.id as string, built.text);

    const lineHeight = px(h["line-height"]);
    if (lineHeight) out.lineHeight = r2(lineHeight);
    const align = h["text-align"];
    if (align === "center") out.align = "center";
    else if (align === "right" || align === "end") out.align = "right";
    const transform = h["text-transform"];
    if (transform === "uppercase") out.textCase = "upper";
    else if (transform === "lowercase") out.textCase = "lower";
    else if (transform === "capitalize") out.textCase = "title";
    const clamp = parseInt(h["-webkit-line-clamp"] ?? "", 10);
    if (clamp > 0) out.maxLines = clamp;
    else if (truncates(h)) out.maxLines = 1;
    const token = item.attrs["data-color"];
    if (token && isColorValue(token)) out.color = token;
    if (item.attrs["data-prop"]) out.property = item.attrs["data-prop"];

    const named = item.attrs["data-text-style"];
    const match = named ? undefined : this.matchTextStyle(out);
    if (named || match) out.textStyle = named ?? match!.name;
    if (built.spans.length) out.spans = built.spans;
    out.width = place.width;
    this.push(out);
  }

  /** The file's text style with the same font, size, weight, line height and tracking as a text node. */
  private matchTextStyle(out: Out) {
    return this.opts.textStyles?.find(
      (t) =>
        t.fontFamily === out.fontFamily &&
        t.fontWeight === out.fontWeight &&
        t.fontSize === out.fontSize &&
        t.lineHeight === out.lineHeight &&
        Math.abs(((out.letterSpacing as number | undefined) ?? 0) - (t.letterSpacing ?? 0)) < 0.05,
    );
  }

  private emitLeaf(item: LeafItem, parent: Frame | null, place: Placement) {
    switch (item.k) {
      case "img":
        return this.emitImage(item, parent, place);
      case "svg":
        return this.emitSvg(item, parent, place);
      case "icon":
        return this.emitIcon(item, parent, place);
      case "instance":
        return this.emitInstance(item, parent, place);
      case "field":
        return this.emitField(item, parent, place);
    }
  }

  private emitImage(item: LeafItem, parent: Frame | null, place: Placement) {
    const el = item.el;
    const vis = this.visual(el);
    // A described photo gets a marker URL now and a real photo (found for this box) before rendering.
    const illustration = el.a["data-illustration"]?.trim();
    const query = illustration || el.a["data-photo"]?.trim();
    const url = illustration ? illustrationMarker(illustration) : query ? photoMarker(query) : (el.src ?? "");
    const fit = el.s["object-fit"] === "contain" || el.s["object-fit"] === "scale-down" ? "fit" : "fill";
    const out = this.common(item, parent, place, item.names[0] ?? el.a.alt ?? "Image");
    if (query)
      this.photos.push({
        id: out.id as string,
        query,
        width: item.w,
        height: item.h,
        ...(illustration ? { kind: "illustration" as const } : {}),
      });

    if (!IMAGE_URL.test(url)) {
      this.note("images must be https URLs (placeholders used)");
      Object.assign(out, { type: "frame", layout: "none", width: place.width, height: place.height, fill: "#E5E7EB" });
      applyVisual(out, { ...vis, fills: ["#E5E7EB"] });
    } else if (vis.stroke || vis.shadows.length || vis.opacity < 1) {
      // Figma images take no stroke, shadow or opacity: a frame with an image fill does.
      Object.assign(out, { type: "frame", layout: "none", width: place.width, height: place.height });
      applyVisual(out, { ...vis, fills: [{ type: "image", url, fit }], clip: true });
    } else {
      Object.assign(out, { type: "image", url, fit, width: place.width, height: place.height });
      if (vis.radius !== undefined) out.radius = vis.radius;
    }
    this.push(out);
  }

  private emitSvg(item: LeafItem, parent: Frame | null, place: Placement) {
    const el = item.el;
    // Visuals are read for their warnings only: an SVG keeps its own paint.
    this.visual(el);
    const given = el.a["data-color"];
    const color = given && isColorValue(given) ? given : (colorHex(el.s.color) ?? "#000000");
    const svg = (el.svg ?? "").replace(/currentColor/g, color.startsWith("#") ? color : "#000000");
    // A drawn illustration (inline <svg data-illustration>) is named for what it shows.
    const drawn = el.a["data-illustration"]?.trim();
    const name = item.names[0] ?? (drawn ? `Illustration · ${drawn.slice(0, 40)}` : "Vector");
    const out = this.common(item, parent, place, name);
    Object.assign(out, { type: "svg", svg, width: r2(item.w), height: r2(item.h) });
    this.push(out);
  }

  private emitIcon(item: LeafItem, parent: Frame | null, place: Placement) {
    const el = item.el;
    const vis = this.visual(el);
    const icon = (el.icon ?? "").trim();
    if (!ICON_ID.test(icon)) {
      this.note(`invalid icon id "${icon}" (use "<set>:<name>", e.g. lucide:check)`);
      return;
    }

    const out = this.common(item, parent, place, item.names[0] ?? icon.split(":")[1]!);
    const hex = colorHex(el.s.color);
    const given = el.a["data-color"];
    const color = given && isColorValue(given) ? given : hex && this.binder.bind(hex, "text");
    const size = r2(Math.max(1, Math.min(item.w, item.h)));
    // With a design system, an icon is an instance of its icon component (made on demand), scaled to size.
    const asInstance = this.opts.iconInstances;
    if (asInstance)
      Object.assign(out, {
        type: "instance",
        componentId: `${asInstance.prefix}${icon}`,
        scale: r2(size / asInstance.size),
      });
    else Object.assign(out, { type: "icon", icon, size });
    if (color) out.color = color;
    if (vis.opacity < 1) out.opacity = vis.opacity;
    this.push(out);
  }

  private emitInstance(item: LeafItem, parent: Frame | null, place: Placement) {
    const el = item.el;
    // Visuals are read for their warnings only: an instance keeps its component's look.
    this.visual(el);
    const { id: componentId, props } = el.component!;
    if (!componentId) return this.note("<figma-instance> needs a component attribute");

    const out = this.common(item, parent, place, item.names[0] ?? "Instance");
    const properties = props ? this.instanceProps(props) : undefined;
    Object.assign(out, { type: "instance", componentId, width: place.width });
    if (!item.autoH) out.height = place.height;
    if (properties && Object.keys(properties).length) out.properties = properties;
    // An icon slot in a component: swappable, and drawn in the text color around it.
    const swap = el.a["data-swap"]?.trim();
    if (swap) {
      out.swap = swap.slice(0, 40);
      const hex = colorHex(el.s.color);
      if (hex) out.color = this.binder.bind(hex, "text", el.a.class);
    }
    this.push(out);
  }

  /** <figma-instance props="…">: the string and boolean properties of its JSON. */
  private instanceProps(props: string): Record<string, string | boolean> | undefined {
    try {
      const parsed = JSON.parse(props) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(parsed).filter(([, v]) => typeof v === "string" || typeof v === "boolean"),
      ) as Record<string, string | boolean>;
    } catch {
      this.note("<figma-instance> props must be JSON");
      return undefined;
    }
  }

  /** Inputs, textareas, selects, checkboxes and radios: a frame with the field's text in it. */
  private emitField(item: LeafItem, parent: Frame | null, place: Placement) {
    const el = item.el;
    const vis = this.visual(el);
    const f = el.field!;
    const check = f.type === "checkbox" || f.type === "radio";
    const out = this.common(item, parent, place, item.names[0] ?? (check ? f.type : "Input"));
    const multiline = el.tag === "textarea";
    Object.assign(out, {
      type: "frame",
      layout: check ? "none" : "horizontal",
      width: place.width,
      height: place.height,
    });
    applyVisual(
      out,
      check && !vis.stroke
        ? { ...vis, stroke: { color: "#9CA3AF", width: 1 }, radius: f.type === "radio" ? r2(item.w / 2) : 4 }
        : vis,
    );

    const pad = pads(el);
    if (vis.borderStroke && !check) {
      subtractBorders(pad, el);
      out.strokeInLayout = true;
    }
    if (this.opts.snapSpacing) snapPads(pad);
    if (!check && pad.some((p) => p > 0)) out.padding = padValue(pad);
    if (!check && !multiline) out.crossAlign = "center";
    markComponent(out, el);
    this.push(out);
    if (check || !f.text) return;

    const runs: RawRun[] = [
      {
        text: f.text,
        s: { ...el.s, color: f.color, "white-space": multiline ? "pre-wrap" : "nowrap" },
        ...(el.a.class ? { c: el.a.class } : {}),
      },
    ];
    const built = buildText(runs, this.bindText);
    const text: Out = {
      id: this.newId({ ...item, el: undefined }),
      parent: out.id,
      name: built.text.slice(0, 40),
      type: "text",
      text: built.text,
      ...built.style,
    };
    text.width = multiline && place.width !== "hug" ? "fill" : "hug";
    if (el.a["data-component"]) text.property = "Text";
    this.push(text);
  }
}

/** A CSS grid the browser resolved to pixel tracks. */
interface Grid {
  columns: number[];
  rows: number[];
  columnGap: number;
  rowGap: number;
}

const TRACK_PX = /(-?[0-9.]+)px/g;

/**
 * The grid of a box, when it is worth keeping as one: `display: grid` with more than one column and
 * more than one row. A single row or column of grid items is a plain auto-layout frame — fewer
 * concepts, and the same result. Chrome resolves grid-template-* to the used track sizes in pixels.
 */
function gridOf(item: BoxItem): Grid | null {
  const s = item.el.s;
  if (!(s.display ?? "").endsWith("grid")) return null;
  const tracks = (value: string | undefined) =>
    [...(value ?? "").matchAll(TRACK_PX)].map((m) => Number(m[1])).filter((n) => n >= 0);
  const columns = tracks(s["grid-template-columns"]);
  const rows = tracks(s["grid-template-rows"]);
  if (columns.length < 2 || rows.length < 2) return null;
  return { columns, rows, columnGap: px(s["column-gap"] ?? ""), rowGap: px(s["row-gap"] ?? "") };
}

/**
 * Which tracks are `fr` tracks. The computed value is pixels either way, so the tracks that share the
 * largest size are the flexible ones whenever the row is full: that reads `grid-cols-3` as three equal
 * columns, `[240px_1fr]` as a fixed sidebar beside a flexible column, and a grid that does not fill
 * its box as fixed throughout.
 */
function trackSizes(sizes: number[], extent: number, gap: number): (number | "fill")[] {
  const used = sizes.reduce((a, b) => a + b, 0) + gap * Math.max(0, sizes.length - 1);
  const largest = Math.max(...sizes);
  const fills = Math.abs(used - extent) < 2;
  return sizes.map((size) => (fills && Math.abs(size - largest) < EPS ? "fill" : r2(size)));
}

/** The frame's main-axis alignment from justify-content (non-flex boxes start). */
function mainAlignOf(justify: string, count: number, mainSizing: Sizing): MainAlign {
  let align: MainAlign = "start";
  if (count > 1 && /space-(between|around|evenly)/.test(justify)) align = "space-between";
  else if (justify === "center") align = "center";
  else if (/(flex-)?end|right/.test(justify)) align = "end";
  // A frame that hugs has no free space to share out: in Figma its children would close up and
  // the frame would shrink (a stretched card with justify-between). Keep the measured gaps instead.
  if (align === "space-between" && mainSizing === "hug") align = "start";
  return align;
}

/** The frame's cross-axis alignment: align-items when flex says so, otherwise what most children do. */
function frameCrossAlign(alignItems: string, aligns: ReturnType<typeof crossAlignOf>[]): CrossAlign {
  if (alignItems === "center") return "center";
  if (/(flex-)?end/.test(alignItems)) return "end";
  const votes = new Map<string, number>();
  for (const a of aligns) if (a !== "stretch" && a !== "any") votes.set(a, (votes.get(a) ?? 0) + 1);
  if (!votes.size) return "start";
  return [...votes].sort((a, b) => b[1] - a[1])[0]![0] as CrossAlign;
}
