import type { AssetMap, UpdateProps } from "@9design/shared";
import { solid } from "./color";
import { loadNodeFonts, resolveFont, weightOf } from "./fonts";
import { applyColor, type Tokens } from "./tokens";

/**
 * Applying DSL properties to Figma nodes. Shared by render (new nodes,
 * defaults apply) and update (existing nodes, only given properties change).
 */

export interface Ctx {
  warnings: string[];
  tokens: Tokens;
  assets: AssetMap;
}

/** Superset of every node's properties; specs and update payloads both fit. */
export type Props = UpdateProps & { id?: string };
type Size = number | "fill" | "hug";

const MAIN_ALIGN = { start: "MIN", center: "CENTER", end: "MAX", "space-between": "SPACE_BETWEEN" } as const;
const CROSS_ALIGN = { start: "MIN", center: "CENTER", end: "MAX" } as const;
const TEXT_ALIGN = { left: "LEFT", center: "CENTER", right: "RIGHT" } as const;
const TEXT_KEYS = ["text", "textStyle", "fontSize", "fontWeight", "fontFamily", "align", "lineHeight", "letterSpacing"] as const;

/** Run one property group; a Figma error becomes a warning instead of failing the call. */
async function attempt(ctx: Ctx, label: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    ctx.warnings.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export const isAutoLayout = (node: BaseNode | null): boolean =>
  !!node && "layoutMode" in node && (node as FrameNode).layoutMode !== "NONE";

export async function applyCommon(node: SceneNode, p: Props, ctx: Ctx) {
  if (p.name !== undefined) node.name = p.name;
  if (p.opacity !== undefined && "opacity" in node) node.opacity = p.opacity;
  if (p.visible !== undefined) node.visible = p.visible;
}

export async function applyFrame(f: FrameNode | ComponentNode | InstanceNode, p: Props, ctx: Ctx, isNew: boolean) {
  const label = `"${p.id ?? f.name}"`;
  await attempt(ctx, `${label} layout`, () => {
    const layout = p.layout ?? (isNew ? "vertical" : undefined);
    if (layout) f.layoutMode = layout === "none" ? "NONE" : layout === "vertical" ? "VERTICAL" : "HORIZONTAL";
    if (f.layoutMode === "NONE") return;
    if (p.gap !== undefined) f.itemSpacing = p.gap;
    if (p.mainAlign) f.primaryAxisAlignItems = MAIN_ALIGN[p.mainAlign];
    if (p.crossAlign) f.counterAxisAlignItems = CROSS_ALIGN[p.crossAlign];
    if (p.wrap !== undefined && f.layoutMode === "HORIZONTAL") f.layoutWrap = p.wrap ? "WRAP" : "NO_WRAP";
    if (p.padding !== undefined) {
      const [top, right, bottom, left] = typeof p.padding === "number" ? [p.padding, p.padding, p.padding, p.padding] : p.padding;
      Object.assign(f, { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left });
    }
  });
  await attempt(ctx, `${label} fill`, async () => {
    if (p.fill !== undefined) await applyColor(f, "fills", p.fill, ctx.tokens, ctx.warnings);
    else if (isNew) f.fills = [];
  });
  await applyShapeStyle(f, p, ctx, label);
  await attempt(ctx, `${label} effects`, async () => {
    if (p.clip !== undefined) f.clipsContent = p.clip;
    else if (isNew) f.clipsContent = false;
    if (p.shadow) {
      const c = p.shadow.color.startsWith("#") ? solid(p.shadow.color) : null;
      if (!c) ctx.warnings.push(`${label}: shadow color must be hex`);
      else
        f.effects = [
          {
            type: "DROP_SHADOW",
            color: { ...c.color, a: c.opacity ?? 1 },
            offset: { x: p.shadow.x, y: p.shadow.y },
            radius: p.shadow.blur,
            spread: p.shadow.spread ?? 0,
            visible: true,
            blendMode: "NORMAL",
          },
        ];
    }
  });
}

/** radius + stroke for frames and shapes. */
export async function applyShapeStyle(node: SceneNode & GeometryMixin & MinimalStrokesMixin, p: Props, ctx: Ctx, label: string) {
  await attempt(ctx, `${label} radius`, () => {
    if (p.radius !== undefined && "cornerRadius" in node) (node as RectangleNode).cornerRadius = p.radius;
  });
  await attempt(ctx, `${label} stroke`, async () => {
    if (!p.stroke) return;
    await applyColor(node, "strokes", p.stroke.color, ctx.tokens, ctx.warnings);
    node.strokeWeight = p.stroke.width;
    if ("strokeAlign" in node) (node as RectangleNode).strokeAlign = "INSIDE";
  });
}

export async function applyShape(node: RectangleNode | EllipseNode, p: Props, ctx: Ctx, isNew: boolean) {
  const label = `"${p.id ?? node.name}"`;
  await attempt(ctx, `${label} fill`, async () => {
    if (p.fill !== undefined) await applyColor(node, "fills", p.fill, ctx.tokens, ctx.warnings);
    else if (isNew) node.fills = [];
  });
  await applyShapeStyle(node, p, ctx, label);
}

export async function applyText(t: TextNode, p: Props, ctx: Ctx, isNew: boolean) {
  const label = `"${p.id ?? t.name}"`;
  if (!isNew) await loadNodeFonts(t);

  await attempt(ctx, `${label} font`, async () => {
    if (p.textStyle) {
      const style = await ctx.tokens.textStyle(p.textStyle);
      if (style) {
        await figma.loadFontAsync(style.fontName);
        await t.setTextStyleIdAsync(style.id);
        return;
      }
      ctx.warnings.push(`${label}: unknown text style "${p.textStyle}"; used font fields instead.`);
    }
    if (isNew || p.fontFamily !== undefined || p.fontWeight !== undefined) {
      const current = t.fontName !== figma.mixed ? t.fontName : null;
      const family = p.fontFamily ?? (isNew ? "Inter" : current?.family ?? "Inter");
      const weight = p.fontWeight ?? (isNew || !current ? 400 : weightOf(current));
      t.fontName = await resolveFont(family, weight, ctx.warnings);
    }
    if (p.fontSize !== undefined) t.fontSize = p.fontSize;
    else if (isNew && !p.textStyle) t.fontSize = 16;
    if (p.lineHeight !== undefined) t.lineHeight = { value: p.lineHeight, unit: "PIXELS" };
    if (p.letterSpacing !== undefined) t.letterSpacing = { value: p.letterSpacing, unit: "PIXELS" };
  });

  await attempt(ctx, `${label} text`, () => {
    if (p.text !== undefined) t.characters = p.text;
    if (p.align) t.textAlignHorizontal = TEXT_ALIGN[p.align];
  });
  await attempt(ctx, `${label} color`, async () => {
    if (p.color !== undefined) await applyColor(t, "fills", p.color, ctx.tokens, ctx.warnings);
    else if (isNew) t.fills = [solid("#111111")!];
  });
}

export async function applyInstanceProps(inst: InstanceNode, p: Props, ctx: Ctx) {
  if (!p.properties || !Object.keys(p.properties).length) return;
  await attempt(ctx, `"${p.id ?? inst.name}" properties`, async () => {
    // Text properties need the fonts of the text layers they drive.
    const texts = inst.findAll((n) => n.type === "TEXT") as TextNode[];
    await Promise.all(texts.map(loadNodeFonts));
    inst.setProperties(p.properties!);
  });
}

/** Does p contain text-only keys? Used to warn when they target a non-text node. */
export const hasTextKeys = (p: Props) => TEXT_KEYS.some((k) => p[k] !== undefined);

// ---------- sizing & position (must run after the node is attached to its parent) ----------

export function applyLayoutPlacement(
  node: SceneNode,
  p: { width?: Size; height?: Size; x?: number; y?: number; id?: string },
  ctx: Ctx,
  defaults: { width?: Size; height?: Size } = {},
) {
  const parentAuto = isAutoLayout(node.parent);
  if (!parentAuto && node.parent && node.parent.type !== "PAGE") {
    if (p.x !== undefined) node.x = p.x;
    if (p.y !== undefined) node.y = p.y;
  }
  const label = `"${p.id ?? node.name}"`;

  if (node.type === "TEXT") {
    const width = p.width ?? defaults.width;
    if (width === undefined) return;
    if (width === "hug") node.textAutoResize = "WIDTH_AND_HEIGHT";
    else {
      setAxis(node, "width", width, parentAuto, label, ctx);
      node.textAutoResize = "HEIGHT";
    }
    return;
  }
  setAxis(node, "width", p.width ?? defaults.width, parentAuto, label, ctx);
  setAxis(node, "height", p.height ?? defaults.height, parentAuto, label, ctx);
}

function setAxis(node: SceneNode, axis: "width" | "height", value: Size | undefined, parentAuto: boolean, label: string, ctx: Ctx) {
  if (value === undefined || !("resize" in node)) return;
  const prop = axis === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical";
  const n = node as FrameNode; // layoutSizing* exists on frames, text and shapes in auto layout
  try {
    if (typeof value === "number") {
      if (axis === "width") n.resize(value, n.height);
      else n.resize(n.width, value);
      if (parentAuto || isAutoLayout(node)) n[prop] = "FIXED";
    } else if (value === "fill") {
      if (!parentAuto) return void ctx.warnings.push(`${label} uses ${axis} "fill" but its parent is not auto layout; kept its size.`);
      n[prop] = "FILL";
    } else {
      if (!isAutoLayout(node) && node.type !== "TEXT" && node.type !== "INSTANCE") {
        return void ctx.warnings.push(`${label} uses ${axis} "hug" but has no auto layout; kept its size.`);
      }
      n[prop] = "HUG";
    }
  } catch (err) {
    ctx.warnings.push(`Could not set ${axis}=${value} on ${label}: ${err instanceof Error ? err.message : err}`);
  }
}
