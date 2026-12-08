import type { AssetMap, Fill, Shadow, TextFill, UpdateProps } from "@9design/shared";
import { nodeImage } from "./canvas";
import { gradientPaint, parseHex, solid } from "./color";
import { isItalic, loadFont, loadNodeFonts, resolveFont, weightOf } from "./fonts";
import { applyColor, setPaints, setRangePaints, Tokens } from "./tokens";
import { applyGridFrame, type GridPlan } from "./grid";
import { importLibraryComponent, LIB } from "./libraries";

/**
 * Applying DSL properties to Figma nodes. Shared by render (new nodes,
 * defaults apply) and update (existing nodes, only given properties change).
 */

export interface Ctx {
  warnings: string[];
  tokens: Tokens;
  assets: AssetMap;
  /** Images already made in this tool call, by url: a picture used many times is decoded or exported once. */
  images: Map<string, Image>;
  /**
   * SVG markup used more than once in a render, with the node made from it and how many uses are
   * still to come: each use but the last gets a clone, the last one the node itself.
   */
  svgs?: Map<string, { node: FrameNode | null; uses: number }>;
}

/** A fresh context for one render or update call. */
export const newCtx = (assets: AssetMap): Ctx => ({ warnings: [], tokens: new Tokens(), assets, images: new Map() });

/** Superset of every node's properties; specs and update payloads both fit. */
export type Props = UpdateProps & { id?: string };
type Size = number | "fill" | "hug";

const MAIN_ALIGN = { start: "MIN", center: "CENTER", end: "MAX", "space-between": "SPACE_BETWEEN" } as const;
const CROSS_ALIGN = { start: "MIN", center: "CENTER", end: "MAX" } as const;
const TEXT_ALIGN = { left: "LEFT", center: "CENTER", right: "RIGHT" } as const;
const TEXT_KEYS = [
  "text",
  "textStyle",
  "fontSize",
  "fontWeight",
  "fontFamily",
  "align",
  "lineHeight",
  "letterSpacing",
  "italic",
  "decoration",
  "textCase",
  "maxLines",
  "spans",
] as const;
const DECORATION = { none: "NONE", underline: "UNDERLINE", strikethrough: "STRIKETHROUGH" } as const;
const TEXT_CASE = { none: "ORIGINAL", upper: "UPPER", lower: "LOWER", title: "TITLE" } as const;
const STROKE_ALIGN = { inside: "INSIDE", center: "CENTER", outside: "OUTSIDE" } as const;
const FIT = { fill: "FILL", fit: "FIT", crop: "CROP" } as const;

