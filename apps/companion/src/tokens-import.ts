import {
  BASE_COLORS,
  DEFAULT_DESIGN_SYSTEM,
  FONTS,
  hexToRgb,
  THEME_TOKENS,
  type BaseColorId,
  type DesignSystem,
  type ThemeColors,
  type ThemeToken,
} from "@9design/shared";
import { colorHex } from "./html/color";

/**
 * A design system that already lives in code, read into the project's
 * (`import_tokens`): the other direction of `tokens-export.ts`.
 *
 * Takes the shapes a front-end project actually has:
 *  - Tailwind v4 / shadcn CSS: `:root { --primary: oklch(…) }` with `.dark {…}`
 *    or `@media (prefers-color-scheme: dark)`, `--radius`, `--font-sans`;
 *  - W3C design tokens JSON (Style Dictionary, Tokens Studio): leaves with
 *    `$value`, modes as a `light` / `dark` level anywhere in the path.
 *
 * The values land in the design system's own `overrides` (per appearance), so
 * every token 9design knows comes from the repository and the rest falls back
 * to the nearest base palette. What has no slot here (a full color ramp, a
 * spacing scale of its own, type sizes) is reported, never silently dropped:
 * the designer should see what did not come across.
 */

export interface ImportedTokens {
  colors: { light: Partial<ThemeColors>; dark: Partial<ThemeColors> };
  /** Corner radius in rem, as `--radius` / `radius.DEFAULT` gave it. */
  radius?: number;
  font?: string;
  headingFont?: string;
  /** Token names that were read but have no slot in the design system. */
  ignored: string[];
  /** Tokens the file sets through a `var()` alias this reader cannot resolve. */
  aliased: ThemeToken[];
  format: "css" | "json";
}

const MAX_IGNORED = 24;
const TOKENS = new Set<string>(THEME_TOKENS);

/** Names a codebase uses for the same thing. Only unambiguous ones. */
const ALIASES: Record<string, ThemeToken> = {
  bg: "background",
  "background-color": "background",
  surface: "card",
  panel: "card",
  "surface-foreground": "card-foreground",
  "on-surface": "card-foreground",
  fg: "foreground",
  text: "foreground",
  "text-color": "foreground",
  "text-primary": "foreground",
  "text-muted": "muted-foreground",
  "text-secondary": "muted-foreground",
  subtle: "muted-foreground",
  brand: "primary",
  "brand-foreground": "primary-foreground",
  "on-primary": "primary-foreground",
  error: "destructive",
  danger: "destructive",
  negative: "destructive",
  outline: "border",
  stroke: "border",
  divider: "border",
  focus: "ring",
  "focus-ring": "ring",
};

/** A token name as the design system spells it, or null when there is no slot for it. */
export function themeToken(raw: string): ThemeToken | null {
  const name = raw
    .trim()
    .replace(/^--/, "")
    .replace(/^(color|colors|theme|semantic|global)[-.]/i, "")
    .toLowerCase()
    .replace(/[\s_.]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (TOKENS.has(name)) return name as ThemeToken;
  // chart1 / chart-01 / sidebarBorder spellings.
  const chart = /^chart-?0*([1-5])$/.exec(name);
  if (chart) return `chart-${chart[1]}` as ThemeToken;
  const dashed = raw.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  if (TOKENS.has(dashed)) return dashed as ThemeToken;
  return ALIASES[name] ?? null;
}

export function parseTokens(text: string): ImportedTokens {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  return trimmed.startsWith("{") || trimmed.startsWith("[") ? fromJson(trimmed) : fromCss(trimmed);
}

// ---------- CSS ----------

/** Ranges of the file that a `prefers-color-scheme: dark` block covers. */
function darkRanges(css: string): [number, number][] {
  const ranges: [number, number][] = [];
  const re = /prefers-color-scheme\s*:\s*dark/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const open = css.indexOf("{", m.index);
    if (open < 0) continue;
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth === 0) {
        ranges.push([open, i]);
        break;
      }
    }
  }
  return ranges;
}

// Fresh each call: a shared /g regex would carry its lastIndex into the next file.
const blocks = () => /([^{}]+)\{([^{}]*)\}/g;
const decls = () => /--([A-Za-z0-9-_]+)\s*:\s*([^;]+)/g;

