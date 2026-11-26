import type { DslNode } from "@9design/shared";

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

export const WEIGHT_BY_STYLE: Record<string, number> = Object.fromEntries(
  Object.entries(STYLE_BY_WEIGHT).map(([w, s]) => [normalize(s), Number(w)]),
);

function normalize(style: string): string {
  return style.replace(/[\s_-]/g, "").toLowerCase();
}

let available: Font[] | null = null;
const loaded = new Map<string, FontName>();

async function stylesFor(family: string): Promise<FontName[]> {
  available ??= await figma.listAvailableFontsAsync();
  const f = family.toLowerCase();
  return available.filter((x) => x.fontName.family.toLowerCase() === f).map((x) => x.fontName);
}

/** Pick the closest installed style for family + weight, ignoring italics. */
async function pickFont(family: string, weight: number): Promise<FontName | null> {
  const styles = (await stylesFor(family)).filter((s) => !/italic|oblique/i.test(s.style));
  if (!styles.length) return null;
  const want = Math.round(weight / 100) * 100;
  let best: FontName | null = null;
  let bestDist = Infinity;
  for (const s of styles) {
    const w = WEIGHT_BY_STYLE[normalize(s.style)] ?? (normalize(s.style) === "normal" ? 400 : undefined);
    if (w === undefined) continue;
    const d = Math.abs(w - want);
    if (d < bestDist) [best, bestDist] = [s, d];
  }
  return best ?? styles[0]!;
}

/** Resolve and load every font a render needs. Key = `${family}|${weight}`. */
export async function loadFonts(nodes: DslNode[], warnings: string[]): Promise<Map<string, FontName>> {
  const out = new Map<string, FontName>();
  for (const n of nodes) {
    if (n.type !== "text") continue;
    const family = n.fontFamily ?? "Inter";
    const weight = n.fontWeight ?? 400;
    const key = fontKey(family, weight);
    if (out.has(key)) continue;

    let font = loaded.get(key) ?? null;
    if (!font) {
      font = await pickFont(family, weight);
      if (!font) {
        warnings.push(`Font "${family}" is not available; used Inter instead.`);
        font = (await pickFont("Inter", weight)) ?? { family: "Inter", style: "Regular" };
      }
      await figma.loadFontAsync(font);
      loaded.set(key, font);
    }
    out.set(key, font);
  }
  return out;
}

export const fontKey = (family: string, weight: number) => `${family}|${Math.round(weight / 100) * 100}`;
