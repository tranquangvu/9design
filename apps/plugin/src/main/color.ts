export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** "#RGB" | "#RRGGBB" | "#RRGGBBAA" → 0..1 channels. Returns null when malformed. */
export function parseHex(hex: string): Rgba | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) return null;
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
}

export function solid(hex: string): SolidPaint | null {
  const c = parseHex(hex);
  if (!c) return null;
  return { type: "SOLID", color: { r: c.r, g: c.g, b: c.b }, opacity: c.a };
}

export function toHex(color: RGB, opacity = 1): string {
  const ch = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0");
  const base = `#${ch(color.r)}${ch(color.g)}${ch(color.b)}`;
  return opacity < 1 ? base + ch(opacity) : base;
}

/** First visible solid paint as hex, if any. */
export function firstSolidHex(paints: ReadonlyArray<Paint> | PluginAPI["mixed"]): string | undefined {
  if (!Array.isArray(paints)) return undefined;
  const p = (paints as ReadonlyArray<Paint>).find((x) => x.type === "SOLID" && x.visible !== false) as
    SolidPaint | undefined;
  return p ? toHex(p.color, p.opacity ?? 1) : undefined;
}

export interface GradientSpec {
  type: "linear" | "radial";
  angle?: number;
  stops: { color: string; position: number }[];
}

/**
 * DSL gradient → Figma paint. `gradientTransform` maps the node's unit square to
 * gradient space (the gradient runs along x from 0 to 1). A CSS angle is applied
 * in the unit square, so "to bottom right" (135°) runs corner to corner on any aspect ratio.
 */
export function gradientPaint(g: GradientSpec): GradientPaint | null {
  const stops: ColorStop[] = [];
  for (const s of g.stops) {
    const c = parseHex(s.color);
    if (!c) return null;
    stops.push({ position: Math.min(1, Math.max(0, s.position)), color: c });
  }
  if (g.type === "radial")
    return {
      type: "GRADIENT_RADIAL",
      gradientTransform: [
        [1, 0, 0],
        [0, 1, 0],
      ],
      gradientStops: stops,
    };
  const rad = ((g.angle ?? 180) * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const len = Math.abs(dx) + Math.abs(dy);
  const a = dx / len;
  const b = dy / len;
  return {
    type: "GRADIENT_LINEAR",
    gradientTransform: [
      [a, b, 0.5 - (a + b) / 2],
      [-b, a, 0.5 - (a - b) / 2],
    ],
    gradientStops: stops,
  };
}

/** Figma gradient paint → DSL gradient (angle recovered from the transform's direction). */
export function gradientSpec(p: GradientPaint): GradientSpec | undefined {
  if (p.type !== "GRADIENT_LINEAR" && p.type !== "GRADIENT_RADIAL") return undefined;
  const stops = p.gradientStops.map((s) => ({
    color: toHex(s.color, s.color.a),
    position: Math.round(s.position * 1000) / 1000,
  }));
  if (p.type === "GRADIENT_RADIAL") return { type: "radial", stops };
  const [[a, b]] = p.gradientTransform as unknown as [[number, number, number]];
  const angle = Math.round(((Math.atan2(a, -b) * 180) / Math.PI + 360) % 360);
  return { type: "linear", angle, stops };
}
