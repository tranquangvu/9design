import { contrast, hexToOklch, isHex, isHex6, oklchToHex, type Oklch } from "./oklch";
import { ACCENT_COLORS, BASE_COLORS, THEME_TOKENS, type ThemeColors, type ThemeToken } from "./themes";

/**
 * Design-system choices a project starts from, modelled on shadcn/ui's
 * project builder: a style preset, a base (neutral) color, an accent theme,
 * fonts, radius, an icon library and the default appearance. Zod-free so the
 * plugin UI can preview it and the companion can expand it into tokens.
 */

/** Radius keys resolve against the project's radius scale (see radiusPx). */
export type RadiusKey = "none" | "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "full";
export interface StylePreview {
  /** Default control height (px). */
  control: number;
  controlRadius: RadiusKey;
  inputRadius: RadiusKey;
  cardRadius: RadiusKey;
  cardPadding: number;
  fontSize: number;
  upper?: boolean;
  filledInputs?: boolean;
  underlineInputs?: boolean;
  shadow?: "xs" | "sm" | "md";
}

export const STYLE_PRESETS = [
  { id: "vega", title: "Vega", description: "Clean, neutral and familiar.", preview: { control: 36, controlRadius: "md", inputRadius: "md", cardRadius: "xl", cardPadding: 24, fontSize: 14, shadow: "xs" } },
  { id: "nova", title: "Nova", description: "Reduced padding and margins.", preview: { control: 32, controlRadius: "lg", inputRadius: "lg", cardRadius: "xl", cardPadding: 16, fontSize: 14 } },
  { id: "maia", title: "Maia", description: "Rounded, with generous spacing.", preview: { control: 36, controlRadius: "4xl", inputRadius: "4xl", cardRadius: "2xl", cardPadding: 24, fontSize: 14, filledInputs: true } },
  { id: "lyra", title: "Lyra", description: "Boxy and sharp. Made for mono fonts.", preview: { control: 32, controlRadius: "none", inputRadius: "none", cardRadius: "none", cardPadding: 16, fontSize: 12 } },
  { id: "mira", title: "Mira", description: "Made for compact interfaces.", preview: { control: 28, controlRadius: "md", inputRadius: "md", cardRadius: "lg", cardPadding: 16, fontSize: 12 } },
  { id: "luma", title: "Luma", description: "Fluid, luminous and soft.", preview: { control: 36, controlRadius: "4xl", inputRadius: "3xl", cardRadius: "4xl", cardPadding: 24, fontSize: 14, filledInputs: true, shadow: "md" } },
  { id: "sera", title: "Sera", description: "Editorial and typographic.", preview: { control: 40, controlRadius: "none", inputRadius: "none", cardRadius: "none", cardPadding: 32, fontSize: 12, upper: true, underlineInputs: true, shadow: "sm" } },
  { id: "rhea", title: "Rhea", description: "Like Luma, but compact.", preview: { control: 32, controlRadius: "2xl", inputRadius: "2xl", cardRadius: "2xl", cardPadding: 20, fontSize: 14, filledInputs: true, shadow: "sm" } },
] as const satisfies readonly { id: string; title: string; description: string; preview: StylePreview }[];

/** Pixel radius of a key for a base radius in rem (shadcn's scale: md = r − 2px, lg = r, xl = r + 4px, …). */
export function radiusPx(key: RadiusKey, radiusRem: number, height = 0): number {
  if (key === "none") return 0;
  if (key === "full") return height / 2 || 9999;
  const delta = { sm: -4, md: -2, lg: 0, xl: 4, "2xl": 8, "3xl": 12, "4xl": 16 }[key];
  const r = Math.max(0, radiusRem * 16 + delta);
  return height ? Math.min(r, height / 2) : r;
}

export type StyleId = (typeof STYLE_PRESETS)[number]["id"];

export type BaseColorId = keyof typeof BASE_COLORS;
export type AccentId = keyof typeof ACCENT_COLORS;
export const BASE_COLOR_IDS = Object.keys(BASE_COLORS) as BaseColorId[];
export const ACCENT_IDS = Object.keys(ACCENT_COLORS) as AccentId[];

export type FontKind = "sans" | "serif" | "mono";
/** Google Fonts families (all available in Figma). */
export const FONTS: { family: string; kind: FontKind }[] = [
  { family: "Geist", kind: "sans" },
  { family: "Inter", kind: "sans" },
  { family: "Noto Sans", kind: "sans" },
  { family: "Nunito Sans", kind: "sans" },
  { family: "Figtree", kind: "sans" },
  { family: "Roboto", kind: "sans" },
  { family: "Raleway", kind: "sans" },
  { family: "DM Sans", kind: "sans" },
  { family: "Public Sans", kind: "sans" },
  { family: "Outfit", kind: "sans" },
  { family: "Oxanium", kind: "sans" },
  { family: "Manrope", kind: "sans" },
  { family: "Space Grotesk", kind: "sans" },
  { family: "Montserrat", kind: "sans" },
  { family: "IBM Plex Sans", kind: "sans" },
  { family: "Source Sans 3", kind: "sans" },
  { family: "Instrument Sans", kind: "sans" },
  { family: "JetBrains Mono", kind: "mono" },
  { family: "Geist Mono", kind: "mono" },
  { family: "Noto Serif", kind: "serif" },
  { family: "Roboto Slab", kind: "serif" },
  { family: "Merriweather", kind: "serif" },
  { family: "Lora", kind: "serif" },
  { family: "Playfair Display", kind: "serif" },
  { family: "EB Garamond", kind: "serif" },
  { family: "Instrument Serif", kind: "serif" },
];

