import { gradientSpec, toHex, type GradientSpec } from "./color";
import { LINK_KEY } from "./flow";
import { isItalic, weightOf } from "./fonts";

/**
 * Canvas → DSL. Output mirrors the render DSL (ids are Figma ids) so the model
 * can read existing work and send back an edited subtree with replaceId, or
 * change single properties with update. Colors bound to variables or styles are
 * reported as "$name" so round-trips keep the binding.
 * Node types the DSL cannot express are reported as { type: "unsupported" }.
 */

const MAX_NODES = 400;
const MAX_TEXT = 2000;

type Out = Record<string, unknown>;

/**
 * Style and variable names by id, looked up once per call: a selection binds the same few tokens on most
 * of its layers, and each lookup is an async round trip.
 */
class Names {
  private styles = new Map<string, Promise<string | undefined>>();
  private variables = new Map<string, Promise<string | undefined>>();

  style(id: string): Promise<string | undefined> {
    let name = this.styles.get(id);
    if (!name) {
      name = figma.getStyleByIdAsync(id).then((s) => s?.name);
      this.styles.set(id, name);
    }
    return name;
  }

  variable(id: string): Promise<string | undefined> {
    let name = this.variables.get(id);
    if (!name) {
      name = figma.variables.getVariableByIdAsync(id).then((v) => v?.name);
      this.variables.set(id, name);
    }
    return name;
  }
}

/** The Figma triggers and navigations `prototype` writes, read back under their DSL names. */
const TRIGGER_NAMES: Record<string, string> = {
  ON_CLICK: "click",
  ON_HOVER: "hover",
  ON_PRESS: "press",
  ON_DRAG: "drag",
  AFTER_TIMEOUT: "after-delay",
  MOUSE_ENTER: "mouse-enter",
  MOUSE_LEAVE: "mouse-leave",
  MOUSE_DOWN: "mouse-down",
  MOUSE_UP: "mouse-up",
  ON_KEY_DOWN: "key",
};
const ACTION_NAMES: Record<string, string> = {
  NAVIGATE: "navigate",
  OVERLAY: "overlay",
  SWAP: "swap",
  SCROLL_TO: "scroll-to",
  CHANGE_TO: "change-to",
};
const MAX_INTERACTIONS = 60;

/**
 * What the selected layers already do when the prototype runs, in the shape `prototype` takes back.
 * Without this the model is blind to any wiring it did not make in the turn it is in: it cannot
 * change where a button goes, remove an overlay or review a flow, and a redraw keeps interactions
 * (`keep-proto.ts`) that nothing can then edit.
 */
async function interactionsOf(nodes: SceneNode[]): Promise<Out[]> {
  const out: Out[] = [];
  for (const node of nodes) {
    if (!("reactions" in node)) continue;
    for (const r of (node as SceneNode & ReactionMixin).reactions) {
      const trigger = r.trigger && TRIGGER_NAMES[r.trigger.type];
      if (!trigger) continue;
      for (const a of r.actions ?? []) {
        if (out.length >= MAX_INTERACTIONS) return out;
        const action =
          a.type === "NODE"
            ? ACTION_NAMES[a.navigation ?? "NAVIGATE"]
            : a.type === "BACK"
              ? "back"
              : a.type === "CLOSE"
                ? "close"
                : a.type === "URL"
                  ? "url"
                  : a.type === "SET_VARIABLE_MODE"
                    ? "set-mode"
                    : undefined;
        if (!action) continue;
        const target =
          a.type === "NODE" && a.destinationId ? await figma.getNodeByIdAsync(a.destinationId).catch(() => null) : null;
        out.push({
          nodeId: node.id,
          layer: node.name.slice(0, 50),
          trigger,
          action,
          ...(r.trigger?.type === "AFTER_TIMEOUT" ? { delayMs: Math.round(r.trigger.timeout * 1000) } : {}),
          ...(a.type === "NODE" && a.destinationId ? { targetId: a.destinationId } : {}),
          ...(target ? { target: target.name.slice(0, 50) } : {}),
          ...(a.type === "URL" ? { url: a.url } : {}),
        });
      }
    }
  }
  return out;
}

