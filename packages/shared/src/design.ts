import { FONTS } from "./fonts";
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

/** Metrics of a style preset for the plugin panel's live preview (the companion's kit builds the real components). */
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
  {
    id: "vega",
    title: "Vega",
    description: "Clean, neutral and familiar.",
    preview: {
      control: 36,
      controlRadius: "md",
      inputRadius: "md",
      cardRadius: "xl",
      cardPadding: 24,
      fontSize: 14,
      shadow: "xs",
    },
  },
  {
    id: "nova",
    title: "Nova",
    description: "Reduced padding and margins.",
    preview: { control: 32, controlRadius: "lg", inputRadius: "lg", cardRadius: "xl", cardPadding: 16, fontSize: 14 },
  },
  {
    id: "maia",
    title: "Maia",
    description: "Rounded, with generous spacing.",
    preview: {
      control: 36,
      controlRadius: "4xl",
      inputRadius: "4xl",
      cardRadius: "2xl",
      cardPadding: 24,
      fontSize: 14,
      filledInputs: true,
    },
  },
  {
    id: "lyra",
    title: "Lyra",
    description: "Boxy and sharp. Made for mono fonts.",
    preview: {
      control: 32,
      controlRadius: "none",
      inputRadius: "none",
      cardRadius: "none",
      cardPadding: 16,
      fontSize: 12,
    },
  },
  {
    id: "mira",
    title: "Mira",
    description: "Made for compact interfaces.",
    preview: { control: 28, controlRadius: "md", inputRadius: "md", cardRadius: "lg", cardPadding: 16, fontSize: 12 },
  },
  {
    id: "luma",
    title: "Luma",
    description: "Fluid, luminous and soft.",
    preview: {
      control: 36,
      controlRadius: "4xl",
      inputRadius: "3xl",
      cardRadius: "4xl",
      cardPadding: 24,
      fontSize: 14,
      filledInputs: true,
      shadow: "md",
    },
  },
  {
    id: "sera",
    title: "Sera",
    description: "Editorial and typographic.",
    preview: {
      control: 40,
      controlRadius: "none",
      inputRadius: "none",
      cardRadius: "none",
      cardPadding: 32,
      fontSize: 12,
      upper: true,
      underlineInputs: true,
      shadow: "sm",
    },
  },
  {
    id: "rhea",
    title: "Rhea",
    description: "Like Luma, but compact.",
    preview: {
      control: 32,
      controlRadius: "2xl",
      inputRadius: "2xl",
      cardRadius: "2xl",
      cardPadding: 20,
      fontSize: 14,
      filledInputs: true,
      shadow: "sm",
    },
  },
] as const satisfies readonly { id: string; title: string; description: string; preview: StylePreview }[];

/**
 * shadcn/ui's radius scale (its theming docs: `--radius-sm: calc(var(--radius) * 0.6)`, …): every
 * step is a multiple of `--radius`, which is `rounded-lg`. A radius of 0 makes every step square.
 */
export const RADIUS_FACTORS = { sm: 0.6, md: 0.8, lg: 1, xl: 1.4, "2xl": 1.8, "3xl": 2.2, "4xl": 2.6 } as const;

/** Pixel radius of a key for a base radius in rem (shadcn's scale, see RADIUS_FACTORS). */
export function radiusPx(key: RadiusKey, radiusRem: number, height = 0): number {
  if (key === "none") return 0;
  if (key === "full") return height / 2 || 9999;

  const r = Math.round(radiusRem * 16 * RADIUS_FACTORS[key] * 100) / 100;
  return height ? Math.min(r, height / 2) : r;
}

export type StyleId = (typeof STYLE_PRESETS)[number]["id"];

export type BaseColorId = keyof typeof BASE_COLORS;
export type AccentId = keyof typeof ACCENT_COLORS;
export const BASE_COLOR_IDS = Object.keys(BASE_COLORS) as BaseColorId[];
export const ACCENT_IDS = Object.keys(ACCENT_COLORS) as AccentId[];

export { FONTS, type FontInfo, type FontKind } from "./fonts";

/**
 * Base radius choices in rem (shadcn's `--radius`, what `rounded-lg` becomes): Tailwind's own radius
 * steps (sm 0.25, md 0.375, lg 0.5, xl 0.75, 2xl 1rem) plus shadcn's default 0.625rem.
 */