/** Base radius in rem (shadcn's `--radius`); the scale is derived from it. */
export const RADII = [0, 0.3, 0.5, 0.625, 0.75, 1] as const;

export const ICON_LIBRARIES = [
  { id: "lucide", title: "Lucide", prefix: "lucide", example: "lucide:arrow-right" },
  { id: "tabler", title: "Tabler", prefix: "tabler", example: "tabler:arrow-right" },
  { id: "hugeicons", title: "Hugeicons", prefix: "hugeicons", example: "hugeicons:arrow-right-01" },
  { id: "phosphor", title: "Phosphor", prefix: "ph", example: "ph:arrow-right" },
  { id: "remix", title: "Remix", prefix: "ri", example: "ri:arrow-right-line" },
] as const;
export type IconLibraryId = (typeof ICON_LIBRARIES)[number]["id"];

export interface DesignSystem {
  version: 1;
  style: StyleId;
  baseColor: BaseColorId;
  /** Accent theme; null keeps the base color's own (neutral) primary. Ignored when brandColor is set. */
  accent: AccentId | null;
  /** Custom brand color (#RRGGBB): primary, charts, ring and sidebar are generated from it. */
  brandColor?: string | null;
  /** Hand-picked token values, applied last (per appearance). */
  overrides?: { light?: Partial<ThemeColors>; dark?: Partial<ThemeColors> };
  font: string;
  /** null = same as font */
  headingFont: string | null;
  radius: number;
  icons: IconLibraryId;
  mode: "light" | "dark";
}

/** What the companion stores per project and reports to the plugin. */
export interface DesignSystemState {
  system: DesignSystem;
  /** Component sets created in the file (Button, Badge, …), with their variant options and text property keys. */
  components?: { name: string; id: string; properties: Record<string, { type: string; options?: string[]; default?: string | boolean }> }[];
  /** The component library frame on the Design System page. */
  componentsId?: string;
  /** When variables, text styles and the style guide were last written to the file. */
  appliedAt?: string;
  styleGuideId?: string;
}

export const DEFAULT_DESIGN_SYSTEM: DesignSystem = {
  version: 1,
  style: "vega",
  baseColor: "neutral",
  accent: null,
  brandColor: null,
  overrides: {},
  font: "Inter",
  headingFont: null,
  radius: 0.625,
  icons: "lucide",
  mode: "light",
};

/**
 * Theme colors for both appearances: the base color's tokens, then the brand
 * color's (or accent theme's) tokens, then the user's hand-picked overrides.
 */
export function resolveColors(
  ds: Pick<DesignSystem, "baseColor" | "accent" | "brandColor" | "overrides">,
): { light: ThemeColors; dark: ThemeColors } {
  const base = BASE_COLORS[ds.baseColor] ?? BASE_COLORS.neutral;
  const accent = ds.brandColor ? brandColors(ds.brandColor, base) : ds.accent ? ACCENT_COLORS[ds.accent] : undefined;
  return {
    light: { ...base.light, ...(accent?.light ?? {}), ...(ds.overrides?.light ?? {}) },
    dark: { ...base.dark, ...(accent?.dark ?? {}), ...(ds.overrides?.dark ?? {}) },
  };
}

/**
 * Accent tokens from one brand color, the way shadcn's accent themes are built:
 * primary is the color itself (lightened in dark mode until it stands out from
 * the background), its foreground is a tinted white or near-black (whichever
 * contrasts more), charts are five shades of the same hue, ring and sidebar
 * follow the primary.
 */
