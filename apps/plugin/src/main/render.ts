import type { DslNode, RenderInput } from "@9design/shared";
import { solid } from "./color";
import { fontKey, loadFonts } from "./fonts";

type Size = number | "fill" | "hug";
type FrameSpec = Extract<DslNode, { type: "frame" }>;

export interface RenderResult {
  rootId: string;
  /** DSL id → Figma node id */
  created: Record<string, string>;
  warnings: string[];
}

let lastRenderedId: string | null = null;
export const getLastRenderedId = () => lastRenderedId;

const MAIN_ALIGN = { start: "MIN", center: "CENTER", end: "MAX", "space-between": "SPACE_BETWEEN" } as const;
const CROSS_ALIGN = { start: "MIN", center: "CENTER", end: "MAX" } as const;
const TEXT_ALIGN = { left: "LEFT", center: "CENTER", right: "RIGHT" } as const;

export async function render(input: RenderInput): Promise<RenderResult> {
  const warnings: string[] = [];
  const { nodes } = input;
  const rootSpec = validateTree(nodes);
  const fonts = await loadFonts(nodes, warnings);

  const created = new Map<string, SceneNode>();
  let root: SceneNode | null = null;
  try {
    // 1. Create every node and build the hierarchy.
    for (const spec of nodes) {
      const node = create(spec, fonts, warnings);
      created.set(spec.id, node);
      if (spec.parent) (created.get(spec.parent) as FrameNode).appendChild(node);
      else root = node;
    }
    // 2. Put the root in place (replacing or next to existing content) so
    //    sizing below can see whether it sits in an auto-layout parent.
    await place(root!, input.replaceId, warnings);
    // 3. Sizing must run after nodes are attached to their auto-layout parents.
    for (const spec of nodes) applySizing(created.get(spec.id)!, spec, warnings);
  } catch (err) {
    root?.remove();
    throw err;
  }

  root!.setPluginData("9design:generated", "1");
  figma.currentPage.selection = [root!];
  figma.viewport.scrollAndZoomIntoView([root!]);
  lastRenderedId = root!.id;

  return {
    rootId: root!.id,
    created: Object.fromEntries([...created].map(([id, n]) => [id, n.id])),
    warnings,
  };
}

function validateTree(nodes: DslNode[]): DslNode {
  const seen = new Map<string, DslNode>();
  const roots: DslNode[] = [];
  for (const n of nodes) {
    if (seen.has(n.id)) throw new Error(`Duplicate id "${n.id}"`);
    if (n.parent) {
      const parent = seen.get(n.parent);
      if (!parent) throw new Error(`Parent "${n.parent}" of "${n.id}" must appear earlier in the list`);
      if (parent.type !== "frame") throw new Error(`Parent "${n.parent}" of "${n.id}" must be a frame`);
    } else {
      roots.push(n);
    }
    seen.set(n.id, n);
  }
  if (roots.length !== 1) throw new Error(`Expected exactly one root node, got ${roots.length}`);
  return roots[0]!;
}

function create(spec: DslNode, fonts: Map<string, FontName>, warnings: string[]): SceneNode {
  let node: SceneNode;
  switch (spec.type) {
    case "frame":
      node = createFrame(spec, warnings);
      break;
    case "text": {
      const t = figma.createText();
      t.fontName = fonts.get(fontKey(spec.fontFamily ?? "Inter", spec.fontWeight ?? 400))!;
      t.characters = spec.text;
      t.fontSize = spec.fontSize ?? 16;
      t.fills = paints(spec.color ?? "#111111", spec.id, warnings);
      if (spec.align) t.textAlignHorizontal = TEXT_ALIGN[spec.align];
      if (spec.lineHeight) t.lineHeight = { value: spec.lineHeight, unit: "PIXELS" };
      if (spec.letterSpacing !== undefined) t.letterSpacing = { value: spec.letterSpacing, unit: "PIXELS" };
      node = t;
      break;
    }
    case "rect":
    case "ellipse": {
      const s = spec.type === "rect" ? figma.createRectangle() : figma.createEllipse();
      s.resize(typeof spec.width === "number" ? spec.width : 100, typeof spec.height === "number" ? spec.height : 100);
      s.fills = spec.fill ? paints(spec.fill, spec.id, warnings) : [];
      if (spec.radius !== undefined && s.type === "RECTANGLE") s.cornerRadius = spec.radius;
      if (spec.stroke) applyStroke(s, spec.stroke, spec.id, warnings);
      node = s;
      break;
    }
    case "svg":
      node = createSvg(spec, warnings);
      break;
  }
  node.name = spec.name ?? spec.id;
  if (spec.opacity !== undefined && "opacity" in node) node.opacity = spec.opacity;
  return node;
}

function createFrame(spec: FrameSpec, warnings: string[]): FrameNode {
  const f = figma.createFrame();
  f.fills = spec.fill ? paints(spec.fill, spec.id, warnings) : [];
  f.clipsContent = spec.clip ?? false;
  const layout = spec.layout ?? "vertical";
  if (layout !== "none") {
    f.layoutMode = layout === "vertical" ? "VERTICAL" : "HORIZONTAL";
    f.itemSpacing = spec.gap ?? 0;
    if (spec.mainAlign) f.primaryAxisAlignItems = MAIN_ALIGN[spec.mainAlign];
    if (spec.crossAlign) f.counterAxisAlignItems = CROSS_ALIGN[spec.crossAlign];
    const p = spec.padding ?? 0;
    const [top, right, bottom, left] = typeof p === "number" ? [p, p, p, p] : p;
    Object.assign(f, { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left });
  }
  if (spec.radius !== undefined) f.cornerRadius = spec.radius;
  if (spec.stroke) applyStroke(f, spec.stroke, spec.id, warnings);
  if (spec.shadow) {
    const c = solid(spec.shadow.color);
    if (c) {
      f.effects = [
        {
          type: "DROP_SHADOW",
          color: { ...c.color, a: c.opacity ?? 1 },
          offset: { x: spec.shadow.x, y: spec.shadow.y },
          radius: spec.shadow.blur,
          spread: spec.shadow.spread ?? 0,
          visible: true,
          blendMode: "NORMAL",
        },
      ];
    }
  }
  return f;
}

