/**
 * CSS color → hex. Chrome reports computed colors in the space they were
 * written in (Tailwind v4 uses oklch/oklab, color-mix() resolves to oklab), so
 * this handles every space a computed value can be in and maps it to sRGB
 * (out-of-gamut colors are clipped, like Figma's own sRGB documents).
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

type Vec3 = [number, number, number];

const mul = (m: number[][], v: Vec3): Vec3 => [
  m[0]![0]! * v[0] + m[0]![1]! * v[1] + m[0]![2]! * v[2],
  m[1]![0]! * v[0] + m[1]![1]! * v[1] + m[1]![2]! * v[2],
  m[2]![0]! * v[0] + m[2]![1]! * v[1] + m[2]![2]! * v[2],
];

const XYZ_D65_TO_LINEAR_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const D50_TO_D65 = [
  [0.9554734527042182, -0.023098536874261423, 0.0632593086610217],
  [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008],
  [0.012314001688319899, -0.020507696433477912, 1.3303659366080753],
];
const LINEAR_P3_TO_XYZ_D65 = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0, 0.04511338185890264, 1.043944368900976],
];

const gamma = (c: number) =>
  Math.abs(c) <= 0.0031308 ? 12.92 * c : Math.sign(c) * (1.055 * Math.abs(c) ** (1 / 2.4) - 0.055);
const linear = (c: number) =>
  Math.abs(c) <= 0.04045 ? c / 12.92 : Math.sign(c) * ((Math.abs(c) + 0.055) / 1.055) ** 2.4;

function oklabToLinear([L, a, b]: Vec3): Vec3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function labToLinear([L, a, b]: Vec3): Vec3 {
  const e = 216 / 24389;
  const k = 24389 / 27;
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k;
  const y = L > k * e ? fy ** 3 : L / k;
  const z = fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k;
  const d50: Vec3 = [x * 0.96422, y, z * 0.82521];
  return mul(XYZ_D65_TO_LINEAR_SRGB, mul(D50_TO_D65, d50));
}

const polar = (L: number, c: number, h: number): Vec3 => [
  L,
  c * Math.cos((h * Math.PI) / 180),
  c * Math.sin((h * Math.PI) / 180),
];

/** Number, percentage (scaled to `pct`), or "none" (0). */
function num(token: string | undefined, pct = 1): number {
  if (token === undefined || token === "none") return 0;
  if (token.endsWith("%")) return (parseFloat(token) / 100) * pct;
  if (token.endsWith("deg")) return parseFloat(token);
  if (token.endsWith("turn")) return parseFloat(token) * 360;
  if (token.endsWith("rad")) return (parseFloat(token) * 180) / Math.PI;
  return parseFloat(token);
}

const NAMED: Record<string, Rgba> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 1, g: 1, b: 1, a: 1 },
};

/** Parse one CSS color (as Chrome serializes computed values). */
export function parseColor(input: string): Rgba | null {
  const value = input.trim().toLowerCase();
  if (NAMED[value]) return NAMED[value]!;
  if (value.startsWith("#")) return parseHex(value);
  const m = /^([a-z-]+)\((.*)\)$/.exec(value);
  if (!m) return null;
  const [, fn, body] = m as unknown as [string, string, string];
  const [main, alphaPart] = body.includes("/") ? body.split("/") : [body, undefined];
  const parts = main!.replace(/,/g, " ").trim().split(/\s+/);
  let alpha = alphaPart !== undefined ? num(alphaPart.trim(), 1) : 1;
  let rgbLinear: Vec3 | null = null;
  let rgb: Vec3 | null = null;

  switch (fn) {
    case "rgb":
    case "rgba": {
      if (parts.length === 4 && alphaPart === undefined) alpha = num(parts[3], 1);
      rgb = [num(parts[0], 255) / 255, num(parts[1], 255) / 255, num(parts[2], 255) / 255];
      break;
    }
    case "hsl":
    case "hsla": {
      if (parts.length === 4 && alphaPart === undefined) alpha = num(parts[3], 1);
      rgb = hslToRgb(
        num(parts[0]),
        num(parts[1], 1) * (parts[1]?.endsWith("%") ? 1 : 0.01),
        num(parts[2], 1) * (parts[2]?.endsWith("%") ? 1 : 0.01),
      );
      break;
    }
    case "oklab":
      rgbLinear = oklabToLinear([num(parts[0], 1), num(parts[1], 0.4), num(parts[2], 0.4)]);
      break;
    case "oklch":
      rgbLinear = oklabToLinear(polar(num(parts[0], 1), num(parts[1], 0.4), num(parts[2])));
      break;
    case "lab":
      rgbLinear = labToLinear([num(parts[0], 100), num(parts[1], 125), num(parts[2], 125)]);
      break;
    case "lch":
      rgbLinear = labToLinear(polar(num(parts[0], 100), num(parts[1], 150), num(parts[2])));
      break;
    case "color": {
      const [space, ...rest] = parts;
      const v: Vec3 = [num(rest[0], 1), num(rest[1], 1), num(rest[2], 1)];
      if (space === "srgb") rgb = v;
      else if (space === "srgb-linear") rgbLinear = v;
      else if (space === "display-p3")
        rgbLinear = mul(XYZ_D65_TO_LINEAR_SRGB, mul(LINEAR_P3_TO_XYZ_D65, v.map(linear) as Vec3));
      else if (space === "xyz" || space === "xyz-d65") rgbLinear = mul(XYZ_D65_TO_LINEAR_SRGB, v);
      else if (space === "xyz-d50") rgbLinear = mul(XYZ_D65_TO_LINEAR_SRGB, mul(D50_TO_D65, v));
      else return null;
      break;
    }
    default:
      return null;
  }
  if (rgbLinear) rgb = rgbLinear.map(gamma) as Vec3;
  if (!rgb || rgb.some((c) => Number.isNaN(c)) || Number.isNaN(alpha)) return null;
  const clip = (c: number) => Math.min(1, Math.max(0, c));
  return { r: clip(rgb[0]), g: clip(rgb[1]), b: clip(rgb[2]), a: clip(alpha) };
}

function hslToRgb(h: number, s: number, l: number): Vec3 {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

function parseHex(hex: string): Rgba | null {
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return null;
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
}

export function toHex(c: Rgba, opacity = 1): string {
  const ch = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  const a = c.a * opacity;
  return `#${ch(c.r)}${ch(c.g)}${ch(c.b)}${a < 0.998 ? ch(a) : ""}`;
}

/** Hex for a CSS color, or null when it is transparent or unparseable. */
export function colorHex(input: string | undefined): string | null {
  if (!input) return null;
  const c = parseColor(input);
  if (!c || c.a < 0.004) return null;
  return toHex(c);
}
