import type { DslNode, Fill, Gradient, Shadow } from "@9design/shared";
import { matchShadow, snapSpacing } from "@9design/shared";
import { illustrationMarker } from "../illustrations";
import { photoMarker } from "../photos";
import { colorHex, parseColor, toHex } from "./color";
import { parseBackgroundImage, parseBlur, parseShadows, primaryFamily, px } from "./css";
import type { RawEl, RawNode, RawRect, RawRun, RawStyle, RawText } from "./extract";

/**
 * Laid-out DOM (RawEl tree from extract.ts) → flat DSL nodes.
 *
 * Boxes become auto-layout frames: flex and grid map directly, block flow is
 * inferred from geometry (stacked → vertical, side by side → horizontal,
 * wrapped → rows). Spacing comes from measured positions, so margins,
 * space-y and gap all end up as padding, gap or (when gaps differ) spacers.
 * Inline content becomes text nodes with rich-text spans.
 */

export interface ConvertOptions {
  width: number;
  height?: number;
  name?: string;
  maxNodes?: number;
  /** Theme tokens (name → hex, current appearance): matching colors become "$name" so they bind to variables. */
  tokens?: Record<string, string>;
  /** Class → token that class paints its fill with (component kits), checked before guessing from the color. */
  classTokens?: Record<string, string>;
  /** Text styles in the file: text whose font, size, weight and line height match gets the style. */
  textStyles?: { name: string; fontFamily: string; fontWeight: number; fontSize: number; lineHeight: number; letterSpacing?: number }[];
  /** Shadows equal to a Tailwind shadow-* get the file's "shadow/<step>" effect style. */
  effectStyles?: boolean;
  /** Snap gaps and padding to the Tailwind spacing scale. */
  snapSpacing?: boolean;
  /** Turn an element into an instance of a file component (e.g. kit classes → the design system's components). */
  instance?: (info: InstanceInfo) => { componentId: string; properties: Record<string, string | boolean>; fixedHeight?: boolean; name?: string } | null;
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

type Sizing = number | "fill" | "hug";
type Dir = "vertical" | "horizontal";
type Out = Record<string, unknown>;
type Pad = [number, number, number, number]; // top, right, bottom, left

const EPS = 1;
const DEFAULT_MAX_NODES = 1500;

// ---------- intermediate tree ----------

interface Visual {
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

interface Base extends RawRect {
  el?: RawEl;
  grow: boolean;
  autoW: boolean;
  autoH: boolean;
  absolute: boolean;
  /** position: fixed → stays in place while the screen scrolls (hoisted to the root). */
  fixed: boolean;
  z: number;
  names: string[];
}

interface TextItem extends Base {
  k: "text";
  runs: RawRun[];
  lines: number;
  last?: number;
  /** Style source for alignment, line height, case and truncation. */
  holder: RawStyle;
  attrs: Record<string, string>;
  /** Width the text wraps at (content box of its holder). */
  wrapW: number;
}

interface BoxItem extends Base {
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

interface LeafItem extends Base {
  k: "img" | "svg" | "icon" | "instance" | "field";
  el: RawEl;
}

type Item = TextItem | BoxItem | LeafItem;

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

  constructor(private opts: ConvertOptions) {
    this.binder = new Binder(opts.tokens ?? {}, opts.classTokens ?? {});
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
    if (this.opts.height && contentBottom > root.y + this.opts.height + EPS && !root.vis.scroll) root.vis = { ...root.vis, clip: true, scroll: "vertical" };
    // A transparent status bar over scrolling content collides with it. Give it the solid color
    // that is behind it at rest: identical before scrolling, readable after.
    const bar = root.vis.scroll ? fixed.find((i): i is BoxItem => i.k === "box" && i.names.includes("Status bar")) : undefined;
    if (bar && !bar.vis.fills.length) {
      const behind = solidBehind(root, bar);
      if (behind) bar.vis = { ...bar.vis, fills: [behind] };
    }
    root = { ...root, names: [name], abs: [...root.abs, ...fixed] };
    this.emitBox(root, null, {
      width: this.opts.width,
      height: this.opts.height ?? (root.autoH ? "hug" : r2(root.h)),
    });
    const warnings = [...this.notes].map(([text, n]) => (n > 1 ? `${text} (${n}×)` : text));
    return { nodes: this.nodes as DslNode[], warnings: [...warnings, ...this.drawnKitWarning()], ids: this.ids, checks: this.checks, photos: this.photos, shared: this.shared };
  }

  /** A lone word on the last line leaves a hole under a paragraph; a heading's last line should not be a stub. */
  private checkLines(item: TextItem, id: string, text: string) {
    if (item.lines < 2 || item.last === undefined || px(item.holder["-webkit-line-clamp"] ?? "") > 0) return;
    const size = px(item.holder["font-size"]) ?? 16;
    const lastWords = text.trim().split(/\s+/).length;
    if (size >= 20 && item.last < 0.4)
      this.checks.push({ id, rule: "unbalanced-heading", detail: `Heading wraps onto ${item.lines} lines with a short last line (${Math.round(item.last * 100)}% of the line above). Edit the copy or the width so the lines are even.` });
    else if (size < 20 && item.lines >= 2 && item.last < 0.18 && lastWords > 3)
      this.checks.push({ id, rule: "straggler", detail: "The last line holds a single word or two. Edit the copy or the width to pull another word down." });
  }

  private note(text: string) {
    this.notes.set(text, (this.notes.get(text) ?? 0) + 1);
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
    };
  }