export async function serializeSelection(
  ids?: string[],
): Promise<{ nodes: Out[]; truncated: boolean; interactions?: Out[]; note?: string }> {
  const selection = ids?.length
    ? ((await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))).filter(
        (n) => n && n.type !== "PAGE" && n.type !== "DOCUMENT",
      ) as SceneNode[])
    : figma.currentPage.selection;
  if (!selection.length)
    return {
      nodes: [],
      truncated: false,
      note: ids?.length ? "None of these layers were found." : "Nothing is selected.",
    };
  const nodes: Out[] = [];
  const names = new Names();
  const reactive: SceneNode[] = [];
  let truncated = false;

  const walk = async (node: SceneNode, parent: string | null) => {
    if (nodes.length >= MAX_NODES) {
      truncated = true;
      return;
    }
    nodes.push(await toDsl(node, parent, names));
    if ("reactions" in node && (node as SceneNode & ReactionMixin).reactions.length) reactive.push(node);
    if ("children" in node && node.type !== "INSTANCE") {
      for (const child of node.children) await walk(child, node.id);
    }
  };
  for (const node of selection) await walk(node, null);
  const interactions = await interactionsOf(reactive);
  return { nodes, truncated, ...(interactions.length ? { interactions } : {}) };
}

async function toDsl(node: SceneNode, parent: string | null, names: Names): Promise<Out> {
  const base: Out = { id: node.id, parent, name: node.name };
  if ("opacity" in node && node.opacity < 1) base.opacity = round(node.opacity, 2);
  if (!node.visible) base.visible = false;
  // Inside a main component: the properties that show/hide this layer or swap it (read back as written).
  const refs = "componentPropertyReferences" in node ? node.componentPropertyReferences : null;
  if (refs?.visible) base.toggle = refs.visible.split("#")[0];
  // The flow page this layer navigates to, so an edited screen is sent back still wired.
  const link = node.getPluginData(LINK_KEY);
  if (link) base.link = link;
  if (refs?.mainComponent && node.type === "INSTANCE") base.swap = refs.mainComponent.split("#")[0];
  const parentNode = node.parent;
  const absolute = "layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE";
  if (absolute) base.position = "absolute";
  // Fixed layers are the parent's last numberOfFixedChildren children.
  if (parentNode && "numberOfFixedChildren" in parentNode && parentNode.numberOfFixedChildren > 0) {
    const kids = (parentNode as FrameNode).children;
    if (kids.indexOf(node) >= kids.length - parentNode.numberOfFixedChildren) base.fixed = true;
  }
  // A grid child names its cell instead of a position.
  if (parentNode && "layoutMode" in parentNode && parentNode.layoutMode === "GRID" && !absolute) {
    const cell = node as FrameNode;
    base.row = cell.gridRowAnchorIndex;
    base.column = cell.gridColumnAnchorIndex;
    if (cell.gridRowSpan > 1) base.rowSpan = cell.gridRowSpan;
    if (cell.gridColumnSpan > 1) base.columnSpan = cell.gridColumnSpan;
  }
  if (parent && parentNode && "layoutMode" in parentNode && (parentNode.layoutMode === "NONE" || absolute)) {
    base.x = Math.round(node.x);
    base.y = Math.round(node.y);
    // Figma turns a layer counterclockwise around that x/y; the DSL counts clockwise, like CSS.
    if ("rotation" in node && Math.abs(node.rotation) > 0.01) base.rotation = round(-node.rotation, 1);
  }

  switch (node.type) {
    case "INSTANCE": {
      const main = await node.getMainComponentAsync();
      const owner = main?.parent?.type === "COMPONENT_SET" ? main.parent : main;
      const properties = Object.fromEntries(Object.entries(node.componentProperties).map(([k, v]) => [k, v.value]));
      return {
        ...base,
        type: "instance",
        componentId: owner?.id,
        component: owner?.name,
        properties,
        width: sizing(node, "width"),
        height: sizing(node, "height"),
        note: "Component instance; children omitted. Change it via properties.",
      };
    }
    case "FRAME":
    case "COMPONENT":
    case "COMPONENT_SET": {
      const f = node as FrameNode;
      const out: Out = { ...base, type: "frame" };
      if (node.type !== "FRAME") out.figmaType = node.type;
      out.layout =
        f.layoutMode === "NONE"
          ? "none"
          : f.layoutMode === "VERTICAL"
            ? "vertical"
            : f.layoutMode === "GRID"
              ? "grid"
              : "horizontal";
      if (f.layoutMode === "GRID" && node.type !== "COMPONENT_SET") {
        const grid = f as FrameNode;
        out.columns = grid.gridColumnCount;
        if (grid.gridRowGap) out.gap = grid.gridRowGap;
        if (grid.gridColumnGap !== grid.gridRowGap) out.columnGap = grid.gridColumnGap;
        const pad = [f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft];
        if (pad.some(Boolean)) out.padding = pad.every((v) => v === pad[0]) ? pad[0] : pad;
        out.columnSizes = grid.gridColumnSizes.map(track);
        out.rowSizes = grid.gridRowSizes.map(track);
      } else if (f.layoutMode !== "NONE") {
        if (f.itemSpacing) out.gap = f.itemSpacing;
        const pad = [f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft];
        if (pad.some(Boolean)) out.padding = pad.every((p) => p === pad[0]) ? pad[0] : pad;
        out.mainAlign =
          ({ MIN: "start", CENTER: "center", MAX: "end" } as Record<string, string>)[f.primaryAxisAlignItems] ??
          "space-between";
        out.crossAlign =
          ({ MIN: "start", CENTER: "center", MAX: "end" } as Record<string, string>)[f.counterAxisAlignItems] ??
          "start";
        if (f.layoutWrap === "WRAP") out.wrap = true;
      }
      out.width = sizing(f, "width");
      out.height = sizing(f, "height");
      await shapeStyle(f, out, names);
      effectsOf(f, out);
      if (f.clipsContent) out.clip = true;
      if (f.overflowDirection && f.overflowDirection !== "NONE") out.scroll = f.overflowDirection.toLowerCase();
      if (f.layoutMode !== "NONE" && f.strokesIncludedInLayout) out.strokeInLayout = true;
      if (typeof f.effectStyleId === "string" && f.effectStyleId) {
        const style = await names.style(f.effectStyleId);
        if (style) out.effectStyle = style;
      }
      if (typeof f.gridStyleId === "string" && f.gridStyleId) {
        const style = await names.style(f.gridStyleId);
        if (style) out.gridStyle = style;
      }
      return out;
    }
    case "GROUP":
      return {
        ...base,
        type: "frame",
        figmaType: "GROUP",
        layout: "none",
        width: Math.round(node.width),
        height: Math.round(node.height),
      };
    case "TEXT": {
      const t = node;
      const out: Out = { ...base, type: "text", text: t.characters.slice(0, MAX_TEXT) };
      if (typeof t.textStyleId === "string" && t.textStyleId) {
        const style = await names.style(t.textStyleId);
        if (style) out.textStyle = style;
      }
      await textStyleOf(t, out, names);
      if (t.textAlignHorizontal !== "LEFT" && t.textAlignHorizontal !== "JUSTIFIED") {
        out.align = t.textAlignHorizontal.toLowerCase();
      }
      if (t.lineHeight !== figma.mixed && t.lineHeight.unit === "PIXELS") out.lineHeight = t.lineHeight.value;
      const textCase = t.textCase !== figma.mixed ? TEXT_CASE[t.textCase] : undefined;
      if (textCase) out.textCase = textCase;
      if (t.textTruncation === "ENDING" && t.maxLines) out.maxLines = t.maxLines;
      out.width = t.textAutoResize === "WIDTH_AND_HEIGHT" ? "hug" : sizing(t, "width");
      effectsOf(t, out);
      return out;
    }
    case "RECTANGLE":
    case "ELLIPSE": {
      const hasImage = Array.isArray(node.fills) && (node.fills as Paint[]).some((p) => p.type === "IMAGE");
      const out: Out = {
        ...base,
        type: node.type === "RECTANGLE" ? "rect" : "ellipse",
        width: sizing(node, "width"),
        height: sizing(node, "height"),
      };
      const src = node.getPluginData("9design:src");
      if (hasImage && src) {
        // Drawn by 9design from a URL: read back as an image node, so a rewrite keeps the picture.
        const fill = (node.fills as Paint[]).find((p): p is ImagePaint => p.type === "IMAGE");
        const img: Out = { ...base, type: "image", url: src, width: out.width, height: out.height };
        if (fill?.scaleMode === "FIT") img.fit = "fit";
        if (node.type === "RECTANGLE" && node.cornerRadius !== figma.mixed && node.cornerRadius)
          img.radius = node.cornerRadius;
        return img;
      }
      await shapeStyle(node, out, names);
      if (hasImage) out.note = "Has an image fill. Keep it, or re-create it as an image node with a new url.";
      return out;
    }
    default:
      return {
        ...base,
        type: "unsupported",
        figmaType: node.type,
        width: Math.round(node.width),
        height: Math.round(node.height),
        note: "Cannot be re-created from DSL; keep as-is or redraw it as an svg/icon node.",
      };
  }
}

