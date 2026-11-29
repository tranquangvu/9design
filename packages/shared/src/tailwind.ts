import type { Shadow } from "./dsl";

/**
 * Tailwind CSS v4 default theme values used as design tokens, so that every
 * token in a Figma file reads like the class a developer writes
 * (`text-sm`, `font-medium`, `rounded-md`, `shadow-md`, `p-4`).
 * Values from tailwindcss/theme.css. Zod-free apart from a type import.
 */

/** text-* → [font size, line height] in px. */
export const TAILWIND_TEXT: Record<string, [number, number]> = {
  xs: [12, 16],
  sm: [14, 20],
  base: [16, 24],
  lg: [18, 28],
  xl: [20, 28],
  "2xl": [24, 32],
  "3xl": [30, 36],
  "4xl": [36, 40],
  "5xl": [48, 48],
  "6xl": [60, 60],
  "7xl": [72, 72],
  "8xl": [96, 96],
  "9xl": [128, 128],
};

/** font-* weights. */
export const TAILWIND_FONT_WEIGHT: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  normal: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};

/** tracking-* in em. */
export const TAILWIND_TRACKING: Record<string, number> = {
  tighter: -0.05,
  tight: -0.025,
  normal: 0,
  wide: 0.025,
  wider: 0.05,
  widest: 0.1,
};

const black = (a: number) =>
  `#000000${Math.round(a * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase()}`;

/** shadow-* as DSL shadows (top first, like CSS). */
export const TAILWIND_SHADOW: Record<string, Shadow[]> = {
  "2xs": [{ color: black(0.05), x: 0, y: 1, blur: 0 }],
  xs: [{ color: black(0.05), x: 0, y: 1, blur: 2 }],
  sm: [
    { color: black(0.1), x: 0, y: 1, blur: 3 },
    { color: black(0.1), x: 0, y: 1, blur: 2, spread: -1 },
  ],
  md: [
    { color: black(0.1), x: 0, y: 4, blur: 6, spread: -1 },
    { color: black(0.1), x: 0, y: 2, blur: 4, spread: -2 },
  ],
  lg: [
    { color: black(0.1), x: 0, y: 10, blur: 15, spread: -3 },
    { color: black(0.1), x: 0, y: 4, blur: 6, spread: -4 },
  ],
  xl: [
    { color: black(0.1), x: 0, y: 20, blur: 25, spread: -5 },
    { color: black(0.1), x: 0, y: 8, blur: 10, spread: -6 },
  ],
  "2xl": [{ color: black(0.25), x: 0, y: 25, blur: 50, spread: -12 }],
};

const shadowKey = (shadows: Shadow[]) =>
  shadows.map((s) => `${s.color.toUpperCase()}|${s.x}|${s.y}|${s.blur}|${s.spread ?? 0}|${s.inset ? 1 : 0}`).join(",");

/** Layers → shadow-* step, built once: the HTML converter looks up every shadowed box. */
const SHADOW_STEPS = new Map<string, string>();
for (const [step, layers] of Object.entries(TAILWIND_SHADOW)) {
  const key = shadowKey(layers);
  // The first step wins on equal layers, as a search in declaration order would.
  if (!SHADOW_STEPS.has(key)) SHADOW_STEPS.set(key, step);
}

/** The shadow-* step whose layers equal these shadows exactly (colors compared case-insensitively). */
export function matchShadow(shadows: Shadow[]): string | undefined {
  return SHADOW_STEPS.get(shadowKey(shadows));
}
