import {
  contrast,
  DEFAULT_DESIGN_SYSTEM,
  FONTS,
  hexToOklch,
  luminance,
  parseDesignSystem,
  RADII,
  type DesignSurvey,
  type DesignSystem,
  type ThemeColors,
} from "@9design/shared";

/**
 * A design system learned from the designs already in a file that has none (no variables, styles or
 * style guide): everything they show about the product's style. What maps onto a design system
 * (fonts, colors for every surface, radius, appearance, density) goes into it; the rest (type scale,
 * weights, spacing rhythm, shadows) goes to the model as the style to follow. New screens then match
 * the old ones instead of 9design's neutral default.
 */

/** Fewer text layers than this is not a style to learn from (an empty file, a few sketches). */
const MIN_TEXTS = 5;

export interface LearnedStyle {
  /** The observed style in a few words per value, for the model and the user. */
  summary: Record<string, string>;
  /** Observed fonts 9design cannot use (not in its Google Fonts list). */
  missingFonts: string[];
}

export interface Learned {
  system: DesignSystem;
  style: LearnedStyle;
}

const family = (name: string) => FONTS.find((f) => f.family.toLowerCase() === name.trim().toLowerCase())?.family;

/** A color with a hue of its own (a brand or accent color), not a gray, near-white or near-black. */
function chromatic(hex: string): boolean {
  const c = hexToOklch(hex);
  return !!c && c.c >= 0.06 && c.l > 0.25 && c.l < 0.92;
}

const px = (rem: number) => `${Math.round(rem * 16)}px`;

/** A red hue: the designs' error / destructive color. */
function reddish(hex: string): boolean {
  const c = hexToOklch(hex);
  return !!c && chromatic(hex) && (c.h < 40 || c.h > 345);
}

/** The values used at least a few times, in scale order: a rhythm rather than one-offs. */
function scale(counts: { key: number; count: number }[] | undefined, min = 2): number[] {
  return (counts ?? [])
    .filter((c) => c.count >= min)
    .map((c) => c.key)
    .sort((a, b) => a - b);
}

/** The middle of the most used values (weighted), or undefined. */
function typical(counts: { key: number; count: number }[] | undefined): number | undefined {
  const sorted = [...(counts ?? [])].sort((a, b) => a.key - b.key);
  const total = sorted.reduce((n, c) => n + c.count, 0);
  let seen = 0;
  for (const c of sorted) if ((seen += c.count) >= total / 2) return c.key;
  return undefined;
}

