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

let available: Font[] | null = null;
const resolved = new Map<string, FontName>();

async function stylesFor(family: string): Promise<FontName[]> {
  available ??= await figma.listAvailableFontsAsync();
  const f = family.toLowerCase();
  return available.filter((x) => x.fontName.family.toLowerCase() === f).map((x) => x.fontName);
}

/** Closest installed upright style of family for weight, or null if the family is missing. */
async function pickFont(family: string, weight: number): Promise<FontName | null> {
  const styles = (await stylesFor(family)).filter((s) => !/italic|oblique/i.test(s.style));
  if (!styles.length) return null;
  const want = Math.round(weight / 100) * 100;
  let best: FontName | null = null;
  let bestDist = Infinity;
  for (const s of styles) {
    const w = WEIGHT_BY_STYLE[normalizeStyle(s.style)];
    if (w === undefined) continue;
    const d = Math.abs(w - want);
    if (d < bestDist) [best, bestDist] = [s, d];
  }
  return best ?? styles[0]!;
}

/** Resolve family + weight to an installed font and load it. Falls back to Inter. */
export async function resolveFont(family: string, weight: number, warnings: string[]): Promise<FontName> {
  const key = `${family.toLowerCase()}|${Math.round(weight / 100) * 100}`;
  let font = resolved.get(key);
  if (!font) {
    font = (await pickFont(family, weight)) ?? undefined;
    if (!font) {
      warnings.push(`Font "${family}" is not available; used Inter instead.`);
      font = (await pickFont("Inter", weight)) ?? { family: "Inter", style: "Regular" };
    }
    resolved.set(key, font);
  }
  await figma.loadFontAsync(font);
  return font;
}

/** Load every font already used in a text node (required before editing it). */
export async function loadNodeFonts(t: TextNode): Promise<void> {
  const fonts = t.characters.length ? t.getRangeAllFontNames(0, t.characters.length) : [t.fontName as FontName];
  await Promise.all(fonts.map((f) => figma.loadFontAsync(f)));
}

export function weightOf(font: FontName): number {
  return WEIGHT_BY_STYLE[normalizeStyle(font.style)] ?? 400;
}
