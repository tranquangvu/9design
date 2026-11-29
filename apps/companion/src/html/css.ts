import type { Gradient, Shadow } from "@9design/shared";
import { colorHex, parseColor, toHex } from "./color";

/** Parsing of computed CSS values (as Chrome serializes them) into DSL values. */

/** Split on a separator outside parentheses and quotes. */
export function splitTop(value: string, sep: "," | " " = ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const ch of value) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && (sep === " " ? /\s/.test(ch) : ch === sep)) {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

export const px = (v: string | undefined): number => {
  const n = parseFloat(v ?? "");
  return Number.isFinite(n) ? n : 0;
};

const isLength = (t: string) => /^-?[\d.]+(px)?$/.test(t) || t === "0";

/** box-shadow → DSL shadows (top first). Transparent and empty shadows (Tailwind's `0 0 #0000` placeholders) are dropped. */
export function parseShadows(value: string | undefined): Shadow[] {
  if (!value || value === "none") return [];
  const shadows: Shadow[] = [];
  for (const layer of splitTop(value)) {
    const tokens = splitTop(layer, " ");
    const inset = tokens.includes("inset");
    const lengths = tokens.filter(isLength).map(px);
    const colorToken = tokens.find((t) => t !== "inset" && !isLength(t));
    const color = colorHex(colorToken ?? "black");
    if (!color || lengths.length < 2) continue;
    const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
    if (!x && !y && !blur && !spread) continue;
    shadows.push({ color, x, y, blur, ...(spread ? { spread } : {}), ...(inset ? { inset: true } : {}) });
  }
  return shadows;
}

/** blur(8px) inside a filter / backdrop-filter value. */
export function parseBlur(value: string | undefined): number {
  const m = /blur\(\s*([\d.]+)px\s*\)/.exec(value ?? "");
  return m ? parseFloat(m[1]!) : 0;
}

const DIRECTIONS: Record<string, number> = {
  "to top": 0,
  "to top right": 45,
  "to right top": 45,
  "to right": 90,
  "to bottom right": 135,
  "to right bottom": 135,
  "to bottom": 180,
  "to bottom left": 225,
  "to left bottom": 225,
  "to left": 270,
  "to top left": 315,
  "to left top": 315,
};

function angleOf(token: string): number | null {
  const t = token.replace(/\s+in\s+[a-z-]+(\s+(shorter|longer|increasing|decreasing)\s+hue)?$/, "").trim();
  if (t in DIRECTIONS) return DIRECTIONS[t]!;
  const m = /^(-?[\d.]+)(deg|turn|rad|grad)$/.exec(t);
  if (!m) return null;
  const n = parseFloat(m[1]!);
  return m[2] === "deg" ? n : m[2] === "turn" ? n * 360 : m[2] === "rad" ? (n * 180) / Math.PI : n * 0.9;
}

export type BackgroundLayer = Gradient | { type: "image"; url: string } | { type: "unsupported"; what: string };

/** background-image → layers, top first (CSS order). */
export function parseBackgroundImage(value: string | undefined, box: { w: number; h: number }): BackgroundLayer[] {
  if (!value || value === "none") return [];
  return splitTop(value).map((layer): BackgroundLayer => {
    const m = /^([a-z-]+)\((.*)\)$/s.exec(layer.trim());
    if (!m) return { type: "unsupported", what: layer.slice(0, 40) };
    const [, fn, body] = m as unknown as [string, string, string];
    if (fn === "url") return { type: "image", url: body.trim().replace(/^["']|["']$/g, "") };
    if (fn === "linear-gradient" || fn === "radial-gradient")
      return parseGradient(fn, body, box) ?? { type: "unsupported", what: fn };
    return { type: "unsupported", what: fn };
  });
}

function parseGradient(fn: string, body: string, box: { w: number; h: number }): Gradient | null {
  const args = splitTop(body);
  let angle = 180;
  if (fn === "linear-gradient") {
    const a = angleOf(args[0] ?? "");
    if (a !== null) {
      angle = a;
      args.shift();
    } else if (/^in\s/.test(args[0] ?? "")) args.shift();
  } else if (args[0] && !parseColor(splitTop(args[0], " ")[0]!)) {
    args.shift(); // shape / size / position
  }
  const rad = (angle * Math.PI) / 180;
  const length =
    fn === "linear-gradient"
      ? Math.abs(box.w * Math.sin(rad)) + Math.abs(box.h * Math.cos(rad))
      : Math.max(box.w, box.h) / 2;

  const raw: { color: string; position: number | null }[] = [];
  for (const arg of args) {
    const tokens = splitTop(arg, " ");
    const parsed = parseColor(tokens[0]!);
    if (!parsed) continue; // a color hint ("30%") or something unsupported
    const color = toHex(parsed); // keeps fully transparent stops (fades)
    const positions = tokens
      .slice(1)
      .map((p) => (p.endsWith("%") ? parseFloat(p) / 100 : p.endsWith("px") && length ? parseFloat(p) / length : null));
    if (!positions.length) raw.push({ color, position: null });
    for (const position of positions) raw.push({ color, position });
  }
  if (raw.length < 2) return null;
  // CSS stop fix-up: first 0, last 1, monotonic, missing ones spread evenly.
  if (raw[0]!.position === null) raw[0]!.position = 0;
  if (raw.at(-1)!.position === null) raw.at(-1)!.position = 1;
  let max = 0;
  for (const s of raw) if (s.position !== null) max = s.position = Math.max(max, s.position);
  for (let i = 1; i < raw.length; i++) {
    if (raw[i]!.position !== null) continue;
    let j = i;
    while (raw[j]!.position === null) j++;
    const start = raw[i - 1]!.position!;
    const step = (raw[j]!.position! - start) / (j - i + 1);
    for (let k = i; k < j; k++) raw[k]!.position = start + step * (k - i + 1);
  }
  const stops = raw
    .slice(0, 16)
    .map((s) => ({ color: s.color, position: Math.round(Math.min(1, Math.max(0, s.position!)) * 1000) / 1000 }));
  return fn === "linear-gradient"
    ? { type: "linear", angle: Math.round(angle * 100) / 100, stops }
    : { type: "radial", stops };
}

/** System and generic families Figma cannot use; the next family in the stack (or the default) is used instead. */
export const SYSTEM_FONTS = new Set([
  "-apple-system",
  "blinkmacsystemfont",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "emoji",
  "math",
  "segoe ui",
  "segoe ui emoji",
  "segoe ui symbol",
  "apple color emoji",
  "noto color emoji",
  "sfmono-regular",
  "sf pro",
  "sf pro text",
  "sf pro display",
  "menlo",
  "monaco",
  "consolas",
  "liberation mono",
]);

export const DEFAULT_FONTS = { sans: "Inter", serif: "Source Serif 4", mono: "JetBrains Mono" } as const;

/** First usable family of a font-family stack. */
export function primaryFamily(value: string | undefined): string {
  const families = splitTop(value ?? "").map((f) => f.replace(/^["']|["']$/g, "").trim());
  for (const f of families) if (f && !SYSTEM_FONTS.has(f.toLowerCase())) return f;
  const generic = families.map((f) => f.toLowerCase());
  if (generic.some((f) => f.includes("mono"))) return DEFAULT_FONTS.mono;
  if (generic.some((f) => f === "serif" || f === "ui-serif")) return DEFAULT_FONTS.serif;
  return DEFAULT_FONTS.sans;
}