type Fill = string | GradientSpec;

const TEXT_CASE: Partial<Record<TextCase, string>> = { UPPER: "upper", LOWER: "lower", TITLE: "title" };

/** "$style name" or "$variable name" when the paints are bound to a token. */
async function tokenOf(
  node: SceneNode & MinimalFillsMixin & MinimalStrokesMixin,
  field: "fills" | "strokes",
  names: Names,
): Promise<string | undefined> {
  const styleId = field === "fills" ? (node as GeometryMixin).fillStyleId : node.strokeStyleId;
  if (typeof styleId === "string" && styleId) {
    const style = await names.style(styleId);
    if (style) return `$${style}`;
  }
  const bound = (node.boundVariables as Record<string, VariableAlias[] | undefined> | undefined)?.[field]?.[0];
  if (bound) {
    const variable = await names.variable(bound.id);
    // A paint opacity under 1 is Tailwind's opacity modifier: "$primary/10".
    const paint = (node[field] as Paint[] | PluginAPI["mixed"])?.[0 as never] as Paint | undefined;
    const opacity =
      paint && paint.opacity !== undefined && paint.opacity < 0.995 ? `/${Math.round(paint.opacity * 100)}` : "";
    if (variable) return `$${variable}${opacity}`;
  }
  return undefined;
}

