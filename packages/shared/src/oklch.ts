/**
 * Small, dependency-free color math for custom theme colors: sRGB hex ⇄ OKLCH
 * (with gamut mapping by reducing chroma) and WCAG contrast. Zod-free so the
 * plugin UI can use it for its live preview.
 */

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

type Rgb = [number, number, number];

/** Bisection steps when reducing chroma into the sRGB gamut (2^-24 of the chroma: far below one 8-bit step). */
const GAMUT_STEPS = 24;

/** Slack for float error at the gamut edges, so pure sRGB colors round-trip without losing chroma. */
const GAMUT_EPSILON = 1e-4;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** #RGB, #RRGGBB or #RRGGBBAA (the # is optional) → sRGB channels in 0..1. Alpha is dropped. */
export function hexToRgb(hex: string): Rgb | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) return null;

  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
}

/** Linear-light sRGB channels of a hex color. */
function linearRgb(hex: string): Rgb | null {
  const rgb = hexToRgb(hex);
  return rgb ? (rgb.map(toLinear) as Rgb) : null;
}

/** Hex → OKLCH (Björn Ottosson's matrices). Hue is 0 for achromatic colors, where it is meaningless. */
export function hexToOklch(hex: string): Oklch | null {
  const rgb = linearRgb(hex);
  if (!rgb) return null;

  const [r, g, b] = rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const c = Math.sqrt(A * A + B * B);
  const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

/**
 * OKLCH at a given chroma → linear sRGB, for a fixed lightness and hue. `cos` and `sin` are the
 * hue's, computed once by the caller: gamut mapping evaluates the same hue at many chromas.
 */
function oklchToLinear(l: number, c: number, cos: number, sin: number): Rgb {
  const a = c * cos;
  const b = c * sin;
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -GAMUT_EPSILON && v <= 1 + GAMUT_EPSILON);

const channelHex = (v: number) =>
  Math.round(clamp01(toGamma(clamp01(v))) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();

/** OKLCH → hex; out-of-gamut colors keep lightness and hue and lose chroma until they fit. */
export function oklchToHex(color: Oklch): string {
  const l = clamp01(color.l);
  const hue = (color.h * Math.PI) / 180;
  const cos = Math.cos(hue);
  const sin = Math.sin(hue);

  let c = Math.max(0, color.c);
  let rgb = oklchToLinear(l, c, cos, sin);
  if (!inGamut(rgb)) {
    // Chroma 0 (a gray) is always in gamut, so bisect between it and the requested chroma.
    let lo = 0;
    let hi = c;
    for (let i = 0; i < GAMUT_STEPS; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(l, mid, cos, sin))) lo = mid;
      else hi = mid;
    }
    c = lo;
    rgb = oklchToLinear(l, c, cos, sin);
  }

  return `#${rgb.map(channelHex).join("")}`;
}

/** WCAG 2 relative luminance (0 for an invalid color). */
export function luminance(hex: string): number {
  const rgb = linearRgb(hex);
  if (!rgb) return 0;

  const [r, g, b] = rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio (1–21). Alpha is ignored. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const isHex6 = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
export const isHex = (v: unknown): v is string => typeof v === "string" && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);
