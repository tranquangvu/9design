import { ACCENT_COLORS, BASE_COLORS, THEME_TOKENS, type ThemeColors } from "./themes";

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
  /** Accent theme; null keeps the base color's own (neutral) primary. */
  accent: AccentId | null;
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
  /** When variables, text styles and the style guide were last written to the file. */
  appliedAt?: string;
  styleGuideId?: string;
}

export const DEFAULT_DESIGN_SYSTEM: DesignSystem = {
  version: 1,
  style: "vega",
  baseColor: "neutral",
  accent: null,
  font: "Inter",
  headingFont: null,
  radius: 0.625,
  icons: "lucide",
  mode: "light",
};

/** Theme colors for both appearances: the base color's tokens with the accent's overrides. */
export function resolveColors(ds: Pick<DesignSystem, "baseColor" | "accent">): { light: ThemeColors; dark: ThemeColors } {
  const base = BASE_COLORS[ds.baseColor] ?? BASE_COLORS.neutral;
  const accent = ds.accent ? ACCENT_COLORS[ds.accent] : undefined;
  return {
    light: { ...base.light, ...(accent?.light ?? {}) },
    dark: { ...base.dark, ...(accent?.dark ?? {}) },
  };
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
  return {
    version: 1,
    style: v.style as StyleId,
    baseColor: v.baseColor as BaseColorId,
    accent: v.accent as AccentId | null,
    font: v.font as string,
    headingFont: v.headingFont as string | null,
    radius: v.radius as number,
    icons: v.icons as IconLibraryId,
    mode: v.mode as "light" | "dark",
  };
}

export { THEME_TOKENS };