/** Run one property group; a Figma error becomes a warning instead of failing the call. */
export async function attempt(ctx: Ctx, label: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    ctx.warnings.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export const isAutoLayout = (node: BaseNode | null): boolean =>
  !!node && "layoutMode" in node && (node as FrameNode).layoutMode !== "NONE";

/** Name, opacity and visibility (every node type). */
export function applyCommon(node: SceneNode, p: Props) {
  if (p.name !== undefined) node.name = p.name;
  if (p.opacity !== undefined && "opacity" in node) node.opacity = p.opacity;
  if (p.visible !== undefined) node.visible = p.visible;
}

const LAYOUT_MODE = { none: "NONE", vertical: "VERTICAL", horizontal: "HORIZONTAL", grid: "GRID" } as const;

export async function applyFrame(
  f: FrameNode | ComponentNode | InstanceNode,
  p: Props,
  ctx: Ctx,
  isNew: boolean,
  grid?: GridPlan,
) {
  const label = `"${p.id ?? f.name}"`;
  await attempt(ctx, `${label} layout`, () => {
    const layout = p.layout ?? (isNew ? "vertical" : undefined);
    if (layout) f.layoutMode = LAYOUT_MODE[layout];
    if (f.layoutMode === "NONE") return;
    if (f.layoutMode === "GRID") {
      // Columns, rows and gaps; the tracks themselves wait until the frame knows its own sizing.
      if (f.type !== "INSTANCE") applyGridFrame(f, p, grid);
      if (p.padding !== undefined) applyPadding(f, p.padding);
      return;
    }
    if (p.gap !== undefined) {
      unbind(f, ["itemSpacing"]);
      f.itemSpacing = p.gap;
    }
    if (p.mainAlign) f.primaryAxisAlignItems = MAIN_ALIGN[p.mainAlign];
    if (p.crossAlign) f.counterAxisAlignItems = CROSS_ALIGN[p.crossAlign];
    if (p.wrap !== undefined && f.layoutMode === "HORIZONTAL") f.layoutWrap = p.wrap ? "WRAP" : "NO_WRAP";
    if (p.padding !== undefined) applyPadding(f, p.padding);
  });
  await attempt(ctx, `${label} fill`, async () => {
    if (p.fill !== undefined) await applyFills(f, p.fill, ctx, label);
    else if (isNew) f.fills = [];
  });
  await applyShapeStyle(f, p, ctx, label);
  await attempt(ctx, `${label} strokes in layout`, () => {
    if (p.strokeInLayout !== undefined && f.layoutMode !== "NONE") f.strokesIncludedInLayout = p.strokeInLayout;
  });
  // Spacing and radius bind to the file's number variables of the same value (its own scale first).
  await attempt(ctx, `${label} spacing variables`, () => bindNumbers(f, p, ctx));
  await attempt(ctx, `${label} clip`, () => {
    if (p.clip !== undefined) f.clipsContent = p.clip;
    else if (isNew) f.clipsContent = false;
  });
  await attempt(ctx, `${label} scroll`, () => {
    if (p.scroll === undefined) return;
    f.overflowDirection = ({ none: "NONE", vertical: "VERTICAL", horizontal: "HORIZONTAL", both: "BOTH" } as const)[
      p.scroll
    ];
    // Content must overflow a clipped frame to scroll.
    if (p.scroll !== "none") f.clipsContent = true;
  });
  await attempt(ctx, `${label} effects`, () => applyEffects(f, p, ctx, label));
  await attempt(ctx, `${label} layout grid`, async () => {
    if (p.gridStyle === undefined) return;
    if (!p.gridStyle) return f.setGridStyleIdAsync("");
    const style = await ctx.tokens.gridStyle(p.gridStyle);
    if (style) await f.setGridStyleIdAsync(style.id);
    else ctx.warnings.push(`${label}: no layout grid style "${p.gridStyle}" in this file`);
  });
}

function applyPadding(f: FrameNode | ComponentNode | InstanceNode, padding: number | number[]) {
  unbind(f, ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]);
  const [top, right, bottom, left] = typeof padding === "number" ? [padding, padding, padding, padding] : padding;
  Object.assign(f, { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left });
}

/** Fills for frames and shapes: a color (tokens bind to variables/styles), a gradient, an image or a list (bottom to top). */
export async function applyFills(
  node: SceneNode & MinimalFillsMixin & MinimalStrokesMixin,
  value: Fill | Fill[],
  ctx: Ctx,
  label: string,
) {
  if (typeof value === "string") return applyColor(node, "fills", value, ctx.tokens, ctx.warnings);
  const paints: Paint[] = [];
  for (const fill of Array.isArray(value) ? value : [value]) paints.push(...(await paintsFor(fill, ctx, label)));
  setPaints(node, "fills", paints);
}

async function paintsFor(fill: Fill, ctx: Ctx, label: string): Promise<Paint[]> {
  if (typeof fill === "string") {
    const resolved = await ctx.tokens.color(fill, ctx.warnings, label);
    if ("paints" in resolved) return resolved.paints;
    const style = await figma.getStyleByIdAsync(resolved.styleId);
    return style?.type === "PAINT" ? [...(style as PaintStyle).paints] : [];
  }
  if (fill.type === "image") {
    const image = (await nodeImage(fill.url, ctx)) ?? assetImage(fill.url, ctx);
    if (image) return [{ type: "IMAGE", imageHash: image.hash, scaleMode: FIT[fill.fit ?? "fill"] }];
    const asset = ctx.assets[fill.url];
    ctx.warnings.push(
      `${label}: background image unavailable (${asset?.kind === "error" ? asset.message : "not downloaded"}).`,
    );
    return [solid("#E5E7EB")!];
  }
  const paint = gradientPaint(fill);
  if (!paint) ctx.warnings.push(`${label}: gradient stops must be hex colors.`);
  return paint ? [paint] : [];
}