  private normalize(el: RawEl): Item[] {
    if (el.s.visibility === "hidden") return [];
    if (el.pseudo) this.note("::before/::after content is not converted");
    // Tailwind v4 writes rotate-*, scale-* and translate-* as the individual properties, not `transform`.
    if (["transform", "rotate", "scale", "translate"].some((p) => el.s[p] && el.s[p] !== "none")) this.note("CSS transforms are ignored");
    const base = this.base(el);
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

    // An element holding only text and no box styling is just that text.
    const only = flow[0];
    const component = !!el.a["data-component"];
    if (flow.length === 1 && !abs.length && only!.k === "text" && !visible && noPad && !component) {
      const t = only as TextItem;
      const fixedW = !el.autoW && t.lines === 1 && Math.abs(el.w - t.w) > EPS;
      if (el.autoH && !fixedW) {
        const single = t.lines === 1;
        return [
          {
            ...t,
            ...base,
            x: single ? t.x : el.x,
            w: single ? t.w : el.w,
            k: "text",
            holder: el.s,
            attrs: el.a,
            wrapW: el.w,
            names: [...base.names, ...t.names],
          },
        ];
      }
    }
    // Wrappers that add nothing (no styling, no padding, same box as their only child) disappear.
    if (flow.length === 1 && !abs.length && !visible && noPad && !component && sameRect(el, only!)) {
      return [{ ...only!, absolute: base.absolute, fixed: base.fixed || only!.fixed, z: base.z, names: [...base.names, ...only!.names], grow: only!.grow || base.grow }];
    }
    if (!flow.length && !abs.length && !visible) return [];
    return [{ ...base, k: "box", el, vis, pad, flow, abs }];
  }

