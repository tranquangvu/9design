import { fetchText } from "./assets";

/**
 * Read a brand from its website: the page and its stylesheets (fetched with
 * the SSRF guard, never rendered), reduced to what a design system needs:
 * CSS custom properties, the most used colors, font families (Google Fonts
 * links included), corner radii and the theme color. The model turns it into
 * design-system choices.
 */

const MAX_PAGE = 2_000_000;
const MAX_CSS = 1_500_000;
const MAX_SHEETS = 6;
const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)/g;
const IS_COLOR = new RegExp(COLOR.source);

const count = <T extends string>(items: T[]) => {
  const m = new Map<T, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

const NEUTRAL = (c: string) => /^#(?:f{3}|f{6}|0{3}|0{6})$/i.test(c) || /^rgba?\(\s*(0|255)\s*,\s*\1\s*,\s*\1/.test(c);

export async function brandFromUrl(url: string) {
  const page = await fetchText(url, /^(text\/html|application\/xhtml\+xml)$/, MAX_PAGE);
  const html = page.text;
  const title = /<title[^>]*>([^<]{0,200})/i.exec(html)?.[1]?.trim();
  const themeColor = /<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)/i.exec(html)?.[1];
  const sheetUrls = [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet[^>]*>/gi)]
    .map((m) => /href=["']([^"']+)/i.exec(m[0])?.[1])
    .filter((h): h is string => !!h)
    .map((h) => new URL(h.replace(/&amp;/g, "&"), page.url).href);
  const googleFonts = sheetUrls
    .filter((u) => u.startsWith("https://fonts.googleapis.com/"))
    .flatMap((u) => new URL(u).searchParams.getAll("family").map((f) => f.split(":")[0]!.replace(/\+/g, " ")));
  const warnings: string[] = [];
  const css: string[] = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]!);
  // A handful of stylesheets, fetched together like a browser would; results keep the page's order.
  const sheets = await Promise.all(
    sheetUrls
      .filter((u) => !u.startsWith("https://fonts.googleapis.com/"))
      .slice(0, MAX_SHEETS)
      .map((href) =>
        fetchText(href, /^text\/css$/, MAX_CSS).then(
          (r) => ({ text: r.text }),
          (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
        ),
      ),
  );
  for (const sheet of sheets) {
    if ("text" in sheet) css.push(sheet.text);
    else warnings.push(sheet.error);
  }
  return {
    ...analyzeBrand(html, css),
    url: page.url,
    title,
    themeColor,
    googleFonts: [...new Set(googleFonts)],
    stylesheets: sheetUrls.length,
    warnings,
  };
}

/** Colors, fonts, radii and custom properties from a page's CSS (pure, for tests). */
export function analyzeBrand(_html: string, css: string[]) {
  const all = css.join("\n");

  const customProperties = count(
    [...all.matchAll(/(--[\w-]{2,40})\s*:\s*([^;}{]{1,80})/g)]
      .filter((m) => IS_COLOR.test(m[2]!) || /^\s*\d/.test(m[2]!) || /font|radius|primary|accent|brand/i.test(m[1]!))
      .map((m) => `${m[1]}: ${m[2]!.trim()}`),
  )
    .slice(0, 50)
    .map(([v]) => v);
  const colors = count(
    (all.match(COLOR) ?? []).map((c) => c.toLowerCase().replace(/\s+/g, "")).filter((c) => !NEUTRAL(c)),
  )
    .slice(0, 20)
    .map(([value, uses]) => ({ value, uses }));
  const fonts = count(
    [...all.matchAll(/font-family\s*:\s*([^;}]+)/g)]
      .map((m) =>
        m[1]!
          .split(",")[0]!
          .trim()
          .replace(/^["']|["']$/g, ""),
      )
      .filter((f) => f && !f.startsWith("var(") && !/^(inherit|initial|sans-serif|serif|monospace|system-ui)$/.test(f)),
  )
    .slice(0, 8)
    .map(([family, uses]) => ({ family, uses }));
  const radii = count([...all.matchAll(/border-radius\s*:\s*([\d.]+(?:px|rem))/g)].map((m) => m[1]!))
    .slice(0, 6)
    .map(([value, uses]) => ({ value, uses }));
  return { fonts, colors, radii, customProperties };
}
