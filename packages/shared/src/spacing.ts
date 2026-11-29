/**
 * Tailwind CSS spacing scale (4px grid), used for gaps and padding when a
 * project has a design system: values are snapped to it and bound to
 * `spacing/<step>` variables in the file. Zod-free (used by the plugin sandbox too).
 */

/** Tailwind step → pixels (`p-4` = 16px). */
export const TAILWIND_SPACING: Record<string, number> = {
  "0": 0,
  px: 1,
  "0.5": 2,
  "1": 4,
  "1.5": 6,
  "2": 8,
  "2.5": 10,
  "3": 12,
  "3.5": 14,
  "4": 16,
  "5": 20,
  "6": 24,
  "7": 28,
  "8": 32,
  "9": 36,
  "10": 40,
  "11": 44,
  "12": 48,
  "14": 56,
  "16": 64,
  "20": 80,
  "24": 96,
  "28": 112,
  "32": 128,
  "36": 144,
  "40": 160,
  "44": 176,
  "48": 192,
  "52": 208,
  "56": 224,
  "60": 240,
  "64": 256,
  "72": 288,
  "80": 320,
  "96": 384,
};

/**
 * The Figma variable for a step. Figma refuses "." in variable names, so the fractional steps
 * (p-0.5, gap-1.5, …) are spacing/0_5, spacing/1_5, …; their code syntax and description keep the class.
 */
export const spacingVariable = (step: string) => `spacing/${step.replace(".", "_")}`;

/** The scale's pixel values, ascending. */
const VALUES = [...new Set(Object.values(TAILWIND_SPACING))].sort((a, b) => a - b);
// Indexing, not `.at(-1)`: this module reaches the Figma sandbox (via constants), which targets ES2017.
const LARGEST = VALUES[VALUES.length - 1]!;

/** Nearest value on the Tailwind scale (negative values snap symmetrically; beyond the scale they are rounded to 4px). */
export function snapSpacing(px: number): number {
  const sign = px < 0 ? -1 : 1;
  const v = Math.abs(px);
  if (v > LARGEST) return sign * Math.round(v / 4) * 4;

  // Ties go to the smaller value (the first one found).
  let best = VALUES[0]!;
  for (const s of VALUES) if (Math.abs(s - v) < Math.abs(best - v)) best = s;

  // `|| 0` turns -0 (a negative value snapped to 0) into 0.
  return sign * best || 0;
}