/** Visible solid and gradient paints as DSL fills (images are reported separately). */
function paintsToFills(paints: ReadonlyArray<Paint> | PluginAPI["mixed"]): { fills: Fill[]; image: boolean } {
  const fills: Fill[] = [];
  let image = false;
  if (!Array.isArray(paints)) return { fills, image };
  for (const p of paints as ReadonlyArray<Paint>) {
    if (p.visible === false) continue;
    if (p.type === "SOLID") fills.push(toHex(p.color, p.opacity ?? 1));
    else if (p.type === "IMAGE") image = true;
    else {
      const g = gradientSpec(p as GradientPaint);
      if (g) fills.push(g);
    }
  }
  return { fills, image };
}

/** fill (a token, one paint or a list), radius and stroke of frames and shapes. */
async function shapeStyle(
  node: FrameNode | RectangleNode | EllipseNode | ComponentNode | ComponentSetNode,
  out: Out,
  names: Names,
) {
  const token = await tokenOf(node, "fills", names);
  const { fills, image } = paintsToFills(node.fills);
  if (token) out.fill = token;
  else if (fills.length) out.fill = fills.length === 1 ? fills[0] : fills;
  if (image && node.type !== "RECTANGLE" && node.type !== "ELLIPSE") {
    out.note = "Has an image fill (omitted from fill). Keep it, or set a new image fill with a url.";
  }

  if ("topLeftRadius" in node) {
    if (node.cornerRadius === figma.mixed) {
      out.radius = [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius];
    } else if (node.cornerRadius) out.radius = node.cornerRadius;
  }

  const strokeToken = await tokenOf(node, "strokes", names);
  const strokeColor = strokeToken ?? paintsToFills(node.strokes).fills.find((f): f is string => typeof f === "string");
  if (!strokeColor) return;
  const sides =
    "strokeTopWeight" in node
      ? [node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight]
      : null;
  const width = node.strokeWeight === figma.mixed ? sides : node.strokeWeight;
  if (!width || (typeof width === "number" && width <= 0)) return;
  const stroke: Out = { color: strokeColor, width };
  if (node.strokeAlign !== "INSIDE") stroke.align = node.strokeAlign.toLowerCase();
  if (node.dashPattern.length) stroke.dash = [...node.dashPattern];
  out.stroke = stroke;
}