export const RADII = [0, 0.25, 0.375, 0.5, 0.625, 0.75, 1] as const;

/** Icon libraries a project can use: `prefix` is the Iconify set, `example` an icon id to show the format. */
export const ICON_LIBRARIES = [
  { id: "lucide", title: "Lucide", prefix: "lucide", example: "lucide:arrow-right" },
  { id: "tabler", title: "Tabler", prefix: "tabler", example: "tabler:arrow-right" },
  { id: "hugeicons", title: "Hugeicons", prefix: "hugeicons", example: "hugeicons:arrow-right-01" },
  { id: "phosphor", title: "Phosphor", prefix: "ph", example: "ph:arrow-right" },
  { id: "remix", title: "Remix", prefix: "ri", example: "ri:arrow-right-line" },
] as const;

export type IconLibraryId = (typeof ICON_LIBRARIES)[number]["id"];

/** App platforms whose native components the design system adds (besides the web kit). */
export type MobilePlatform = "ios" | "android";

export const MOBILE_PLATFORMS: { id: MobilePlatform; title: string }[] = [
  { id: "ios", title: "iOS" },
  { id: "android", title: "Android (Material 3)" },
];

/**
 * Layout grid styles the system writes into the file: the column grid a
 * designer lays a screen out on, per viewport 9design draws at (390 / 768 /
 * 1440), plus an 8px baseline grid. Margins and gutters stay on the Tailwind
 * spacing scale, and the content width is a Tailwind container width.
 */
export interface GridStylePreset {
  name: string;
  /** The viewport this grid is meant for (px). */
  width: number;
  columns: number;
  /** Left and right margin (px). */
  margin: number;
  /** Space between columns (px). */
  gutter: number;
}

export const GRID_STYLES: GridStylePreset[] = [
  { name: "grid/desktop", width: 1440, columns: 12, margin: 80, gutter: 24 },
  { name: "grid/tablet", width: 768, columns: 8, margin: 32, gutter: 24 },
  { name: "grid/mobile", width: 390, columns: 4, margin: 16, gutter: 16 },
];

/** The square grid behind spacing and type: 8px, two steps of the Tailwind scale. */
export const BASELINE_GRID = { name: "grid/baseline", size: 8 };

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
  /** Native app components (iOS, Material 3) in the kit and the component sheet. */
  platforms?: MobilePlatform[];
}

/** What the companion stores per project and reports to the plugin. */
export interface DesignSystemState {
  system: DesignSystem;
  /** Component sets created in the file (Button, Badge, …), with their variant options and text property keys. */
  components?: {
    name: string;
    id: string;
    properties: Record<string, { type: string; options?: string[]; default?: string | boolean }>;
  }[];
  /** The component library frame on the Design System page. */
  componentsId?: string;
  /** When variables, text styles and the style guide were last written to the file. */
  appliedAt?: string;
  styleGuideId?: string;
  /** Icon components (Iconify id → component id) that buttons swap in; created on demand on the Design System page. */
  icons?: Record<string, string>;
  /** The last frame of icon components (new ones go below it). */
  iconsId?: string;
  /** Blocks used on several pages or repeated in one (data-shared): name → main component id on the Design System page. */
  shared?: Record<string, string>;
}

/** What the file already holds of a design system of its own (local styles and components, library components in use). */
export interface FileDesignSummary {
  /** Local color variables and paint styles. */
  colors: number;
  textStyles: number;
  /** Local components and component sets. */
  components: number;
  /** Distinct library (remote) components with instances on the current page. */
  libraryComponents: number;
}

/**
 * The project designs with the file's own design system instead of one from 9design: chosen by the
 * user ("This file already has its own styles") or detected before the first design.
 */
export interface FileDesignSystem {
  since: string;
  detected: boolean;
  summary?: FileDesignSummary;
}

/** A value and how often the existing designs use it (characters for fonts and text colors, layers otherwise). */
export interface SurveyCount<T = string> {
  key: T;
  count: number;
}

