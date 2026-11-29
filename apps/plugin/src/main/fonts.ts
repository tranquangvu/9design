const STYLE_BY_WEIGHT: Record<number, string> = {
  100: "Thin",
  200: "Extra Light",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "Semi Bold",
  700: "Bold",
  800: "Extra Bold",
  900: "Black",
};

export const normalizeStyle = (style: string) => style.replace(/[\s_-]/g, "").toLowerCase();

export const WEIGHT_BY_STYLE: Record<string, number> = {
  ...Object.fromEntries(Object.entries(STYLE_BY_WEIGHT).map(([w, s]) => [normalizeStyle(s), Number(w)])),
  normal: 400,
  book: 400,
  demibold: 600,
  heavy: 800,
};

/** Installed styles by lower-case family, listed once per plugin session (the full list has thousands of fonts). */
let byFamily: Promise<Map<string, FontName[]>> | null = null;
const resolved = new Map<string, FontName>();
const loaded = new Map<string, Promise<void>>();

function familyIndex(): Promise<Map<string, FontName[]>> {
  if (byFamily) return byFamily;
  const listing = figma.listAvailableFontsAsync().then((fonts) => {
    const index = new Map<string, FontName[]>();
    for (const { fontName } of fonts) {
      const key = fontName.family.toLowerCase();
      const styles = index.get(key);
      if (styles) styles.push(fontName);
      else index.set(key, [fontName]);
    }
    return index;
  });
  // A failed listing is retried on the next call instead of failing every later one.
  listing.catch(() => {
    if (byFamily === listing) byFamily = null;
  });
  byFamily = listing;
  return listing;
}

async function stylesFor(family: string): Promise<FontName[]> {
  return (await familyIndex()).get(family.toLowerCase()) ?? [];
}

/**
 * figma.loadFontAsync, once per font: a loaded font stays loaded for the plugin session, and a render
 * asks for the same few fonts on every text node. A failed load is forgotten so it can be retried.
 */
export function loadFont(font: FontName): Promise<void> {
  const key = `${font.family}\u0000${font.style}`;
  let pending = loaded.get(key);
  if (!pending) {
    pending = figma.loadFontAsync(font);
    pending.catch(() => loaded.delete(key));
    loaded.set(key, pending);
  }
  return pending;
}

const ITALIC = /italic|oblique/i;
/** Weight of a style name, ignoring "Italic" ("Bold Italic" → 700, "Italic" → 400). */
const styleWeight = (style: string) => WEIGHT_BY_STYLE[normalizeStyle(style.replace(ITALIC, "")) || "regular"];

/** Closest installed style of family for weight (italic or upright), or null if the family is missing. */
async function pickFont(family: string, weight: number, italic = false): Promise<FontName | null> {
  const all = await stylesFor(family);
  let styles = all.filter((s) => ITALIC.test(s.style) === italic);
  if (!styles.length) styles = all.filter((s) => !ITALIC.test(s.style));
  if (!styles.length) return null;
  const want = Math.round(weight / 100) * 100;
  let best: FontName | null = null;
  let bestDist = Infinity;
  for (const s of styles) {
    const w = styleWeight(s.style);
    if (w === undefined) continue;
    const d = Math.abs(w - want);
    if (d < bestDist) [best, bestDist] = [s, d];
  }
  return best ?? styles[0]!;
}

/** Resolve family + weight (+ italic) to an installed font and load it. Falls back to Inter. */
export async function resolveFont(
  family: string,
  weight: number,
  warnings: string[],
  italic = false,
): Promise<FontName> {
  const key = `${family.toLowerCase()}|${Math.round(weight / 100) * 100}|${italic ? "i" : ""}`;
  let font = resolved.get(key);
  if (!font) {
    font = (await pickFont(family, weight, italic)) ?? undefined;
    if (!font) {
      warnings.push(`Font "${family}" is not available; used Inter instead.`);
      font = (await pickFont("Inter", weight, italic)) ?? { family: "Inter", style: "Regular" };
    }
    resolved.set(key, font);
  }
  await loadFont(font);
  return font;
}

/** Load every font already used in a text node (required before editing it). */
export async function loadNodeFonts(t: TextNode): Promise<void> {
  const fonts = t.characters.length ? t.getRangeAllFontNames(0, t.characters.length) : [t.fontName as FontName];
  await Promise.all(fonts.map(loadFont));
}

export function weightOf(font: FontName): number {
  return styleWeight(font.style) ?? 400;
}

export const isItalic = (font: FontName) => ITALIC.test(font.style);