function fromCss(css: string): ImportedTokens {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const dark = darkRanges(clean);
  const out = empty("css");

  for (const block of clean.matchAll(blocks())) {
    // What comes between two blocks also holds @import lines: the selector is the part after the last of them.
    const selector = block[1]!.split(/[;}]/).pop()!.trim().toLowerCase();
    // @theme and @layer hold var() indirection, not values; the font and radius scale are still useful.
    const theme = selector.startsWith("@");
    // Inside a dark media query even `:root` is the dark appearance.
    const inDark = dark.some(([a, b]) => block.index > a && block.index < b);
    const isDark = inDark || /(^|[\s,.[])dark\b|data-theme=["']?dark/.test(selector);
    const isLight = /:root|^html|^body|(^|[\s,.[])light\b|data-theme=["']?light/.test(selector);
    if (!theme && !isDark && !isLight) continue;
    const mode = isDark ? "dark" : "light";

    for (const d of block[2]!.matchAll(decls())) {
      const name = d[1]!;
      const value = d[2]!.trim();
      // An alias to another variable: no value to read here, so say which token it was.
      if (/\bvar\(/.test(value)) {
        const token = themeToken(name);
        if (token && !theme && out.aliased.length < MAX_IGNORED && !out.aliased.includes(token))
          out.aliased.push(token);
        continue;
      }
      if (readMeta(out, name, value) || theme) continue;
      const token = themeToken(name);
      const hex = token && colorHex(value);
      if (token && hex) out.colors[mode][token] = hex;
      else note(out, name);
    }
  }
  return out;
}

/** `--radius`, `--font-sans`, `--font-heading` and their usual spellings. */
function readMeta(out: ImportedTokens, name: string, value: string): boolean {
  const key = name.toLowerCase();
  if (key === "radius" || key === "radius-md" || key === "border-radius") {
    const rem = lengthRem(value);
    if (rem !== null && out.radius === undefined) out.radius = rem;
    return true;
  }
  if (/^font(-family)?-(sans|body|base|default)$/.test(key)) {
    out.font ??= firstFamily(value);
    return true;
  }
  if (/^font(-family)?-(heading|display|title|serif)$/.test(key)) {
    out.headingFont ??= firstFamily(value);
    return true;
  }
  return false;
}

// ---------- JSON ----------

interface Leaf {
  path: string[];
  value: string;
}

function fromJson(text: string): ImportedTokens {
  const out = empty("json");
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (err) {
    throw new Error(`This is not valid JSON: ${err instanceof Error ? err.message : err}`, { cause: err });
  }
  // A tokens file names its base radius "DEFAULT" (Style Dictionary) or leaves only a scale.
  const radii: Record<string, number> = {};
  for (const leaf of leaves(root)) {
    const mode = leaf.path.some((p) => /^dark$/i.test(p)) ? "dark" : "light";
    const name = leaf.path.at(-1)!;
    const parent = leaf.path.at(-2) ?? "";
    if (/^(radius|border-?radius|corner-?radius)$/i.test(parent)) {
      const rem = lengthRem(leaf.value);
      if (rem !== null) radii[name.toLowerCase()] = rem;
      else note(out, leaf.path.join("."));
      continue;
    }
    if (/^(radius|border-?radius|corner-?radius)$/i.test(name)) {
      const rem = lengthRem(leaf.value);
      if (rem !== null) radii.default = rem;
      continue;
    }
    if (/^font-?famil(y|ies)$/i.test(parent) || /^fonts?$/i.test(parent)) {
      if (/^(sans|body|base|default)$/i.test(name)) out.font ??= firstFamily(leaf.value);
      else if (/^(heading|display|title|serif)$/i.test(name)) out.headingFont ??= firstFamily(leaf.value);
      else note(out, leaf.path.join("."));
      continue;
    }
    const token = themeToken(name);
    const hex = token && colorHex(leaf.value);
    if (token && hex) out.colors[mode][token] = hex;
    else note(out, leaf.path.join("."));
  }
  for (const key of ["default", "base", "md"]) {
    if (radii[key] !== undefined) {
      out.radius = radii[key];
      break;
    }
  }
  return out;
}

/** Every `$value` / `value` leaf of a design-tokens document, with the path that led to it. */
function leaves(node: unknown, path: string[] = [], found: Leaf[] = []): Leaf[] {
  if (found.length > 4000 || !node || typeof node !== "object") return found;
  const obj = node as Record<string, unknown>;
  const value = obj.$value ?? obj.value;
  if (typeof value === "string" || typeof value === "number") {
    found.push({ path, value: String(value) });
    return found;
  }
  for (const [key, child] of Object.entries(obj)) {
    if (key.startsWith("$")) continue;
    if (typeof child === "string" || typeof child === "number")
      found.push({ path: [...path, key], value: String(child) });
    else leaves(child, [...path, key], found);
  }
  return found;
}

// ---------- the design system ----------

export interface TokenImport {
  system: DesignSystem;
  tokens: ImportedTokens;
  /** Which theme tokens came from the file, per appearance. */
  matched: { light: ThemeToken[]; dark: ThemeToken[] };
  /** The base palette the tokens that were not in the file fall back to. */
  baseColor: BaseColorId;
  /** A font the file asks for that 9design cannot load (fonts must exist on Google Fonts). */
  unavailableFonts: string[];
}

/**
 * The imported values as a design system: the file's tokens as per-appearance
 * overrides over the closest base palette, with no accent or brand color on top
 * (either would generate a primary of its own and fight the import).
 */
export function designSystemFrom(tokens: ImportedTokens, current?: DesignSystem): TokenImport {
  const base = current ?? DEFAULT_DESIGN_SYSTEM;
  const baseColor = nearestBase(tokens.colors.light);
  const matched = {
    light: Object.keys(tokens.colors.light) as ThemeToken[],
    dark: Object.keys(tokens.colors.dark) as ThemeToken[],
  };
  const unavailableFonts: string[] = [];
  const curated = (family: string | undefined): string | undefined => {
    if (!family) return undefined;
    const found = FONTS.find((f) => f.family.toLowerCase() === family.toLowerCase());
    if (found) return found.family;
    unavailableFonts.push(family);
    return undefined;
  };
  const font = curated(tokens.font);
  const headingFont = curated(tokens.headingFont);

  const system: DesignSystem = {
    ...base,
    baseColor,
    accent: null,
    brandColor: null,
    overrides: {
      ...(matched.light.length ? { light: tokens.colors.light } : {}),
      ...(matched.dark.length ? { dark: tokens.colors.dark } : {}),
    },
    ...(font ? { font } : {}),
    ...(headingFont !== undefined ? { headingFont: headingFont ?? base.headingFont } : {}),
    ...(tokens.radius !== undefined ? { radius: Math.min(1.5, Math.max(0, tokens.radius)) } : {}),
  };
  return { system, tokens, matched, baseColor, unavailableFonts };
}

/** The base palette closest to the imported colors, so unimported tokens still fit. */
function nearestBase(light: Partial<ThemeColors>): BaseColorId {
  const ids = Object.keys(BASE_COLORS) as BaseColorId[];
  const mine = THEME_TOKENS.flatMap((t) => {
    const rgb = light[t] ? hexToRgb(light[t]!) : null;
    return rgb ? [[t, rgb] as const] : [];
  });
  if (!mine.length) return DEFAULT_DESIGN_SYSTEM.baseColor;
  let best: { id: BaseColorId; d: number } | null = null;
  for (const id of ids) {
    const palette = BASE_COLORS[id].light;
    let sum = 0;
    for (const [token, rgb] of mine) {
      const other = hexToRgb(palette[token]);
      if (!other) continue;
      sum += (rgb[0] - other[0]) ** 2 + (rgb[1] - other[1]) ** 2 + (rgb[2] - other[2]) ** 2;
    }
    if (!best || sum < best.d) best = { id, d: sum };
  }
  return best?.id ?? DEFAULT_DESIGN_SYSTEM.baseColor;
}

/** What the model (and the designer) is told about the import. */
export function importReport(result: TokenImport): string {
  const { tokens, matched } = result;
  const lines = [
    `Read ${matched.light.length} light and ${matched.dark.length} dark color tokens from the ${tokens.format.toUpperCase()}.`,
  ];
  if (tokens.radius !== undefined) lines.push(`Radius: ${tokens.radius}rem.`);
  // Only what the file itself asked for: the system's own font is not news.
  if (tokens.font && !result.unavailableFonts.includes(tokens.font)) lines.push(`Font: ${result.system.font}.`);
  if (result.unavailableFonts.length)
    lines.push(
      `Not on Google Fonts, so ${result.system.font} is kept instead: ${result.unavailableFonts.join(", ")}. Tell the user, and offer the closest curated font.`,
    );
  lines.push(`Tokens the file does not set fall back to the ${result.baseColor} palette.`);
  // A token aliased in one block but given a value in another did come across.
  const aliased = tokens.aliased.filter((t) => !matched.light.includes(t) && !matched.dark.includes(t));
  if (aliased.length)
    lines.push(
      `Set through a var() alias with no value in the file (${aliased.length}): ${aliased.join(", ")}. They keep the palette's values; tell the user, so they can give those by hand if they matter.`,
    );
  const missing = THEME_TOKENS.filter((t) => !matched.light.includes(t) && !aliased.includes(t));
  if (missing.length) lines.push(`Not in the file (${missing.length}): ${missing.join(", ")}.`);
  if (tokens.ignored.length)
    lines.push(
      `No slot in the design system (${tokens.ignored.length}): ${tokens.ignored.join(", ")}. Color ramps, spacing and type scales are 9design's own (Tailwind scale); say so if the user expects them.`,
    );
  return lines.join("\n");
}

const empty = (format: ImportedTokens["format"]): ImportedTokens => ({
  colors: { light: {}, dark: {} },
  ignored: [],
  aliased: [],
  format,
});

function note(out: ImportedTokens, name: string) {
  if (out.ignored.length < MAX_IGNORED && !out.ignored.includes(name)) out.ignored.push(name);
}

/** A CSS length as rem (16px base); null when it is not a length. */
function lengthRem(value: string): number | null {
  const m = /^(-?[0-9.]+)\s*(rem|px|em)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2] === "px" ? Math.round((n / 16) * 1000) / 1000 : n;
}

/** The first family of a font stack, unquoted. */
function firstFamily(value: string): string | undefined {
  const first = value
    .split(",")[0]
    ?.trim()
    .replace(/^["']|["']$/g, "");
  return first && !/^(var|inherit|initial|unset)/.test(first) ? first : undefined;
}
