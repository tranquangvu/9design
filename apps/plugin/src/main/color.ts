export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** "#RGB" | "#RRGGBB" | "#RRGGBBAA" → 0..1 channels. Returns null when malformed. */
export function parseHex(hex: string): Rgba | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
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
  const p = (paints as ReadonlyArray<Paint>).find((x) => x.type === "SOLID" && x.visible !== false) as SolidPaint | undefined;
  return p ? toHex(p.color, p.opacity ?? 1) : undefined;
}