export function brandColors(hex: string, base: { light: ThemeColors; dark: ThemeColors }): { light: Partial<ThemeColors>; dark: Partial<ThemeColors> } {
  const o = hexToOklch(hex);
  if (!o) return { light: {}, dark: {} };
  const tint = Math.min(o.c * 0.08, 0.02);
  const white = oklchToHex({ l: 0.985, c: tint, h: o.h });
  const black = oklchToHex({ l: 0.21, c: Math.min(o.c * 0.15, 0.04), h: o.h });
  const on = (bg: string) => (contrast(bg, white) >= contrast(bg, black) ? white : black);

  const light = hex.toUpperCase();
  const darkColor: Oklch = { ...o };
  while (contrast(oklchToHex(darkColor), base.dark.background) < 3 && darkColor.l < 0.95) darkColor.l += 0.02;
  const dark = oklchToHex(darkColor);

  const shades = [0.81, 0.7, 0.62, 0.54, 0.46].map((l, i) => oklchToHex({ l, c: o.c * [0.55, 0.85, 1, 0.95, 0.85][i]!, h: o.h }));
  const charts = Object.fromEntries(shades.map((c, i) => [`chart-${i + 1}`, c])) as Partial<ThemeColors>;
  return {
    light: {
      primary: light,
      "primary-foreground": on(light),
      ring: oklchToHex({ l: Math.min(0.85, o.l + 0.15), c: o.c * 0.6, h: o.h }),
      ...charts,
      "sidebar-primary": light,
      "sidebar-primary-foreground": on(light),
      "sidebar-ring": oklchToHex({ l: Math.min(0.85, o.l + 0.15), c: o.c * 0.6, h: o.h }),
    },
    dark: {
      primary: dark,
      "primary-foreground": on(dark),
      ring: oklchToHex({ l: Math.max(0.4, darkColor.l - 0.15), c: o.c * 0.6, h: o.h }),
      ...charts,
      "sidebar-primary": dark,
      "sidebar-primary-foreground": on(dark),
      "sidebar-ring": oklchToHex({ l: Math.max(0.4, darkColor.l - 0.15), c: o.c * 0.6, h: o.h }),
    },
  };
}

/** Text/background pairs that must stay readable (WCAG AA: 4.5 for text, 3 for large text and UI). */
const CONTRAST_PAIRS: [ThemeToken, ThemeToken, number][] = [
  ["foreground", "background", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["secondary-foreground", "secondary", 4.5],
  ["muted-foreground", "background", 4.5],
  ["card-foreground", "card", 4.5],
  ["accent-foreground", "accent", 4.5],
  ["destructive", "background", 3],
];

/** Low-contrast pairs in a set of theme colors, e.g. "primary-foreground on primary: 2.1:1 (needs 4.5)". */
export function contrastIssues(colors: ThemeColors): string[] {
  return CONTRAST_PAIRS.flatMap(([fg, bg, min]) => {
    const ratio = contrast(colors[fg].slice(0, 7), colors[bg].slice(0, 7));
    return ratio + 1e-9 < min ? [`${fg} on ${bg}: ${ratio.toFixed(2)}:1 (needs ${min})`] : [];
  });
}

export const iconPrefix = (ds: Pick<DesignSystem, "icons">) => ICON_LIBRARIES.find((i) => i.id === ds.icons)?.prefix ?? "lucide";

/** Validate untrusted input (a plugin message or a file on disk). Returns null when invalid. */
export function parseDesignSystem(value: unknown): DesignSystem | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const fonts = new Set(FONTS.map((f) => f.family));
  const ok =
    STYLE_PRESETS.some((s) => s.id === v.style) &&
    BASE_COLOR_IDS.includes(v.baseColor as BaseColorId) &&
    (v.accent === null || ACCENT_IDS.includes(v.accent as AccentId)) &&
    typeof v.font === "string" &&
    fonts.has(v.font) &&
    (v.headingFont === null || (typeof v.headingFont === "string" && fonts.has(v.headingFont))) &&
    typeof v.radius === "number" &&
    v.radius >= 0 &&
    v.radius <= 2 &&
    ICON_LIBRARIES.some((i) => i.id === v.icons) &&
    (v.mode === "light" || v.mode === "dark");
  if (!ok) return null;
  if (v.brandColor !== undefined && v.brandColor !== null && !isHex6(v.brandColor)) return null;
  const overrides: { light?: Partial<ThemeColors>; dark?: Partial<ThemeColors> } = {};
  if (v.overrides !== undefined) {
    if (!v.overrides || typeof v.overrides !== "object") return null;
    for (const mode of ["light", "dark"] as const) {
      const entries = (v.overrides as Record<string, unknown>)[mode];
      if (entries === undefined) continue;
      if (!entries || typeof entries !== "object") return null;
      for (const [token, value] of Object.entries(entries)) {
        if (!(THEME_TOKENS as readonly string[]).includes(token) || !isHex(value)) return null;
      }
      if (Object.keys(entries).length) overrides[mode] = entries as Partial<ThemeColors>;
    }
  }
  return {
    version: 1,
    style: v.style as StyleId,
    baseColor: v.baseColor as BaseColorId,
    accent: v.brandColor ? null : (v.accent as AccentId | null),
    brandColor: (v.brandColor as string | null | undefined)?.toUpperCase() ?? null,
    overrides,
    font: v.font as string,
    headingFont: v.headingFont as string | null,
    radius: v.radius as number,
    icons: v.icons as IconLibraryId,
    mode: v.mode as "light" | "dark",
  };
}

export { THEME_TOKENS };