function createSvg(spec: Extract<DslNode, { type: "svg" }>, warnings: string[]): SceneNode {
  let node: FrameNode;
  try {
    node = figma.createNodeFromSvg(spec.svg);
  } catch {
    warnings.push(`Invalid SVG in "${spec.id}"; inserted a placeholder.`);
    const r = figma.createRectangle();
    r.resize(spec.width ?? 24, spec.height ?? 24);
    return r;
  }
  node.fills = [];
  if (spec.color) {
    const paint = solid(spec.color);
    if (paint) {
      for (const v of node.findAll((n) => "fills" in n) as (SceneNode & GeometryMixin)[]) {
        if (Array.isArray(v.fills) && v.fills.length) v.fills = [paint];
        if (v.strokes.length) v.strokes = [paint];
      }
    }
  }
  if (spec.width || spec.height) node.resize(spec.width ?? node.width, spec.height ?? node.height);
  return node;
}

function applyStroke(node: GeometryMixin & MinimalStrokesMixin, stroke: { color: string; width: number }, id: string, warnings: string[]) {
  node.strokes = paints(stroke.color, id, warnings);
  node.strokeWeight = stroke.width;
  if ("strokeAlign" in node) (node as RectangleNode).strokeAlign = "INSIDE";
}

function paints(hex: string, id: string, warnings: string[]): Paint[] {
  const p = solid(hex);
  if (!p) warnings.push(`Invalid color "${hex}" on "${id}"`);
  return p ? [p] : [];
}

async function place(root: SceneNode, replaceId: string | undefined, warnings: string[]) {
  if (replaceId) {
    const old = await figma.getNodeByIdAsync(replaceId);
    if (old && old.type !== "DOCUMENT" && old.type !== "PAGE" && old.parent) {
      const parent = old.parent as BaseNode & ChildrenMixin;
      const oldScene = old as SceneNode;
      parent.insertChild(parent.children.indexOf(oldScene), root);
      if (!isAutoLayout(parent)) {
        root.x = oldScene.x;
        root.y = oldScene.y;
      }
      old.remove();
      return;
    }
    warnings.push(`replaceId "${replaceId}" was not found; created a new design instead.`);
  }

  // New design: to the right of everything on the page, aligned to the top.
  const page = figma.currentPage;
  const others = page.children.filter((c) => c.id !== root.id);
  if (others.length) {
    root.x = Math.max(...others.map((c) => c.x + c.width)) + 120;
    root.y = Math.min(...others.map((c) => c.y));
  } else {
    root.x = Math.round(figma.viewport.center.x - root.width / 2);
    root.y = Math.round(figma.viewport.center.y - root.height / 2);
  }
}

function isAutoLayout(node: BaseNode | null): boolean {
  return !!node && "layoutMode" in node && (node as FrameNode).layoutMode !== "NONE";
}

function applySizing(node: SceneNode, spec: DslNode, warnings: string[]) {
  const parentAuto = isAutoLayout(node.parent);
  if (!parentAuto && node.parent && node.parent.type !== "PAGE" && (spec.x !== undefined || spec.y !== undefined)) {
    node.x = spec.x ?? node.x;
    node.y = spec.y ?? node.y;
  }

  if (spec.type === "text") {
    const t = node as TextNode;
    const width: Size = spec.width ?? "hug";
    if (width === "hug") t.textAutoResize = "WIDTH_AND_HEIGHT";
    else {
      setAxis(t, "width", width, parentAuto, spec.id, warnings);
      t.textAutoResize = "HEIGHT";
    }
    return;
  }

  if (spec.type === "frame") {
    const auto = (spec.layout ?? "vertical") !== "none";
    setAxis(node, "width", spec.width ?? (auto ? "hug" : undefined), parentAuto, spec.id, warnings);
    setAxis(node, "height", spec.height ?? (auto ? "hug" : undefined), parentAuto, spec.id, warnings);
    return;
  }

  if (spec.type === "rect" || spec.type === "ellipse") {
    setAxis(node, "width", spec.width, parentAuto, spec.id, warnings);
    setAxis(node, "height", spec.height, parentAuto, spec.id, warnings);
  }
}

function setAxis(node: SceneNode, axis: "width" | "height", value: Size | undefined, parentAuto: boolean, id: string, warnings: string[]) {
  if (value === undefined) return;
  const prop = axis === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical";
  const n = node as FrameNode; // layoutSizing* exists on frames, text and shapes in auto layout
  try {
    if (typeof value === "number") {
      if (axis === "width") n.resize(value, n.height);
      else n.resize(n.width, value);
      if (parentAuto || isAutoLayout(node)) n[prop] = "FIXED";
    } else if (value === "fill") {
      if (!parentAuto) {
        warnings.push(`"${id}" uses ${axis} "fill" but its parent is not auto layout; kept its size.`);
        return;
      }
      n[prop] = "FILL";
    } else {
      if (!isAutoLayout(node) && node.type !== "TEXT") {
        warnings.push(`"${id}" uses ${axis} "hug" but has no auto layout; kept its size.`);
        return;
      }
      n[prop] = "HUG";
    }
  } catch (err) {
    warnings.push(`Could not set ${axis}=${value} on "${id}": ${err instanceof Error ? err.message : err}`);
  }
}
