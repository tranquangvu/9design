import type { DesignSurvey } from "@9design/shared";
import { toHex } from "./color";

/**
 * What the existing designs in the file are made of, for a project with no design system yet: fonts
 * (body and headings), the type scale and weights, text colors, fills (screen backgrounds and
 * surfaces apart), border colors, corner radii, spacing (auto layout gaps and padding) and shadows,
 * counted over every page except 9design's own style guide. The companion turns it into a
 * design system that matches them, so new screens look like the old ones.
 */

const MAX_NODES = 20_000;
const TOP = 12;
/** Text at this size or larger counts as a heading. */
const HEADING_SIZE = 24;
const STYLE_GUIDE_PAGE = "Design System";

const add = (m: Map<string, number>, key: string, n = 1) => m.set(key, (m.get(key) ?? 0) + n);
const top = (m: Map<string, number>) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP)
    .map(([key, count]) => ({ key, count }));

/** The first visible solid paint, as #RRGGBB (opaque enough to be a real color choice). */
function solidHex(paints: readonly Paint[] | typeof figma.mixed | undefined): string | null {
  if (!paints || paints === figma.mixed) return null;
  for (let i = paints.length - 1; i >= 0; i--) {
    const p = paints[i]!;
    if (p.type === "SOLID" && p.visible !== false && (p.opacity ?? 1) >= 0.6) return toHex(p.color);
  }
  return null;
}

export async function surveyDesigns(): Promise<DesignSurvey> {
  await figma.loadAllPagesAsync(); // dynamic-page access: other pages are not loaded by default
  const fonts = new Map<string, number>();
  const headingFonts = new Map<string, number>();
  const textColors = new Map<string, number>();
  const fills = new Map<string, number>();
  const backgrounds = new Map<string, number>();
  const strokes = new Map<string, number>();
  const radii = new Map<string, number>();
  const surfaces = new Map<string, number>();
  const fontSizes = new Map<string, number>();
  const fontWeights = new Map<string, number>();
  const gaps = new Map<string, number>();
  const paddings = new Map<string, number>();
  const shadows = new Map<string, number>();
  let texts = 0;
  let frames = 0;
  let seen = 0;

  const visit = (node: SceneNode) => {
    if (++seen > MAX_NODES || ("visible" in node && !node.visible)) return;

    if (node.type === "TEXT") {
      texts++;
      for (const s of node.getStyledTextSegments(["fontName", "fontSize", "fills"])) {
        const chars = s.end - s.start;
        add(fonts, s.fontName.family, chars);
        add(fontSizes, String(Math.round(s.fontSize)), chars);
        add(fontWeights, s.fontName.style, chars);
        if (s.fontSize >= HEADING_SIZE) add(headingFonts, s.fontName.family, chars);
        const color = solidHex(s.fills);
        if (color) add(textColors, color, chars);
      }
      return;
    }

    if ("fills" in node) {
      const color = solidHex(node.fills as readonly Paint[] | typeof figma.mixed);
      if (color) add(fills, color);
      if ("strokes" in node && node.strokes.length) {
        const stroke = solidHex(node.strokes);
        if (stroke) add(strokes, stroke);
      }
      // Rounded surfaces (buttons, cards, inputs), not whole screens.
      if ("cornerRadius" in node && typeof node.cornerRadius === "number" && node.cornerRadius > 0 && color)
        if (node.width < 600) add(radii, String(Math.round(node.cornerRadius)));
      // Containers with a fill of their own (cards, panels, inputs): the surface colors.
      if (color && "children" in node && node.children.length && node.width < 1200) add(surfaces, color);
    }

    if ("layoutMode" in node && node.layoutMode !== "NONE") {
      if (node.children.length > 1 && node.itemSpacing > 0) add(gaps, String(Math.round(node.itemSpacing)));
      for (const p of [node.paddingTop, node.paddingLeft]) if (p > 0) add(paddings, String(Math.round(p)));
    }

    if ("effects" in node)
      for (const e of node.effects)
        if (e.type === "DROP_SHADOW" && e.visible !== false)
          add(shadows, `${Math.round(e.offset.y)}/${Math.round(e.radius)}/${Math.round((e.color.a ?? 1) * 100)}`);

    if ("children" in node) for (const child of node.children) visit(child);
  };

  for (const page of figma.root.children) {
    if (page.name === STYLE_GUIDE_PAGE) continue;
    for (const node of page.children) {
      if (seen > MAX_NODES) break;
      // A screen: its own fill is the background, then its content.
      if (node.type === "FRAME" || node.type === "COMPONENT" || node.type === "INSTANCE") {
        frames++;
        const bg = solidHex(node.fills);
        if (bg) add(backgrounds, bg);
        for (const child of node.children) visit(child);
      } else if (node.type === "SECTION") {
        for (const child of node.children) {
          if (child.type !== "FRAME") continue;
          frames++;
          const bg = solidHex(child.fills);
          if (bg) add(backgrounds, bg);
          for (const grandchild of child.children) visit(grandchild);
        }
      }
    }
  }

  return {
    texts,
    frames,
    fonts: top(fonts),
    headingFonts: top(headingFonts),
    textColors: top(textColors),
    fills: top(fills),
    backgrounds: top(backgrounds),
    strokes: top(strokes),
    radii: top(radii).map(({ key, count }) => ({ key: Number(key), count })),
    surfaces: top(surfaces),
    fontSizes: top(fontSizes).map(({ key, count }) => ({ key: Number(key), count })),
    fontWeights: top(fontWeights),
    gaps: top(gaps).map(({ key, count }) => ({ key: Number(key), count })),
    paddings: top(paddings).map(({ key, count }) => ({ key: Number(key), count })),
    shadows: top(shadows),
  };
}