/** The downloaded image asset for a url as a Figma image, decoded once per tool call. */
export function assetImage(url: string, ctx: Ctx): Image | null {
  const cached = ctx.images.get(url);
  if (cached) return cached;
  const asset = ctx.assets[url];
  if (asset?.kind !== "image") return null;
  const image = figma.createImage(figma.base64Decode(asset.base64));
  ctx.images.set(url, image);
  return image;
}

/** Text fill: a color (or token) or a gradient. */
async function applyTextFill(t: TextNode, value: TextFill, ctx: Ctx, label: string) {
  if (typeof value === "string") return applyColor(t, "fills", value, ctx.tokens, ctx.warnings);
  setPaints(t, "fills", await paintsFor(value, ctx, label));
}

/** Shadows, layer blur and background blur. Effect kinds that are not given are kept (update). */
async function applyEffects(node: SceneNode & BlendMixin, p: Props, ctx: Ctx, label: string) {
  if (p.effectStyle) {
    const style = await ctx.tokens.effectStyle(p.effectStyle);
    if (style) {
      await node.setEffectStyleIdAsync(style.id);
      return;
    }
  }
  if (p.shadow === undefined && p.blur === undefined && p.backdropBlur === undefined) return;
  if ("effectStyleId" in node && node.effectStyleId) await node.setEffectStyleIdAsync("");
  const keep = node.effects.filter((e) => {
    if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") return p.shadow === undefined;
    if (e.type === "LAYER_BLUR") return p.blur === undefined;
    if (e.type === "BACKGROUND_BLUR") return p.backdropBlur === undefined;
    return true;
  });
  const effects: Effect[] = [];
  const shadows: Shadow[] = p.shadow === undefined ? [] : Array.isArray(p.shadow) ? p.shadow : [p.shadow];
  // CSS lists the top shadow first; Figma paints the list bottom to top.
  for (const s of [...shadows].reverse()) {
    const c = parseHex(s.color);
    if (!c) {
      ctx.warnings.push(`${label}: shadow color must be hex`);
      continue;
    }
    effects.push({
      type: s.inset ? "INNER_SHADOW" : "DROP_SHADOW",
      color: c,
      offset: { x: s.x, y: s.y },
      radius: s.blur,
      spread: s.spread ?? 0,
      visible: true,
      blendMode: "NORMAL",
    });
  }
  if (p.blur) effects.push({ type: "LAYER_BLUR", blurType: "NORMAL", radius: p.blur, visible: true });
  if (p.backdropBlur)
    effects.push({ type: "BACKGROUND_BLUR", blurType: "NORMAL", radius: p.backdropBlur, visible: true });
  node.effects = [...keep, ...effects];
}

/** radius + stroke for frames and shapes. */
export async function applyShapeStyle(
  node: SceneNode & GeometryMixin & MinimalStrokesMixin,
  p: Props,
  ctx: Ctx,
  label: string,
) {
  await attempt(ctx, `${label} radius`, () => applyRadius(node, p.radius));
  await attempt(ctx, `${label} stroke`, async () => {
    if (!p.stroke) return;
    const s = p.stroke;
    await applyColor(node, "strokes", s.color, ctx.tokens, ctx.warnings);
    if (typeof s.width === "number") node.strokeWeight = s.width;
    else if ("strokeTopWeight" in node) {
      const n = node as FrameNode;
      [n.strokeTopWeight, n.strokeRightWeight, n.strokeBottomWeight, n.strokeLeftWeight] = s.width;
    } else node.strokeWeight = Math.max(...s.width);
    if ("strokeAlign" in node) (node as RectangleNode).strokeAlign = STROKE_ALIGN[s.align ?? "inside"];
    if (s.dash) node.dashPattern = s.dash;
  });
}

const RADIUS_FIELDS = ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"] as const;

/** Remove variable bindings before a field gets a literal value. */
function unbind(node: SceneNode, fields: readonly VariableBindableNodeField[]) {
  const bound = (node as FrameNode).boundVariables as Record<string, unknown> | undefined;
  for (const f of fields) if (bound?.[f]) (node as FrameNode).setBoundVariable(f, null);
}