/** What the existing designs are made of (internal `survey_designs`), most used first. */
export interface DesignSurvey {
  texts: number;
  frames: number;
  fonts: SurveyCount[];
  /** Fonts of text at 24px or larger. */
  headingFonts: SurveyCount[];
  textColors: SurveyCount[];
  fills: SurveyCount[];
  /** Fills of the screens themselves. */
  backgrounds: SurveyCount[];
  strokes: SurveyCount[];
  /** Corner radii (px) of rounded surfaces smaller than a screen. */
  radii: SurveyCount<number>[];
  /** Fills of containers smaller than a screen (cards, panels, inputs). */
  surfaces?: SurveyCount[];
  /** Font sizes (px) by characters: the type scale. */
  fontSizes?: SurveyCount<number>[];
  /** Font styles ("Regular", "Semi Bold", …) by characters. */
  fontWeights?: SurveyCount[];
  /** Auto layout gaps and padding (px). */
  gaps?: SurveyCount<number>[];
  paddings?: SurveyCount<number>[];
  /** Drop shadows as "y/blur/alpha%". */
  shadows?: SurveyCount[];
}

/** Enough of a design system to design with: then 9design uses it and never adds its own. */
export function hasOwnDesignSystem(s: FileDesignSummary): boolean {
  return s.libraryComponents > 0 || s.components >= 3 || s.textStyles >= 3 || s.colors >= 5;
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
export function resolveColors(ds: Pick<DesignSystem, "baseColor" | "accent" | "brandColor" | "overrides">): {
  light: ThemeColors;
  dark: ThemeColors;
} {
  const base = BASE_COLORS[ds.baseColor] ?? BASE_COLORS.neutral;
  const accent = ds.brandColor ? brandColors(ds.brandColor, base) : ds.accent ? ACCENT_COLORS[ds.accent] : undefined;

  return {
    light: { ...base.light, ...(accent?.light ?? {}), ...(ds.overrides?.light ?? {}) },
    dark: { ...base.dark, ...(accent?.dark ?? {}), ...(ds.overrides?.dark ?? {}) },
  };
}

/** Chart shades of a brand color: OKLCH lightness and the share of the brand's chroma, chart-1 first. */
const CHART_SHADES: [lightness: number, chroma: number][] = [
  [0.81, 0.55],
  [0.7, 0.85],
  [0.62, 1],
  [0.54, 0.95],
  [0.46, 0.85],
];

/** Dark-mode primary: the minimum contrast with the dark background, the lightening step and its ceiling. */
const DARK_PRIMARY_CONTRAST = 3;
const DARK_PRIMARY_STEP = 0.02;
const DARK_PRIMARY_MAX_L = 0.95;

/**
 * Accent tokens from one brand color, the way shadcn's accent themes are built:
 * primary is the color itself (lightened in dark mode until it stands out from
 * the background), its foreground is a tinted white or near-black (whichever
 * contrasts more), charts are five shades of the same hue, ring and sidebar
 * follow the primary.
 */
export function brandColors(
  hex: string,
  base: { light: ThemeColors; dark: ThemeColors },
): { light: Partial<ThemeColors>; dark: Partial<ThemeColors> } {
  const o = hexToOklch(hex);
  if (!o) return { light: {}, dark: {} };

  const tint = Math.min(o.c * 0.08, 0.02);
  const white = oklchToHex({ l: 0.985, c: tint, h: o.h });
  const black = oklchToHex({ l: 0.21, c: Math.min(o.c * 0.15, 0.04), h: o.h });
  const on = (bg: string) => (contrast(bg, white) >= contrast(bg, black) ? white : black);

  const light = hex.toUpperCase();
  const darkColor: Oklch = { ...o };
  while (
    contrast(oklchToHex(darkColor), base.dark.background) < DARK_PRIMARY_CONTRAST &&
    darkColor.l < DARK_PRIMARY_MAX_L
  ) {
    darkColor.l += DARK_PRIMARY_STEP;
  }
  const dark = oklchToHex(darkColor);

  const charts = Object.fromEntries(
    CHART_SHADES.map(([l, c], i) => [`chart-${i + 1}`, oklchToHex({ l, c: o.c * c, h: o.h })]),
  ) as Partial<ThemeColors>;
  const lightRing = oklchToHex({ l: Math.min(0.85, o.l + 0.15), c: o.c * 0.6, h: o.h });
  const darkRing = oklchToHex({ l: Math.max(0.4, darkColor.l - 0.15), c: o.c * 0.6, h: o.h });

  return {
    light: {
      primary: light,
      "primary-foreground": on(light),
      ring: lightRing,
      ...charts,
      "sidebar-primary": light,
      "sidebar-primary-foreground": on(light),
      "sidebar-ring": lightRing,
    },
    dark: {
      primary: dark,
      "primary-foreground": on(dark),
      ring: darkRing,
      ...charts,
      "sidebar-primary": dark,
      "sidebar-primary-foreground": on(dark),
      "sidebar-ring": darkRing,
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
    // Alpha is dropped: the check is about the solid color. The epsilon keeps a ratio printed as the minimum from failing.
    const ratio = contrast(colors[fg].slice(0, 7), colors[bg].slice(0, 7));
    return ratio + 1e-9 < min ? [`${fg} on ${bg}: ${ratio.toFixed(2)}:1 (needs ${min})`] : [];
  });
}

/** The Iconify prefix of the project's icon library. */
export const iconPrefix = (ds: Pick<DesignSystem, "icons">) =>
  ICON_LIBRARIES.find((i) => i.id === ds.icons)?.prefix ?? "lucide";

const FONT_FAMILIES = new Set(FONTS.map((f) => f.family));
const THEME_TOKEN_SET = new Set<string>(THEME_TOKENS);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";

/** The required fields of a design system, each a known choice. */
function hasValidChoices(v: Record<string, unknown>): boolean {
  return (
    STYLE_PRESETS.some((s) => s.id === v.style) &&
    BASE_COLOR_IDS.includes(v.baseColor as BaseColorId) &&
    (v.accent === null || ACCENT_IDS.includes(v.accent as AccentId)) &&
    typeof v.font === "string" &&
    FONT_FAMILIES.has(v.font) &&
    (v.headingFont === null || (typeof v.headingFont === "string" && FONT_FAMILIES.has(v.headingFont))) &&
    typeof v.radius === "number" &&
    v.radius >= 0 &&
    v.radius <= 2 &&
    ICON_LIBRARIES.some((i) => i.id === v.icons) &&
    (v.mode === "light" || v.mode === "dark")
  );
}

/** Token overrides per appearance (known tokens, hex values); empty appearances are dropped. Null when invalid. */
function parseOverrides(value: unknown): DesignSystem["overrides"] | null {
  const overrides: NonNullable<DesignSystem["overrides"]> = {};
  if (value === undefined) return overrides;
  if (!isObject(value)) return null;

  for (const mode of ["light", "dark"] as const) {
    const entries = value[mode];
    if (entries === undefined) continue;
    if (!isObject(entries)) return null;

    for (const [token, color] of Object.entries(entries)) {
      if (!THEME_TOKEN_SET.has(token) || !isHex(color)) return null;
    }
    if (Object.keys(entries).length) overrides[mode] = entries as Partial<ThemeColors>;
  }

  return overrides;
}

/** Validate untrusted input (a plugin message or a file on disk). Returns null when invalid. */
export function parseDesignSystem(value: unknown): DesignSystem | null {
  if (!isObject(value)) return null;

  const v = value;
  if (!hasValidChoices(v)) return null;
  if (v.brandColor !== undefined && v.brandColor !== null && !isHex6(v.brandColor)) return null;

  const overrides = parseOverrides(v.overrides);
  if (!overrides) return null;

  return {
    version: 1,
    style: v.style as StyleId,
    baseColor: v.baseColor as BaseColorId,
    // A brand color replaces the accent theme (see DesignSystem.accent).
    accent: v.brandColor ? null : (v.accent as AccentId | null),
    brandColor: (v.brandColor as string | null | undefined)?.toUpperCase() ?? null,
    overrides,
    font: v.font as string,
    headingFont: v.headingFont as string | null,
    radius: v.radius as number,
    icons: v.icons as IconLibraryId,
    mode: v.mode as "light" | "dark",
    // Unknown platforms are dropped and the order is normalized.
    ...(Array.isArray(v.platforms)
      ? { platforms: MOBILE_PLATFORMS.map((p) => p.id).filter((id) => (v.platforms as unknown[]).includes(id)) }
      : {}),
  };
}

export { THEME_TOKENS };
