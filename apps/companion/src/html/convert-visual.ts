import { matchShadow, type Fill } from "@9design/shared";
import type { Binder } from "./convert-binder";
import { EPS, isColorValue, r2, type Out, type Visual } from "./convert-items";
import { colorHex } from "./color";
import { parseBackgroundImage, parseBlur, parseShadows, px } from "./css";
import type { RawEl } from "./extract";

/** How a box looks (fills, stroke, radius, shadows, blur, opacity, clipping, scrolling), from its computed style. */

const SIDES = ["top", "right", "bottom", "left"] as const;
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;

export interface VisualContext {
  binder: Binder;
  /** Record a conversion warning (counted when repeated). */
  note(text: string): void;
  /** Shadows equal to a Tailwind shadow-* get the file's effect style. */
  effectStyles?: boolean | undefined;
}

export function visualOf(el: RawEl, ctx: VisualContext): Visual {
  const s = el.s;
  let stroke = borderStroke(el, ctx.binder);
  const borderDrawn = !!stroke;

  // Tailwind rings (ring-1 ring-foreground/10: a spread-only shadow) are outlines: an outside stroke in Figma.
  let shadows = parseShadows(s["box-shadow"]);
  const rings = shadows.filter((sh) => !sh.inset && !sh.x && !sh.y && !sh.blur && (sh.spread ?? 0) > 0);
  if (!stroke && rings.length === 1) {
    const ring = rings[0]!;
    stroke = { color: ctx.binder.bind(ring.color, "stroke", el.a.class), width: ring.spread!, align: "outside" };
    shadows = shadows.filter((sh) => sh !== ring);
  }
  const step = ctx.effectStyles && shadows.length ? matchShadow(shadows) : undefined;
  const radius = radiusOf(el);

  const overflow = [s["overflow-x"], s["overflow-y"]];
  const scroll = scrollOf(el, overflow);
  return {
    fills: fillsOf(el, ctx),
    ...(stroke ? { stroke, borderStroke: borderDrawn } : {}),
    ...(radius !== undefined ? { radius } : {}),
    ...(step ? { effectStyle: `shadow/${step}` } : {}),
    shadows,
    blur: parseBlur(s.filter),
    backdrop: parseBlur(s["backdrop-filter"]),
    opacity: s.opacity === undefined || s.opacity === "" ? 1 : parseFloat(s.opacity),
    clip: overflow.some((o) => o === "hidden" || o === "clip" || o === "auto" || o === "scroll"),
    ...(scroll ? { scroll } : {}),
  };
}

function fillsOf(el: RawEl, { binder, note }: VisualContext): Fill[] {
  const s = el.s;
  const token = el.a["data-fill"];
  if (token && isColorValue(token)) {
    // Still parsed for its warnings: data-fill replaces the paint, not what the model is told about it.
    backgroundLayers(el, note);
    return [token];
  }

  const fills: Fill[] = [];
  const bg = colorHex(s["background-color"]);
  if (bg) fills.push(binder.bind(bg, "fill", el.a.class));
  fills.push(...backgroundLayers(el, note));
  // background-clip: text paints the background into the glyphs: the text runs carry it, the box has none.
  return clipsText(el) ? [] : fills;
}

const clipsText = (el: RawEl) => el.s["background-clip"] === "text" || el.s["-webkit-background-clip"] === "text";

/** background-image layers as fills, bottom first (Figma's paint order). */
function backgroundLayers(el: RawEl, note: (text: string) => void): Fill[] {
  if (clipsText(el)) return [];
  const fills: Fill[] = [];
  for (const layer of parseBackgroundImage(el.s["background-image"], el).reverse()) {
    if (layer.type === "unsupported") note(`background ${layer.what} is not supported`);
    else if (layer.type === "image") {
      if (/^https:\/\//.test(layer.url))
        fills.push({ type: "image", url: layer.url, fit: el.s["background-size"] === "contain" ? "fit" : "fill" });
      else note("background images must be https URLs");
    } else fills.push(layer);
  }
  return fills;
}

/**
 * Borders become inside strokes that take layout space (border-box), so padding stays the CSS padding.
 * Transparent borders (e.g. shadcn buttons) still occupy space: they become transparent strokes.
 */
function borderStroke(el: RawEl, binder: Binder): Out | undefined {
  const s = el.s;
  const sides = SIDES.map((side) => {
    const style = s[`border-${side}-style`];
    return {
      w: style === "none" || style === "hidden" ? 0 : px(s[`border-${side}-width`]),
      color: s[`border-${side}-color`],
      style,
    };
  });
  const drawn = sides.find((b) => b.w > 0 && colorHex(b.color)) ?? sides.find((b) => b.w > 0);
  if (!drawn) return undefined;

  const widths = sides.map((b) => b.w);
  const hex = colorHex(drawn.color);
  const given = el.a["data-stroke"];
  const color = given && isColorValue(given) ? given : hex ? binder.bind(hex, "stroke", el.a.class) : "#00000000";
  const stroke: Out = { color, width: widths.every((w) => w === widths[0]) ? widths[0] : widths };
  if (drawn.style === "dashed") stroke.dash = [drawn.w * 3, drawn.w * 2];
  if (drawn.style === "dotted") stroke.dash = [drawn.w, drawn.w];
  return stroke;
}

/** Corner radii, capped at half the shorter side (what CSS draws): one value when all are equal. */
function radiusOf(el: RawEl): number | number[] | undefined {
  const max = Math.min(el.w, el.h) / 2;
  const corners = CORNERS.map((c) => {
    const first = (el.s[`border-${c}-radius`] ?? "").split(" ")[0] ?? "";
    const n = first.endsWith("%") ? (parseFloat(first) / 100) * Math.min(el.w, el.h) : px(first);
    return r2(Math.min(Math.max(0, n), max));
  });
  if (corners.every((c) => c === 0)) return undefined;
  return corners.every((c) => c === corners[0]) ? corners[0] : corners;
}

/** overflow-y-auto computes overflow-x to auto as well: an axis scrolls only when its content overflows. */
function scrollOf(el: RawEl, overflow: (string | undefined)[]): Visual["scroll"] {
  let right = 0;
  let bottom = 0;
  for (const k of el.kids) {
    right = Math.max(right, k.x + k.w);
    bottom = Math.max(bottom, k.y + k.h);
  }
  const overflows = [right > el.x + el.w + EPS, bottom > el.y + el.h + EPS];
  const [x, y] = overflow.map((o, i) => (o === "auto" || o === "scroll") && overflows[i]);
  if (!x && !y) return undefined;
  return x && y ? "both" : x ? "horizontal" : "vertical";
}