async function bindNumbers(f: FrameNode | ComponentNode | InstanceNode, p: Props, ctx: Ctx) {
  if (f.type === "INSTANCE") return;
  const fields: VariableBindableNodeField[] = [];
  if (p.gap !== undefined && f.layoutMode === "GRID") fields.push("gridRowGap", "gridColumnGap");
  else if (p.gap !== undefined && f.layoutMode !== "NONE") fields.push("itemSpacing");
  if (p.padding !== undefined && f.layoutMode !== "NONE")
    fields.push("paddingTop", "paddingRight", "paddingBottom", "paddingLeft");
  for (const field of fields) {
    const value = (f as unknown as Record<string, number>)[field]!;
    const v = value > 0 ? await ctx.tokens.number("spacing", value) : undefined;
    if (v) f.setBoundVariable(field, v);
  }
  if (p.radius !== undefined) {
    for (const field of RADIUS_FIELDS) {
      const value = f[field];
      const v = value > 0 ? await ctx.tokens.number("radius", value) : undefined;
      if (v) f.setBoundVariable(field, v);
    }
  }
}

export function applyRadius(node: SceneNode, radius: number | number[] | undefined) {
  if (radius === undefined || !("cornerRadius" in node)) return;
  unbind(node, RADIUS_FIELDS);
  const n = node as RectangleNode;
  if (typeof radius === "number") n.cornerRadius = radius;
  else
    [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius] = radius as [
      number,
      number,
      number,
      number,
    ];
}

export async function applyShape(node: RectangleNode | EllipseNode, p: Props, ctx: Ctx, isNew: boolean) {
  const label = `"${p.id ?? node.name}"`;
  await attempt(ctx, `${label} fill`, async () => {
    if (p.fill !== undefined) await applyFills(node, p.fill, ctx, label);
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
        await loadFont(style.fontName);
        await t.setTextStyleIdAsync(style.id);
        return;
      }
      ctx.warnings.push(`${label}: unknown text style "${p.textStyle}"; used font fields instead.`);
    }
    if (isNew || p.fontFamily !== undefined || p.fontWeight !== undefined || p.italic !== undefined) {
      const current = t.fontName !== figma.mixed ? t.fontName : null;
      const family = p.fontFamily ?? (isNew ? "Inter" : (current?.family ?? "Inter"));
      const weight = p.fontWeight ?? (isNew || !current ? 400 : weightOf(current));
      const italic = p.italic ?? (!isNew && current ? isItalic(current) : false);
      t.fontName = await resolveFont(family, weight, ctx.warnings, italic);
    }
    if (p.fontSize !== undefined) t.fontSize = p.fontSize;
    else if (isNew && !p.textStyle) t.fontSize = 16;
    if (p.lineHeight !== undefined) t.lineHeight = { value: p.lineHeight, unit: "PIXELS" };
    // A font size on the Tailwind scale binds to its text/* variable.
    if (p.fontSize !== undefined && !p.textStyle) {
      const v = await ctx.tokens.number("fontSize", p.fontSize);
      if (v) t.setBoundVariable("fontSize", v);
    }
    if (p.letterSpacing !== undefined) t.letterSpacing = { value: p.letterSpacing, unit: "PIXELS" };
  });

  await attempt(ctx, `${label} text`, () => {
    if (p.text !== undefined) t.characters = p.text;
    if (p.align) t.textAlignHorizontal = TEXT_ALIGN[p.align];
    if (p.decoration) t.textDecoration = DECORATION[p.decoration];
    if (p.textCase) t.textCase = TEXT_CASE[p.textCase];
    if (p.maxLines !== undefined) {
      t.textTruncation = "ENDING";
      t.maxLines = p.maxLines;
    }
  });
  await attempt(ctx, `${label} color`, async () => {
    if (p.color !== undefined) await applyTextFill(t, p.color, ctx, label);
    else if (isNew) t.fills = [solid("#111111")!];
  });
  if (p.spans?.length) await applySpans(t, p.spans, ctx, label);
}

type Span = NonNullable<Props["spans"]>[number];