/** Shadows (top first, like CSS), layer blur and background blur. */
function effectsOf(node: SceneNode & BlendMixin, out: Out) {
  const shadows: Out[] = [];
  for (const e of node.effects) {
    if (!e.visible) continue;
    if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
      const s: Out = { color: toHex(e.color, e.color.a), x: e.offset.x, y: e.offset.y, blur: e.radius };
      if (e.spread) s.spread = e.spread;
      if (e.type === "INNER_SHADOW") s.inset = true;
      shadows.unshift(s);
    } else if (e.type === "LAYER_BLUR") out.blur = e.radius;
    else if (e.type === "BACKGROUND_BLUR") out.backdropBlur = e.radius;
  }
  if (shadows.length) out.shadow = shadows.length === 1 ? shadows[0] : shadows;
}

const SEGMENT_FIELDS = ["fontName", "fontSize", "fills", "textDecoration", "letterSpacing"] as const;
type Segment = Pick<StyledTextSegment, (typeof SEGMENT_FIELDS)[number] | "characters" | "start" | "end">;

function segmentStyle(seg: Segment): Out {
  const style: Out = { fontFamily: seg.fontName.family, fontWeight: weightOf(seg.fontName), fontSize: seg.fontSize };
  if (isItalic(seg.fontName)) style.italic = true;
  const { fills } = paintsToFills(seg.fills);
  if (fills.length) style.color = fills[0];
  if (seg.textDecoration !== "NONE") style.decoration = seg.textDecoration.toLowerCase();
  const ls = seg.letterSpacing;
  if (ls.value) style.letterSpacing = ls.unit === "PIXELS" ? ls.value : round((ls.value / 100) * seg.fontSize, 2);
  return style;
}

/** Defaults a span must state to undo a base style it does not share. */
const SPAN_RESET: Out = { italic: false, decoration: "none", letterSpacing: 0 };

/** Font, color and decoration; mixed styles become the longest run's style plus spans for the rest. */
async function textStyleOf(t: TextNode, out: Out, names: Names) {
  const segments = t.characters.length ? (t.getStyledTextSegments([...SEGMENT_FIELDS]) as Segment[]) : [];
  const token = await tokenOf(t, "fills", names);
  if (!segments.length) {
    if (t.fontName !== figma.mixed)
      Object.assign(out, { fontFamily: t.fontName.family, fontWeight: weightOf(t.fontName) });
    if (typeof t.fontSize === "number") out.fontSize = t.fontSize;
    if (token) out.color = token;
    return;
  }
  const main = segments.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
  const base = segmentStyle(main);
  Object.assign(out, base);
  if (token && segments.length === 1) out.color = token;
  if (segments.length === 1) return;
  const spans: Out[] = [];
  for (const seg of segments) {
    if (seg === main || seg.start >= MAX_TEXT) continue;
    const style = segmentStyle(seg);
    const diff: Out = {};
    for (const [k, v] of Object.entries(style)) if (JSON.stringify(v) !== JSON.stringify(base[k])) diff[k] = v;
    for (const k of Object.keys(SPAN_RESET))
      if (base[k] !== undefined && style[k] === undefined) diff[k] = SPAN_RESET[k];
    if (Object.keys(diff).length) spans.push({ start: seg.start, end: Math.min(seg.end, MAX_TEXT), ...diff });
  }
  if (spans.length) out.spans = spans;
}

function sizing(node: SceneNode, axis: "width" | "height"): number | "fill" | "hug" {
  const prop = axis === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical";
  const mode = (node as FrameNode)[prop];
  if (mode === "FILL") return "fill";
  if (mode === "HUG") return "hug";
  return Math.round(node[axis]);
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** A grid track as the DSL names it: pixels, "fill" (1fr) or "hug". */
const track = (t: GridTrackSize) => (t.type === "FIXED" ? round(t.value ?? 0, 2) : t.type === "FLEX" ? "fill" : "hug");