  private textItem(t: RawText, parent: RawEl): TextItem {
    const pad = pads(parent);
    // Range rects are glyph boxes; the layout uses line boxes (half-leading above and below).
    const lineHeight = px(parent.s["line-height"]);
    const boxH = lineHeight ? lineHeight * t.lines : t.h;
    const y = t.y + (t.h - boxH) / 2;
    // In block flow, text wraps at the parent's content width; as a flex item it is as wide as it laid out.
    const flexRow = (parent.s.display ?? "").endsWith("flex") && !(parent.s["flex-direction"] ?? "").startsWith("column");
    // Wrapped block text spans its container's content box (that is where its lines break).
    const wraps = t.lines > 1 && !flexRow;
    return {
      x: wraps ? parent.x + pad[3] : t.x,
      y,
      w: wraps ? parent.w - pad[1] - pad[3] : t.w,
      h: boxH,
      grow: false,
      autoW: true,
      autoH: true,
      absolute: false,
      fixed: false,
      z: 0,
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

  private visual(el: RawEl): Visual {
    const s = el.s;
    const fills: Fill[] = [];
    const bg = colorHex(s["background-color"]);
    if (bg) fills.push(this.binder.bind(bg, "fill", el.a.class));
    // background-clip: text paints the background into the glyphs: the text runs carry it, the box has none.
    const clipText = s["background-clip"] === "text" || s["-webkit-background-clip"] === "text";
    for (const layer of clipText ? [] : parseBackgroundImage(s["background-image"], el).reverse()) {
      if (layer.type === "unsupported") this.note(`background ${layer.what} is not supported`);
      else if (layer.type === "image") {
        if (/^https:\/\//.test(layer.url)) fills.push({ type: "image", url: layer.url, fit: s["background-size"] === "contain" ? "fit" : "fill" });
        else this.note("background images must be https URLs");
      } else fills.push(layer);
    }
    if (clipText) fills.length = 0;
    const token = el.a["data-fill"];
    if (token && isColorValue(token)) fills.splice(0, fills.length, token);

    const sides = (["top", "right", "bottom", "left"] as const).map((side) => {
      const style = s[`border-${side}-style`];
      return { w: style === "none" || style === "hidden" ? 0 : px(s[`border-${side}-width`]), color: s[`border-${side}-color`], style };
    });
    // Borders become inside strokes that take layout space (border-box), so padding stays the CSS padding.
    // Transparent borders (e.g. shadcn buttons) still occupy space: they become transparent strokes.
    let stroke: Out | undefined;
    const drawn = sides.find((b) => b.w > 0 && colorHex(b.color)) ?? sides.find((b) => b.w > 0);
    if (drawn) {
      const widths = sides.map((b) => b.w);
      const hex = colorHex(drawn.color);
      const color =
        el.a["data-stroke"] && isColorValue(el.a["data-stroke"])
          ? el.a["data-stroke"]
          : hex
            ? this.binder.bind(hex, "stroke", el.a.class)
            : "#00000000";
      stroke = { color, width: widths.every((w) => w === widths[0]) ? widths[0] : widths };
      if (drawn.style === "dashed") stroke.dash = [drawn.w * 3, drawn.w * 2];
      if (drawn.style === "dotted") stroke.dash = [drawn.w, drawn.w];
    }

    const max = Math.min(el.w, el.h) / 2;
    const corner = (v: string | undefined) => {
      const first = (v ?? "").split(" ")[0] ?? "";
      const n = first.endsWith("%") ? (parseFloat(first) / 100) * Math.min(el.w, el.h) : px(first);
      return r2(Math.min(Math.max(0, n), max));
    };
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => corner(s[`border-${c}-radius`]));
    const radius = corners.every((c) => c === 0) ? undefined : corners.every((c) => c === corners[0]) ? corners[0] : corners;

    // Tailwind rings (ring-1 ring-foreground/10: a spread-only shadow) are outlines: an outside stroke in Figma.
    let shadows = parseShadows(s["box-shadow"]);
    const borderStroke = !!stroke;
    const rings = shadows.filter((sh) => !sh.inset && !sh.x && !sh.y && !sh.blur && (sh.spread ?? 0) > 0);
    if (!stroke && rings.length === 1) {
      const ring = rings[0]!;
      stroke = { color: this.binder.bind(ring.color, "stroke", el.a.class), width: ring.spread!, align: "outside" };
      shadows = shadows.filter((sh) => sh !== ring);
    }
    const step = this.opts.effectStyles && shadows.length ? matchShadow(shadows) : undefined;

    const overflow = [s["overflow-x"], s["overflow-y"]];
    // overflow-y-auto computes overflow-x to auto as well: an axis scrolls only when its content overflows.
    const right = Math.max(0, ...el.kids.map((k) => k.x + k.w));
    const bottom = Math.max(0, ...el.kids.map((k) => k.y + k.h));
    const overflows = [right > el.x + el.w + EPS, bottom > el.y + el.h + EPS];
    const scrolls = overflow.map((o, i) => (o === "auto" || o === "scroll") && overflows[i]);
    return {
      fills,
      ...(stroke ? { stroke, borderStroke } : {}),
      ...(radius !== undefined ? { radius } : {}),
      ...(step ? { effectStyle: `shadow/${step}` } : {}),
      shadows,
      blur: parseBlur(s.filter),
      backdrop: parseBlur(s["backdrop-filter"]),
      opacity: s.opacity === undefined || s.opacity === "" ? 1 : parseFloat(s.opacity),
      clip: overflow.some((o) => o === "hidden" || o === "clip" || o === "auto" || o === "scroll"),
      ...(scrolls[0] || scrolls[1] ? { scroll: scrolls[0] && scrolls[1] ? "both" : scrolls[0] ? "horizontal" : "vertical" } : {}),
    } as Visual;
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
    return [`Drawn, not components: ${list}. Put data-shared="<Name>" on each (the same name for blocks of the same kind) so they become instances of a component.`];
  }

  // ---------- phase 2: emit ----------

  private newId(item: Base): string {
    const htmlId = item.el?.a.id;
    if (htmlId && /^[A-Za-z][\w-]{0,40}$/.test(htmlId) && !this.used.has(htmlId)) {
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
      throw new Error(`The HTML produces more than ${max} layers. Render the page in parts (one section per render_html call).`);
    }
  }

  private emit(item: Item, parent: Frame, place: Placement) {
    if (this.opts.instance && item.el && !item.el.a["data-component"]) {
      const icons = withIcons(item);
      const look =
        item.k === "box"
          ? { tag: item.el.tag, height: item.h, ...(typeof item.vis.fills[0] === "string" && item.vis.fills.length === 1 ? { fill: item.vis.fills[0] } : {}), ...(typeof item.vis.stroke?.color === "string" ? { stroke: item.vis.stroke.color as string } : {}) }
          : undefined;
      const inst = this.opts.instance({
        classes: (item.el.a.class ?? "").split(/\s+/).filter(Boolean),
        text: plainText(item),
        field: item.el.field,
        ...(icons ? { icons } : {}),
        ...(look ? { look } : {}),
        ...(item.k === "box" ? { texts: textsOf(item), iconIds: iconsOf(item) } : {}),
      });
      if (inst) {
        // Named after its component unless the markup names it (data-name).
        const out = this.common(item, parent, place, inst.name ?? layerName(item.el));
        Object.assign(out, { type: "instance", componentId: inst.componentId, width: place.width });
        if (inst.fixedHeight) out.height = place.height;
        if (Object.keys(inst.properties).length) out.properties = inst.properties;
        return this.push(out);
      }
    }
    switch (item.k) {
      case "box":
        return this.emitBox(item, parent, place);
      case "text":
        return this.emitText(item, parent, place);
      default:
        return this.emitLeaf(item, parent, place);
    }
  }

  private common(item: Base, parent: Frame | null, place: Placement, fallbackName: string): Out {
    const out: Out = { id: this.newId(item), name: item.names[0] ?? fallbackName };
    if (parent) out.parent = parent.id;
    const attrs = item.el?.a ?? (item as TextItem).attrs ?? {};
    const link = attrs["data-link"];
    if (link && /^[a-z0-9][a-z0-9-]{0,40}$/.test(link)) out.link = link;
    // Component sheets: hidden slots and the boolean property that shows them.
    if (attrs["data-hidden"] !== undefined) out.visible = false;
    const toggle = attrs["data-toggle"]?.trim();
    if (toggle) out.toggle = toggle.slice(0, 40);
    if (place.absolute) {
      if (parent?.auto) out.position = "absolute";
      out.x = r2(place.absolute.x);
      out.y = r2(place.absolute.y);
      if (item.fixed) out.fixed = true;
    }
    return out;
  }

  private emitBox(item: BoxItem, parent: Frame | null, place: Placement) {
    const { el, vis } = item;
    const out = this.common(item, parent, place, layerName(el));
    const width = bump(place.width, place.extraPad ? place.extraPad[1] + place.extraPad[3] : 0);
    const height = bump(place.height, place.extraPad ? place.extraPad[0] + place.extraPad[2] : 0);
    const flow = item.flow;

    const layout = flow.length ? this.direction(item) : null;
    Object.assign(out, { type: "frame", layout: layout?.dir ?? "none", width, height });
    applyVisual(out, vis);
    markComponent(out, el);
    const shared = el.a["data-shared"]?.trim();
    if (shared) this.shared.push({ id: out.id as string, name: shared.slice(0, 80) });
    // A kit block that is no component: the model is told to mark it (unless a shared block holds it).
    const kit = this.opts.instance && !shared ? (el.a.class ?? "").split(/\s+/).find((c) => KIT_BLOCKS.has(c)) : undefined;
    if (kit) this.drawnKit.push({ id: out.id as string, kind: kit });
    this.push(out);

    const frame: Frame = { id: out.id as string, auto: !!layout, width, height };
    if (layout) this.layoutChildren(item, layout, frame, out, place.extraPad);

    const back = item.abs.filter((a) => a.z < 0).sort((a, b) => a.z - b.z);
    const front = item.abs.filter((a) => a.z >= 0).sort((a, b) => a.z - b.z);
    // Negative z-index children paint behind the flow: Figma paints children in order.
    const position = (a: Item): Placement => ({
      width: a.k === "text" ? (a.lines > 1 ? r2(a.wrapW) : "hug") : r2(a.w),
      height: r2(a.h),
      absolute: { x: a.x - item.x, y: a.y - item.y },
    });
    if (back.length && layout) {
      // Emitted after the flow they would end up on top; move them to just after the frame itself.
      const at = this.nodes.findIndex((n) => n.id === frame.id) + 1;
      const tail = this.nodes.splice(at);
      for (const a of back) this.emit(a, frame, position(a));
      this.nodes.push(...tail);
    } else for (const a of back) this.emit(a, frame, position(a));
    for (const a of front) this.emit(a, frame, position(a));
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

    const box = { x0: item.x + pad[3], x1: item.x + item.w - pad[1], y0: item.y + pad[0], y1: item.y + item.h - pad[2] };
    const c0 = main === "y" ? box.y0 : box.x0;
    const c1 = main === "y" ? box.y1 : box.x1;
    const mainSizing = main === "y" ? frame.height : frame.width;
    const crossSizing = cross === "y" ? frame.height : frame.width;

    // Main axis: alignment and gaps.
    const s = item.el.s;
    const flex = (s.display ?? "").endsWith("flex") && !layout.rows;
    const justify = flex ? s["justify-content"] ?? "normal" : "normal";
    let mainAlign: "start" | "center" | "end" | "space-between" = "start";
    if (flow.length > 1 && /space-(between|around|evenly)/.test(justify)) mainAlign = "space-between";
    else if (justify === "center") mainAlign = "center";
    else if (/(flex-)?end|right/.test(justify)) mainAlign = "end";
    // A frame that hugs has no free space to share out: in Figma its children would close up and
    // the frame would shrink (a stretched card with justify-between). Keep the measured gaps instead.
    if (mainAlign === "space-between" && mainSizing === "hug") mainAlign = "start";

    const gaps = flow.slice(1).map((it, i) => start(it, main) - end(flow[i]!, main));
    // Equal columns that fill the row (grid tracks, equal flex items) stretch together. Items spread
    // by justify-between always span the row, whatever their width, so they keep their own size.
    if (dir === "horizontal" && flow.length > 1 && mainSizing !== "hug" && mainAlign !== "space-between") {
      const equal = flow.every((f) => Math.abs(f.w - flow[0]!.w) < EPS && f.k !== "text");
      const used = flow.reduce((sum, f) => sum + f.w, 0) + gaps.reduce((sum, g) => sum + g, 0);
      if (equal && Math.abs(used - (c1 - c0)) < 2) flow = flow.map((f) => ({ ...f, grow: true }));
    }
    const gap = item.gapHint ?? (gaps.length ? Math.min(...gaps) : 0);
    const lead = start(flow[0]!, main) - c0;
    const trail = c1 - end(flow.at(-1)!, main);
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
    const votes = new Map<string, number>();
    for (const a of aligns) if (a !== "stretch" && a !== "any") votes.set(a, (votes.get(a) ?? 0) + 1);
    let crossAlign: "start" | "center" | "end" = "start";
    const flexAlign = flex ? s["align-items"] ?? "normal" : "normal";
    if (flexAlign === "center") crossAlign = "center";
    else if (/(flex-)?end/.test(flexAlign)) crossAlign = "end";
    else if (votes.size) crossAlign = [...votes].sort((a, b) => b[1] - a[1])[0]![0] as typeof crossAlign;

    // Space absorbed from the parent's uneven gaps sits outside this box's own geometry.
    if (extraPad) for (let i = 0; i < 4; i++) pad[i]! += extraPad[i]!;
    if (item.vis.borderStroke) {
      const b = borders(item.el);
      for (let i = 0; i < 4; i++) pad[i] = Math.max(0, pad[i]! - b[i]!);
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
    for (let i = 0; i < flow.length; i++) {
      const child = flow[i]!;
      // A growing neighbour (flex-1) already takes that space; its rect can be narrower than its
      // share (a text collapsed from a flex-1 span keeps its glyph width), so a spacer would squeeze it.
      const extra = mainAlign === "start" && i > 0 && !flow[i - 1]!.grow && !child.grow ? gaps[i - 1]! - gap : 0;
      let extraPad: Pad | undefined;
      if (extra > 0.5) {
        if (child.k === "box" && !hasVisuals(child.vis) && child.flow.length > 0) {
          extraPad = [0, 0, 0, 0];
          extraPad[mainStart] = extra;
        } else this.spacer(frame, dir, extra);
      }
      const align = aligns[i]!;
      const ctx: Fit = { dir, frame, crossExtent, mainSizing, crossSizing };
      const place = this.placeFor(child, ctx, align === "stretch");
      if (extraPad) place.extraPad = extraPad;
      if (align !== "stretch" && align !== "any" && align !== crossAlign && flow.length > 1) {
        const wrapper = this.alignWrapper(frame, dir, align, child, crossSizing, crossExtent);
        this.emit(child, wrapper, this.placeFor(child, { ...ctx, frame: wrapper, crossSizing: "hug", dir: dir === "vertical" ? "horizontal" : "vertical" }, false, true));
      } else this.emit(child, frame, place);
    }
  }

  /** Sizing of a child inside an auto-layout frame. */
  private placeFor(child: Item, f: Fit, stretch: boolean, wrapped = false): Placement {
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
    if (child.k === "text") {
      const crossIsX = f.dir === "vertical";
      let width: Sizing = "hug";
      if (child.lines > 1 || truncates(child.holder)) {
        width = crossIsX && stretch && f.crossSizing !== "hug" && !wrapped ? "fill" : r2(Math.max(child.wrapW, child.w));
        if (!crossIsX && child.grow && f.mainSizing !== "hug") width = "fill";
      }
      return { width, height: "hug" };
    }
    return { width: along("x"), height: along("y") };
  }

  private alignWrapper(frame: Frame, dir: Dir, align: string, child: Item, crossSizing: Sizing, crossExtent: number): Frame {
    const id = this.newId({ ...child, el: undefined });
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
    this.push({
      id: this.newId({ x: 0, y: 0, w: 0, h: 0, grow: false, autoW: false, autoH: false, absolute: false, fixed: false, z: 0, names: [] }),
      parent: frame.id,
      type: "frame",
      name: "Spacer",
      layout: "none",
      width: dir === "horizontal" ? r2(this.opts.snapSpacing ? snapSpacing(size) || 1 : size) : 1,
      height: dir === "vertical" ? r2(this.opts.snapSpacing ? snapSpacing(size) || 1 : size) : 1,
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
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
      grow: false,
      autoW: !fullWidth,
      autoH: true,
      absolute: false,
      fixed: false,
      z: 0,
      names: ["Row"],
      k: "box",
      el: { ...parent.el, a: {}, s: { ...parent.el.s, display: "flex", "flex-direction": "row", "justify-content": "normal", "align-items": "normal" } },
      vis: { fills: [], shadows: [], blur: 0, backdrop: 0, opacity: 1, clip: false },
      pad: [0, 0, 0, 0],
      flow: row.map((r) => (equal && fullWidth ? { ...r, grow: true } : r)),
      abs: [],
      dir: "horizontal",
      ...(columnGap ? { gapHint: columnGap } : {}),
    };
  }

  private emitText(item: TextItem, parent: Frame | null, place: Placement) {
    const built = buildText(item.runs, (hex, classes) => this.binder.bind(hex, "text", classes));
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
    const match = this.opts.textStyles?.find(
      (t) =>
        t.fontFamily === out.fontFamily &&
        t.fontWeight === out.fontWeight &&
        t.fontSize === out.fontSize &&
        t.lineHeight === out.lineHeight &&
        Math.abs(((out.letterSpacing as number | undefined) ?? 0) - (t.letterSpacing ?? 0)) < 0.05,
    );
    if (named || match) out.textStyle = named ?? match!.name;
    if (built.spans.length) out.spans = built.spans;
    out.width = place.width;
    this.push(out);
  }

  private emitLeaf(item: LeafItem, parent: Frame | null, place: Placement) {
    const el = item.el;
    const vis = this.visual(el);
    const name = item.names[0];
    switch (item.k) {
      case "img": {
        // A described photo gets a marker URL now and a real photo (found for this box) before rendering.
        const illustration = el.a["data-illustration"]?.trim();
        const query = illustration || el.a["data-photo"]?.trim();
        const url = illustration ? illustrationMarker(illustration) : query ? photoMarker(query) : el.src ?? "";
        const fit = el.s["object-fit"] === "contain" || el.s["object-fit"] === "scale-down" ? "fit" : "fill";
        const out = this.common(item, parent, place, name ?? el.a.alt ?? "Image");
        if (query) this.photos.push({ id: out.id as string, query, width: item.w, height: item.h, ...(illustration ? { kind: "illustration" as const } : {}) });
        if (!/^(https:\/\/|figma:\/\/node\/)/.test(url)) {
          this.note("images must be https URLs (placeholders used)");
          Object.assign(out, { type: "frame", layout: "none", width: place.width, height: place.height, fill: "#E5E7EB" });
          applyVisual(out, { ...vis, fills: ["#E5E7EB"] });
        } else if (vis.stroke || vis.shadows.length || vis.opacity < 1) {
          Object.assign(out, { type: "frame", layout: "none", width: place.width, height: place.height });
          applyVisual(out, { ...vis, fills: [{ type: "image", url, fit }], clip: true });
        } else {
          Object.assign(out, { type: "image", url, fit, width: place.width, height: place.height });
          if (vis.radius !== undefined) out.radius = vis.radius;
        }
        return this.push(out);
      }
      case "svg": {
        const color = el.a["data-color"] && isColorValue(el.a["data-color"]) ? el.a["data-color"] : colorHex(el.s.color) ?? "#000000";
        const svg = (el.svg ?? "").replace(/currentColor/g, color.startsWith("#") ? color : "#000000");
        const out = this.common(item, parent, place, name ?? "Vector");
        Object.assign(out, { type: "svg", svg, width: r2(item.w), height: r2(item.h) });
        return this.push(out);
      }
      case "icon": {
        const icon = (el.icon ?? "").trim();
        if (!/^[a-z0-9-]+:[a-z0-9-]+$/.test(icon)) {
          this.note(`invalid icon id "${icon}" (use "<set>:<name>", e.g. lucide:check)`);
          return;
        }
        const out = this.common(item, parent, place, name ?? icon.split(":")[1]!);
        const hex = colorHex(el.s.color);
        const color = el.a["data-color"] && isColorValue(el.a["data-color"]) ? el.a["data-color"] : hex && this.binder.bind(hex, "text");
        const size = r2(Math.max(1, Math.min(item.w, item.h)));
        // With a design system, an icon is an instance of its icon component (made on demand), scaled to size.
        const asInstance = this.opts.iconInstances;
        if (asInstance) Object.assign(out, { type: "instance", componentId: `${asInstance.prefix}${icon}`, scale: r2(size / asInstance.size) });
        else Object.assign(out, { type: "icon", icon, size });
        if (color) out.color = color;
        if (vis.opacity < 1) out.opacity = vis.opacity;
        return this.push(out);
      }
      case "instance": {
        const { id: componentId, props } = el.component!;
        if (!componentId) return void this.note("<figma-instance> needs a component attribute");
        const out = this.common(item, parent, place, name ?? "Instance");
        let properties: Record<string, string | boolean> | undefined;
        if (props) {
          try {
            const parsed = JSON.parse(props) as Record<string, unknown>;
            properties = Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string" || typeof v === "boolean")) as Record<string, string | boolean>;
          } catch {
            this.note("<figma-instance> props must be JSON");
          }
        }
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
        return this.push(out);
      }
      case "field": {
        const f = el.field!;
        const check = f.type === "checkbox" || f.type === "radio";
        const out = this.common(item, parent, place, name ?? (check ? f.type : "Input"));
        const multiline = el.tag === "textarea";
        Object.assign(out, { type: "frame", layout: check ? "none" : "horizontal", width: place.width, height: place.height });
        applyVisual(out, check && !vis.stroke ? { ...vis, stroke: { color: "#9CA3AF", width: 1 }, radius: f.type === "radio" ? r2(item.w / 2) : 4 } : vis);
        const pad = pads(el);
        if (vis.borderStroke && !check) {
          const b = borders(el);
          for (let i = 0; i < 4; i++) pad[i] = Math.max(0, pad[i]! - b[i]!);
          out.strokeInLayout = true;
        }
        if (this.opts.snapSpacing) snapPads(pad);
        if (!check && pad.some((p) => p > 0)) out.padding = padValue(pad);
        if (!check && !multiline) out.crossAlign = "center";
        markComponent(out, el);
        this.push(out);
        if (check || !f.text) return;
        const runs: RawRun[] = [{ text: f.text, s: { ...el.s, color: f.color, "white-space": multiline ? "pre-wrap" : "nowrap" }, ...(el.a.class ? { c: el.a.class } : {}) }];
        const built = buildText(runs, (hex, classes) => this.binder.bind(hex, "text", classes));
        const text: Out = { id: this.newId({ ...item, el: undefined }), parent: out.id, name: built.text.slice(0, 40), type: "text", text: built.text, ...built.style };
        text.width = multiline && place.width !== "hug" ? "fill" : "hug";
        if (el.a["data-component"]) text.property = "Text";
        this.push(text);
        return;
      }
    }
  }
}

// ---------- token binding ----------

/** Which token to prefer when several share a color, per use. */
const ORDER: Record<"fill" | "text" | "stroke", string[]> = {
  fill: ["background", "card", "popover", "primary", "secondary", "muted", "accent", "destructive", "input", "border", "sidebar", "sidebar-primary", "sidebar-accent", "chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  text: ["foreground", "card-foreground", "popover-foreground", "muted-foreground", "primary-foreground", "secondary-foreground", "accent-foreground", "primary", "destructive", "sidebar-foreground"],
  stroke: ["border", "input", "ring", "primary", "destructive", "sidebar-border"],
};

/** Maps theme colors back to their tokens so converted layers bind to the file's variables. */
class Binder {
  private byHex = new Map<string, string[]>();

  constructor(
    tokens: Record<string, string>,
    private classTokens: Record<string, string>,
  ) {
    for (const [name, hex] of Object.entries(tokens)) {
      const key = hex.toUpperCase();
      this.byHex.set(key, [...(this.byHex.get(key) ?? []), name]);
    }
  }

  bind(hex: string, use: "fill" | "text" | "stroke", classes?: string): string {
    const key = hex.toUpperCase();
    let names = this.byHex.get(key);
    // An opacity modifier (bg-primary/10) keeps the token's color at a lower alpha: "$primary/10" binds the
    // variable with that paint opacity. Fully transparent colors stay plain (nothing to bind).
    let alpha = "";
    if (!names && key.length === 9 && !key.endsWith("00")) {
      names = this.byHex.get(key.slice(0, 7)) ?? this.byHex.get(`${key.slice(0, 7)}FF`);
      alpha = `/${Math.round((parseInt(key.slice(7), 16) / 255) * 100)}`;
    }
    if (!names) return hex;
    // A class naming the token wins (bg-card, border-input, or a kit class); later classes override earlier ones.
    let fromClass: string | undefined;
    const prefix = use === "fill" ? "bg-" : use === "stroke" ? "border-" : "text-";
    for (const c of (classes ?? "").split(/\s+/)) {
      const named = c.startsWith(prefix) ? c.slice(prefix.length).replace(/\/\d+$/, "") : use === "fill" ? this.classTokens[c] : undefined;
      if (named && names.includes(named)) fromClass = named;
    }
    return `$${fromClass ?? ORDER[use].find((t) => names.includes(t)) ?? names[0]}${alpha}`;
  }
}

// ---------- helpers ----------

interface Frame {
  id: string;
  auto: boolean;
  width: Sizing;
  height: Sizing;
}

interface Placement {
  width: Sizing;
  height: Sizing;
  absolute?: { x: number; y: number };
  extraPad?: Pad;
}

interface Fit {
  dir: Dir;
  frame: Frame;
  crossExtent: number;
  mainSizing: Sizing;
  crossSizing: Sizing;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

const meets = (a: RawRect, b: RawRect) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
const covers = (a: RawRect, b: RawRect) => a.x <= b.x + EPS && a.y <= b.y + EPS && a.x + a.w >= b.x + b.w - EPS && a.y + a.h >= b.y + b.h - EPS;

/** The one solid color painted behind rect (the topmost box covering it), or null when text, media, gradients or partial boxes show there. */
function solidBehind(root: BoxItem, rect: RawRect): string | null {
  const solid = (v: Visual) => (v.fills.length === 1 && typeof v.fills[0] === "string" && v.opacity >= 1 ? (v.fills[0] as string) : null);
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
const bump = (s: Sizing, by: number): Sizing => (typeof s === "number" && by ? r2(s + by) : s);
const start = (r: RawRect, axis: "x" | "y") => (axis === "x" ? r.x : r.y);
const end = (r: RawRect, axis: "x" | "y") => (axis === "x" ? r.x + r.w : r.y + r.h);
const sameRect = (a: RawRect, b: RawRect) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

const isColorValue = (v: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v) || (v.startsWith("$") && v.length > 1);

/** Snap padding to the Tailwind scale; sides that were (nearly) equal stay equal. */
function snapPads(pad: Pad) {
  for (const [a, b] of [[0, 2], [1, 3]] as const) {
    if (Math.abs(pad[a]! - pad[b]!) < 1.5) pad[a] = pad[b] = snapSpacing((pad[a]! + pad[b]!) / 2);
    else {
      pad[a] = snapSpacing(pad[a]!);
      pad[b] = snapSpacing(pad[b]!);
    }
  }
}

/** Border widths per side [top, right, bottom, left]. */
function borders(el: RawEl): Pad {
  const side = (n: string) => {
    const style = el.s[`border-${n}-style`];
    return style === "none" || style === "hidden" ? 0 : px(el.s[`border-${n}-width`]);
  };
  return [side("top"), side("right"), side("bottom"), side("left")];
}

/** data-component / data-variant on an element make its frame a main component (variant). */
function markComponent(out: Out, el: RawEl) {
  const name = el.a["data-component"]?.trim();
  if (!name) return;
  out.component = name;
  if (el.a["data-variant"]) out.variant = el.a["data-variant"];
}

/** Kit blocks with no component of their own: they become components only through data-shared. */
const KIT_BLOCKS = new Set(["ds-card", "ds-table", "ds-dialog", "ds-empty", "ds-menu", "ds-alert", "ds-toast", "ds-breadcrumb"]);

/** Every text in a box, in reading order. */
function textsOf(item: Item): string[] {
  if (item.k === "text") return [buildText(item.runs).text];
  if (item.k !== "box") return [];
  return [...item.flow, ...item.abs].flatMap(textsOf);
}

/** Every icon in a box, in reading order. */
function iconsOf(item: Item): string[] {
  if (item.k === "icon") return item.el.icon ? [item.el.icon.trim()] : [];
  if (item.k !== "box") return [];
  return [...item.flow, ...item.abs].flatMap(iconsOf);
}

/** A box that holds an icon, a label, or both (icon + label, label + icon, icon + label + icon). */
function withIcons(item: Item): InstanceInfo["icons"] | null {
  if (item.k !== "box" || item.abs.length || !item.flow.length || item.flow.length > 3) return null;
  const kinds = item.flow.map((f) => (f.k === "icon" && f.el.icon ? "i" : f.k === "text" ? "t" : "x")).join("");
  const icon = (f: Item | undefined) => (f?.k === "icon" ? f.el.icon!.trim() : undefined);
  const text = (f: Item | undefined) => (f?.k === "text" ? buildText(f.runs).text : "");
  if (kinds === "i") return { text: "", only: icon(item.flow[0]) };
  if (kinds === "it") return { text: text(item.flow[1]), leading: icon(item.flow[0]) };
  if (kinds === "ti") return { text: text(item.flow[0]), trailing: icon(item.flow[1]) };
  if (kinds === "iti") return { text: text(item.flow[1]), leading: icon(item.flow[0]), trailing: icon(item.flow[2]) };
  return null;
}

/** Text of an item that holds only text. */
function plainText(item: Item): string | null {
  if (item.k === "text") return buildText(item.runs).text;
  if (item.k !== "box") return null;
  if (item.abs.length) return null;
  if (!item.flow.length) return "";
  const only = item.flow[0]!;
  return item.flow.length === 1 && only.k === "text" ? buildText(only.runs).text : null;
}

/** CSS padding + border width: the content box offset used for geometry. */
function pads(el: RawEl): Pad {
  const side = (n: string) => {
    const style = el.s[`border-${n}-style`];
    return px(el.s[`padding-${n}`]) + (style === "none" || style === "hidden" ? 0 : px(el.s[`border-${n}-width`]));
  };
  return [side("top"), side("right"), side("bottom"), side("left")];
}

function padValue(p: Pad): number | number[] {
  const v = p.map(r2);
  return v.every((x) => x === v[0]) ? v[0]! : v;
}

function hasVisuals(v: Visual): boolean {
  return !!(v.fills.length || v.stroke || v.shadows.length || v.blur || v.backdrop || v.opacity < 0.999 || v.clip);
}

function applyVisual(out: Out, v: Visual) {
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

/** Does a box have flow children spanning its full content width (blocks, images, wrapped text)? */
function stretchesKids(item: BoxItem): boolean {
  const contentW = item.w - item.pad[1] - item.pad[3];
  return item.flow.some((f) => Math.abs(f.w - contentW) < EPS && !(f.k === "text" && f.lines === 1) && f.k !== "icon");
}

const truncates = (s: RawStyle) => s["white-space"] === "nowrap" && s["text-overflow"] === "ellipsis";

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
function crossAlignOf(item: Item, axis: "x" | "y", c0: number, c1: number): "start" | "center" | "end" | "stretch" | "any" {
  const before = start(item, axis) - c0;
  const after = c1 - end(item, axis);
  if (Math.abs(before) < EPS && Math.abs(after) < EPS) {
    if (item.k === "text" && item.lines === 1) return "any";
    return "stretch";
  }
  if (Math.abs(before - after) < 1.5) return "center";
  return before < after ? "start" : "end";
}

function layerName(el: RawEl): string {
  if (el.a["aria-label"]) return el.a["aria-label"];
  const names: Record<string, string> = {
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
  return names[el.tag] ?? "Frame";
}

// ---------- text ----------

interface TextStyle {
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  italic?: boolean;
  color: string | Gradient;
  decoration?: "underline" | "strikethrough";
  letterSpacing?: number;
}

function runStyle(s: RawStyle, bind: (hex: string, classes?: string) => string = (h) => h, classes?: string): TextStyle {
  const clipText = s["background-clip"] === "text" || s["-webkit-background-clip"] === "text";
  let color: string | Gradient | undefined;
  if (clipText) {
    const g = parseBackgroundImage(s["background-image"], { w: 100, h: 100 }).find((l) => l.type === "linear" || l.type === "radial");
    if (g) color = g as Gradient;
  }
  if (!color) {
    const fill = s["-webkit-text-fill-color"];
    const parsed = parseColor(fill && fill !== s.color && colorHex(fill) ? fill : s.color ?? "#000");
    color = bind(parsed ? toHex(parsed) : "#000000", classes);
  }
  const style: TextStyle = {
    fontFamily: primaryFamily(s["font-family"]),
    fontWeight: Math.min(900, Math.max(100, Math.round((parseInt(s["font-weight"] ?? "400", 10) || 400) / 100) * 100)),
    fontSize: r2(Math.max(1, px(s["font-size"]) || 16)),
    color,
  };
  if (s["font-style"] === "italic" || s["font-style"]?.startsWith("oblique")) style.italic = true;
  const deco = s["text-decoration-line"] ?? "";
  if (deco.includes("underline")) style.decoration = "underline";
  else if (deco.includes("line-through")) style.decoration = "strikethrough";
  const ls = px(s["letter-spacing"]);
  if (ls) style.letterSpacing = r2(ls);
  return style;
}

const sameStyle = (a: TextStyle, b: TextStyle) => JSON.stringify(a) === JSON.stringify(b);

/** Runs → text with CSS whitespace collapsing, the dominant style, and spans for the rest. */
export function buildText(runs: RawRun[], bind?: (hex: string, classes?: string) => string): { text: string; style: Out; spans: Out[] } {
  const styles: TextStyle[] = [];
  const chars: { ch: string; st: number; pre: boolean }[] = [];
  for (const run of runs) {
    const style = runStyle(run.s, bind, run.c);
    let st = styles.findIndex((s) => sameStyle(s, style));
    if (st < 0) st = styles.push(style) - 1;
    const ws = run.s["white-space"] ?? "normal";
    const pre = ws.startsWith("pre") || ws === "break-spaces";
    const text = run.br ? "\n" : pre ? run.text.replace(/\r\n?/g, "\n") : run.text.replace(/[\t\n\r\f ]+/g, " ");
    for (const ch of text) {
      if (!pre && ch === " " && (!chars.length || chars.at(-1)!.ch === " " || chars.at(-1)!.ch === "\n")) continue;
      chars.push({ ch, st, pre: pre || !!run.br });
    }
  }
  // Collapsible spaces at line ends and at the end disappear, as in CSS.
  const kept = chars.filter((c, i) => !(c.ch === " " && !c.pre && (i === chars.length - 1 || chars[i + 1]!.ch === "\n")));
  while (kept.length && kept.at(-1)!.ch === " " && !kept.at(-1)!.pre) kept.pop();
  const text = kept.map((c) => c.ch).join("");

  const weight = new Map<number, number>();
  for (const c of kept) if (c.ch.trim()) weight.set(c.st, (weight.get(c.st) ?? 0) + 1);
  const mainIdx = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const main = styles[mainIdx] ?? runStyle({});
  const spans: Out[] = [];
  let offset = 0;
  let i = 0;
  // Offsets are UTF-16 code units (what Figma's text ranges use).
  while (i < kept.length) {
    const st = kept[i]!.st;
    let j = i;
    let len = 0;
    while (j < kept.length && kept[j]!.st === st) len += kept[j++]!.ch.length;
    if (st !== mainIdx && kept.slice(i, j).some((c) => c.ch.trim())) {
      const s = styles[st]!;
      const diff: Out = {};
      for (const k of ["fontFamily", "fontWeight", "fontSize", "italic", "color", "decoration", "letterSpacing"] as const) {
        if (JSON.stringify(s[k]) !== JSON.stringify(main[k])) diff[k] = s[k] ?? (k === "italic" ? false : k === "decoration" ? "none" : k === "letterSpacing" ? 0 : undefined);
      }
      if (Object.keys(diff).length) spans.push({ start: offset, end: offset + len, ...diff });
    }
    offset += len;
    i = j;
  }
  const style: Out = { fontFamily: main.fontFamily, fontWeight: main.fontWeight, fontSize: main.fontSize, color: main.color };
  if (main.italic) style.italic = true;
  if (main.decoration) style.decoration = main.decoration;
  if (main.letterSpacing) style.letterSpacing = main.letterSpacing;
  return { text, style, spans: spans.slice(0, 200) };
}