/** Rich text: style overrides on character ranges. One bad span becomes a warning. */
async function applySpans(t: TextNode, spans: Span[], ctx: Ctx, label: string) {
  const length = t.characters.length;
  for (const s of spans) {
    const start = Math.max(0, s.start);
    const end = Math.min(length, s.end);
    if (start >= end) {
      ctx.warnings.push(`${label}: span [${s.start}, ${s.end}) is outside the text (length ${length}); skipped.`);
      continue;
    }
    await attempt(ctx, `${label} span [${start}, ${end})`, async () => {
      if (s.fontFamily !== undefined || s.fontWeight !== undefined || s.italic !== undefined) {
        const base = t.getRangeFontName(start, start + 1) as FontName;
        const font = await resolveFont(
          s.fontFamily ?? base.family,
          s.fontWeight ?? weightOf(base),
          ctx.warnings,
          s.italic ?? isItalic(base),
        );
        t.setRangeFontName(start, end, font);
      }
      if (s.fontSize !== undefined) t.setRangeFontSize(start, end, s.fontSize);
      if (s.letterSpacing !== undefined)
        t.setRangeLetterSpacing(start, end, { value: s.letterSpacing, unit: "PIXELS" });
      if (s.decoration) t.setRangeTextDecoration(start, end, DECORATION[s.decoration]);
      if (s.color !== undefined) {
        if (typeof s.color === "string") {
          const resolved = await ctx.tokens.color(s.color, ctx.warnings, label);
          if ("styleId" in resolved) await t.setRangeFillStyleIdAsync(start, end, resolved.styleId);
          else setRangePaints(t, start, end, resolved.paints);
        } else setRangePaints(t, start, end, await paintsFor(s.color, ctx, label));
      }
    });
  }
}

export async function applyInstanceProps(inst: InstanceNode, p: Props, ctx: Ctx) {
  if (!p.properties || !Object.keys(p.properties).length) return;
  await attempt(ctx, `"${p.id ?? inst.name}" properties`, async () => {
    // Text properties need the fonts of the text layers they drive.
    const texts = inst.findAll((n) => n.type === "TEXT") as TextNode[];
    await Promise.all(texts.map(loadNodeFonts));
    // A swapped-in icon comes in its own color: note each swappable slot's paint to put it back. The variant
    // decides that paint (an outline button's icon is not a filled one's), so it is set first.
    const props = { ...p.properties! };
    // A library component swapped in ("lib:<key>"): imported, then given by its id like a local one.
    for (const [k, v] of Object.entries(props))
      if (typeof v === "string" && v.startsWith(LIB)) {
        const main = await importLibraryComponent(v);
        if (main) props[k] = main.id;
      }
    const swapped = new Set(Object.keys(props).filter((k) => inst.componentProperties[k]?.type === "INSTANCE_SWAP"));
    if (swapped.size) {
      const variants = Object.fromEntries(
        Object.entries(props).filter(([k]) => inst.componentProperties[k]?.type === "VARIANT"),
      );
      if (Object.keys(variants).length) inst.setProperties(variants);
    }
    const slots = swapped.size ? slotPaints(inst, swapped) : [];
    inst.setProperties(props);
    for (const { path, paint } of slots) {
      const slot = nodeAtPath(inst, path);
      if (!slot || !("findAll" in slot)) continue;
      for (const v of (slot as InstanceNode).findAll(
        (n) => "fills" in n && n.type !== "INSTANCE" && n.type !== "FRAME",
      ) as (SceneNode & MinimalFillsMixin & MinimalStrokesMixin)[]) {
        if (Array.isArray(v.fills) && v.fills.length) setPaints(v, "fills", [paint]);
        if (v.strokes.length) setPaints(v, "strokes", [paint]);
      }
    }
  });
}

/** Nested instances driven by the given instance-swap properties, with the paint of their first vector. */
function slotPaints(inst: InstanceNode, keys: Set<string>): { path: number[]; paint: Paint }[] {
  const out: { path: number[]; paint: Paint }[] = [];
  const walk = (node: SceneNode, path: number[]) => {
    if (node !== inst && node.type === "INSTANCE" && keys.has(node.componentPropertyReferences?.mainComponent ?? "")) {
      const vector = node.findOne((n) => "fills" in n && n.type !== "INSTANCE" && n.type !== "FRAME") as
        (SceneNode & MinimalFillsMixin & MinimalStrokesMixin) | null;
      const paints = vector ? [...(Array.isArray(vector.fills) ? vector.fills : []), ...vector.strokes] : [];
      if (paints[0]) out.push({ path, paint: paints[0] });
      return;
    }
    if ("children" in node) node.children.forEach((c, i) => walk(c, [...path, i]));
  };
  walk(inst, []);
  return out;
}