export function learnDesignSystem(survey: DesignSurvey): Learned | null {
  if (survey.texts < MIN_TEXTS) return null;
  const summary: Record<string, string> = {};

  // Fonts: the most used one 9design can load, and the headings' when they differ.
  const missingFonts = survey.fonts
    .slice(0, 3)
    .map((f) => f.key)
    .filter((f) => !family(f));
  const font = survey.fonts.map((f) => family(f.key)).find(Boolean) ?? DEFAULT_DESIGN_SYSTEM.font;
  const heading = survey.headingFonts.map((f) => family(f.key)).find(Boolean);
  const headingFont = heading && heading !== font ? heading : null;
  summary.font = font;
  if (headingFont) summary.headingFont = headingFont;

  // Background and appearance: what the screens are filled with.
  const background = survey.backgrounds[0]?.key ?? survey.fills.find((f) => !chromatic(f.key))?.key;
  const mode: DesignSystem["mode"] = background && luminance(background) < 0.25 ? "dark" : "light";
  if (background) summary.background = background;
  summary.mode = mode;

  // Text: the most used readable color, then a quieter one for secondary text.
  const readable = (hex: string, min: number) => !background || contrast(hex, background) >= min;
  const foreground = survey.textColors.find((c) => !chromatic(c.key) && readable(c.key, 4.5))?.key;
  const muted = survey.textColors.find(
    (c) => c.key !== foreground && c.key !== background && !chromatic(c.key) && readable(c.key, 3),
  )?.key;
  if (foreground) summary.foreground = foreground;
  if (muted) summary.mutedForeground = muted;

  // Brand: the color with a hue that the designs use most, buttons and fills counting more than text.
  const score = new Map<string, number>();
  const add = (hex: string, n: number) => chromatic(hex) && score.set(hex, (score.get(hex) ?? 0) + n);
  for (const f of survey.fills) add(f.key, f.count * 3);
  for (const s of survey.strokes) add(s.key, s.count);
  for (const t of survey.textColors) add(t.key, t.count / 10);
  const brandColor = [...score].sort((a, b) => b[1] - a[1])[0]?.[0]?.toUpperCase() ?? null;
  if (brandColor) summary.brandColor = brandColor;

  // Borders: the most used gray stroke.
  const border = survey.strokes.find((s) => !chromatic(s.key) && s.key !== background)?.key;
  if (border) summary.border = border;

  // Surfaces: cards and panels, then a quieter fill (muted blocks, inputs), both neutral.
  const neutralSurfaces = (survey.surfaces ?? survey.fills)
    .map((f) => f.key)
    .filter((hex) => !chromatic(hex) && hex !== background);
  const card = neutralSurfaces[0];
  const mutedSurface = neutralSurfaces.find((hex) => hex !== card);
  if (card) summary.card = card;
  if (mutedSurface) summary.muted = mutedSurface;

  // Error / destructive: a red the designs use, unless it is the brand itself.
  const destructive = [...survey.fills, ...survey.textColors, ...survey.strokes]
    .map((c) => c.key.toUpperCase())
    .find((hex) => reddish(hex) && hex !== brandColor);
  if (destructive) summary.destructive = destructive;

  // Type scale and weights: what the model follows when it sizes text.
  const sizes = scale(survey.fontSizes, 3);
  if (sizes.length) summary.typeScale = sizes.map((n) => `${n}px`).join(", ");
  const weights = (survey.fontWeights ?? []).slice(0, 4).map((w) => w.key);
  if (weights.length) summary.weights = weights.join(", ");

  // Spacing rhythm and density.
  const gaps = scale(survey.gaps);
  const paddings = scale(survey.paddings);
  if (gaps.length) summary.gaps = gaps.map((n) => `${n}px`).join(", ");
  if (paddings.length) summary.paddings = paddings.map((n) => `${n}px`).join(", ");
  const padding = typical(survey.paddings);

  // Shadows: none, or the most used one.
  const shadow = survey.shadows?.[0];
  if (shadow) {
    const [y, blur, alpha] = shadow.key.split("/");
    summary.shadows = `y ${y}px, blur ${blur}px, ${alpha}% opacity (on ${shadow.count} layers)`;
  } else if (survey.frames) summary.shadows = "none (flat)";

  // Radius: the most used corner radius is taken as the base (lg); the scale derives from it.
  const common = survey.radii[0]?.key;
  const radius =
    common === undefined
      ? DEFAULT_DESIGN_SYSTEM.radius
      : RADII.reduce((best, r) => (Math.abs(r * 16 - common) < Math.abs(best * 16 - common) ? r : best), RADII[0]);
  if (common !== undefined) summary.radius = `${common}px (rounded-lg ${px(radius)})`;

  // The style preset closest to the designs' shape: sharp, compact, roomy and round, or plain.
  const style: DesignSystem["style"] =
    common === 0
      ? "lyra"
      : padding !== undefined && padding <= 12
        ? "nova"
        : padding !== undefined && padding >= 24 && (common ?? 0) >= 16
          ? "maia"
          : DEFAULT_DESIGN_SYSTEM.style;
  summary.style = style;

  const tokens: Partial<ThemeColors> = {};
  if (background) tokens.background = background.toUpperCase();
  if (foreground) tokens.foreground = foreground.toUpperCase();
  if (muted) tokens["muted-foreground"] = muted.toUpperCase();
  if (border) {
    tokens.border = border.toUpperCase();
    tokens.input = border.toUpperCase();
  }
  if (card) tokens.card = card.toUpperCase();
  if (mutedSurface) tokens.muted = mutedSurface.toUpperCase();
  if (destructive) tokens.destructive = destructive;

  const system = parseDesignSystem({
    ...DEFAULT_DESIGN_SYSTEM,
    style,
    font,
    headingFont,
    accent: brandColor ? null : DEFAULT_DESIGN_SYSTEM.accent,
    brandColor,
    radius,
    mode,
    overrides: Object.keys(tokens).length ? { [mode]: tokens } : {},
  });
  return system ? { system, style: { summary, missingFonts } } : null;
}

/** The prompt section for a file whose designs have a style but no design system yet. */
export function learnedStylePrompt(learned: Learned, survey: Pick<DesignSurvey, "frames">): string {
  const s = learned.style.summary;
  const lines = [
    `- Fonts: ${s.font}${s.headingFont ? `; headings: ${s.headingFont}` : ""}${s.weights ? ` (weights: ${s.weights})` : ""}`,
    s.typeScale && `- Type scale: ${s.typeScale}`,
    `- Appearance: ${s.mode}${s.background ? `, background ${s.background}` : ""}`,
    s.foreground && `- Text: ${s.foreground}${s.mutedForeground ? `, secondary text ${s.mutedForeground}` : ""}`,
    s.brandColor && `- Brand / accent color: ${s.brandColor}`,
    (s.card || s.muted) &&
      `- Surfaces: ${[s.card && `cards ${s.card}`, s.muted && `muted blocks ${s.muted}`].filter(Boolean).join(", ")}`,
    s.border && `- Borders and inputs: ${s.border}`,
    s.destructive && `- Errors / destructive: ${s.destructive}`,
    s.radius && `- Corner radius: ${s.radius}`,
    (s.gaps || s.paddings) &&
      `- Spacing: ${[s.gaps && `gaps ${s.gaps}`, s.paddings && `padding ${s.paddings}`].filter(Boolean).join("; ")}`,
    s.shadows && `- Shadows: ${s.shadows}`,
    `- Closest style preset: ${s.style}`,
    learned.style.missingFonts.length &&
      `- Not available in 9design (stand-in above): ${learned.style.missingFonts.join(", ")}`,
  ].filter(Boolean);
  return `# Existing designs (their style)
This file has no design system or style guide yet, but ${survey.frames} screens with a style of their own; new designs must look like part of the same product. What they use:
${lines.join("\n")}
Before the first new design, set the design system up from them with these values (in the plan's designSystem when you plan, else set_design_system) (style, font, headingFont, brandColor, mode, radius, and overrides for background, foreground, muted-foreground, card, muted, border, input and destructive). Without it, a design system with exactly these values is applied at the first render_html. Then follow the rest as you design: the type scale and weights, the spacing rhythm and the shadows (or their absence). These are examples of what to keep; look at the existing screens (get_page_overview, screenshot) and match everything else they show too: layout, density, how buttons, cards, inputs, navigation and icons look.`;
}
