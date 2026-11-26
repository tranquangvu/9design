import { firstSolidHex } from "./color";
import { normalizeStyle, WEIGHT_BY_STYLE } from "./fonts";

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

export async function serializeSelection(): Promise<{ nodes: Out[]; truncated: boolean; note?: string }> {
  const selection = figma.currentPage.selection;
  if (!selection.length) return { nodes: [], truncated: false, note: "Nothing is selected." };
  const nodes: Out[] = [];
  let truncated = false;

  const walk = async (node: SceneNode, parent: string | null) => {
    if (nodes.length >= MAX_NODES) {
      truncated = true;
      return;
    }
    nodes.push(await toDsl(node, parent));
    if ("children" in node && node.type !== "INSTANCE") {
      for (const child of node.children) await walk(child, node.id);
    }
  };
  for (const node of selection) await walk(node, null);
  return { nodes, truncated };
}

async function toDsl(node: SceneNode, parent: string | null): Promise<Out> {
  const base: Out = { id: node.id, parent, name: node.name };
  if ("opacity" in node && node.opacity < 1) base.opacity = round(node.opacity, 2);
  if (!node.visible) base.visible = false;
  const parentNode = node.parent;
  if (parent && parentNode && "layoutMode" in parentNode && parentNode.layoutMode === "NONE") {
    base.x = Math.round(node.x);
    base.y = Math.round(node.y);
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
      out.layout = f.layoutMode === "NONE" ? "none" : f.layoutMode === "VERTICAL" ? "vertical" : "horizontal";
      if (f.layoutMode !== "NONE") {
        if (f.itemSpacing) out.gap = f.itemSpacing;
        const pad = [f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft];
        if (pad.some(Boolean)) out.padding = pad.every((p) => p === pad[0]) ? pad[0] : pad;
        out.mainAlign = ({ MIN: "start", CENTER: "center", MAX: "end" } as Record<string, string>)[f.primaryAxisAlignItems] ?? "space-between";
        out.crossAlign = ({ MIN: "start", CENTER: "center", MAX: "end" } as Record<string, string>)[f.counterAxisAlignItems] ?? "start";
        if (f.layoutWrap === "WRAP") out.wrap = true;
      }
      out.width = sizing(f, "width");
      out.height = sizing(f, "height");
      const fill = await colorOf(f, "fills");
      if (fill) out.fill = fill;
      if (typeof f.cornerRadius === "number" && f.cornerRadius) out.radius = f.cornerRadius;
      const stroke = await colorOf(f, "strokes");
      if (stroke && typeof f.strokeWeight === "number") out.stroke = { color: stroke, width: f.strokeWeight };
      if (f.clipsContent) out.clip = true;
      return out;
    }
    case "GROUP":
      return { ...base, type: "frame", figmaType: "GROUP", layout: "none", width: Math.round(node.width), height: Math.round(node.height) };
    case "TEXT": {
      const t = node;
      const out: Out = { ...base, type: "text", text: t.characters.slice(0, MAX_TEXT) };
      if (typeof t.textStyleId === "string" && t.textStyleId) {
        const style = await figma.getStyleByIdAsync(t.textStyleId);
        if (style) out.textStyle = style.name;
      }
      if (typeof t.fontSize === "number") out.fontSize = t.fontSize;
      if (t.fontName !== figma.mixed) {
        out.fontFamily = t.fontName.family;
        out.fontWeight = WEIGHT_BY_STYLE[normalizeStyle(t.fontName.style)] ?? 400;
      }
      const color = await colorOf(t, "fills");
      if (color) out.color = color;
      if (t.textAlignHorizontal !== "LEFT" && t.textAlignHorizontal !== "JUSTIFIED") {
        out.align = t.textAlignHorizontal.toLowerCase();
      }
      if (t.lineHeight !== figma.mixed && t.lineHeight.unit === "PIXELS") out.lineHeight = t.lineHeight.value;
      out.width = t.textAutoResize === "WIDTH_AND_HEIGHT" ? "hug" : sizing(t, "width");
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
      if (hasImage) out.note = "Has an image fill. Keep it, or re-create it as an image node with a new url.";
      const fill = await colorOf(node, "fills");
      if (fill) out.fill = fill;
      if (node.type === "RECTANGLE" && typeof node.cornerRadius === "number" && node.cornerRadius) out.radius = node.cornerRadius;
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

/** "$style name", "$variable name" or hex for the first visible solid paint. */
async function colorOf(node: SceneNode & MinimalFillsMixin & MinimalStrokesMixin, field: "fills" | "strokes"): Promise<string | undefined> {
  const styleId = field === "fills" ? (node as GeometryMixin).fillStyleId : node.strokeStyleId;
  if (typeof styleId === "string" && styleId) {
    const style = await figma.getStyleByIdAsync(styleId);
    if (style) return `$${style.name}`;
  }
  const bound = (node.boundVariables as Record<string, VariableAlias[] | undefined> | undefined)?.[field]?.[0];
  if (bound) {
    const variable = await figma.variables.getVariableByIdAsync(bound.id);
    if (variable) return `$${variable.name}`;
  }
  return firstSolidHex(node[field]);
}

function sizing(node: SceneNode, axis: "width" | "height"): number | "fill" | "hug" {
  const prop = axis === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical";
  const mode = (node as FrameNode)[prop];
  if (mode === "FILL") return "fill";
  if (mode === "HUG") return "hug";
  return Math.round(node[axis]);
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