/** Swapping replaces the nested instance node, so slots are found again by their place in the tree. */
function nodeAtPath(root: SceneNode, path: number[]): SceneNode | null {
  let node: SceneNode | undefined = root;
  for (const i of path) node = node && "children" in node ? (node.children[i] as SceneNode | undefined) : undefined;
  return node ?? null;
}

/** Does p contain text-only keys? Used to warn when they target a non-text node. */
export const hasTextKeys = (p: Props) => TEXT_KEYS.some((k) => p[k] !== undefined);

// ---------- sizing & position (must run after the node is attached to its parent) ----------

export function applyLayoutPlacement(
  node: SceneNode,
  p: {
    width?: Size;
    height?: Size;
    x?: number;
    y?: number;
    id?: string;
    position?: "auto" | "absolute";
    rotation?: number;
  },
  ctx: Ctx,
  defaults: { width?: Size; height?: Size } = {},
) {
  const parentAuto = isAutoLayout(node.parent);
  const label = `"${p.id ?? node.name}"`;
  if (p.position !== undefined && "layoutPositioning" in node) {
    if (parentAuto) node.layoutPositioning = p.position === "absolute" ? "ABSOLUTE" : "AUTO";
    else if (p.position === "absolute")
      ctx.warnings.push(`${label} is absolute but its parent is not auto layout; x/y apply as usual.`);
  }
  const absolute = parentAuto && "layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE";
  if ((!parentAuto || absolute) && node.parent && node.parent.type !== "PAGE") {
    if (p.x !== undefined) node.x = p.x;
    if (p.y !== undefined) node.y = p.y;
  }

  if (node.type === "TEXT") {
    const width = p.width ?? defaults.width;
    if (width !== undefined) {
      if (width === "hug") node.textAutoResize = "WIDTH_AND_HEIGHT";
      else {
        setAxis(node, "width", width, parentAuto, label, ctx);
        node.textAutoResize = "HEIGHT";
      }
    }
  } else {
    setAxis(node, "width", p.width ?? defaults.width, parentAuto, label, ctx);
    setAxis(node, "height", p.height ?? defaults.height, parentAuto, label, ctx);
  }

  // Last: Figma rotates a layer around the x/y it already has, and resizing a rotated node moves it.
  if (p.rotation !== undefined) applyRotation(node, p.rotation, !parentAuto || absolute, label, ctx);
}

/**
 * Rotation, in CSS degrees (clockwise). Figma counts counterclockwise and turns the layer
 * around its own x/y, so the caller places the unrotated top-left corner and this negates
 * the angle. A layer in an auto-layout flow cannot be rotated without fighting the layout:
 * Figma re-lays it out by its bounding box, which is wider and taller than the layer.
 */
function applyRotation(node: SceneNode, degrees: number, placeable: boolean, label: string, ctx: Ctx) {
  if (!("rotation" in node)) return;
  if (!placeable) {
    if (degrees) ctx.warnings.push(`${label} is rotated but sits in an auto-layout flow; rotation was not applied.`);
    return;
  }
  try {
    node.rotation = -degrees;
  } catch (err) {
    ctx.warnings.push(`Could not rotate ${label}: ${err instanceof Error ? err.message : err}`);
  }
}

function setAxis(
  node: SceneNode,
  axis: "width" | "height",
  value: Size | undefined,
  parentAuto: boolean,
  label: string,
  ctx: Ctx,
) {
  if (value === undefined || !("resize" in node)) return;
  const prop = axis === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical";
  const n = node as FrameNode; // layoutSizing* exists on frames, text and shapes in auto layout
  try {
    if (typeof value === "number") {
      if (axis === "width") n.resize(value, n.height);
      else n.resize(n.width, value);
      if (parentAuto || isAutoLayout(node)) n[prop] = "FIXED";
    } else if (value === "fill") {
      if (!parentAuto)
        return void ctx.warnings.push(`${label} uses ${axis} "fill" but its parent is not auto layout; kept its size.`);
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
