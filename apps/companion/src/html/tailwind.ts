import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { compile } from "tailwindcss";
import { DEFAULT_FONTS } from "./css";

/**
 * Tailwind CSS v4, compiled in the companion (no CDN, no script in the page)
 * for exactly the classes the HTML uses. The bundle inlines Tailwind's
 * stylesheet at build time (__TAILWIND_CSS__); dev runs read it from node_modules.
 */

declare const __TAILWIND_CSS__: string | undefined;

/** Font defaults that exist in Figma (Google Fonts), and display defaults for the custom elements. */
const BASE = `
@theme {
  --font-sans: "${DEFAULT_FONTS.sans}", ui-sans-serif, system-ui, sans-serif;
  --font-serif: "${DEFAULT_FONTS.serif}", ui-serif, Georgia, serif;
  --font-mono: "${DEFAULT_FONTS.mono}", ui-monospace, monospace;
}
@layer base {
  iconify-icon { display: inline-block; width: 1em; height: 1em; flex-shrink: 0; vertical-align: middle; }
  figma-instance { display: block; }
}`;

let source: Promise<string> | undefined;
const loadSource = () =>
  (source ??=
    typeof __TAILWIND_CSS__ === "string"
      ? Promise.resolve(__TAILWIND_CSS__)
      : readFile(createRequire(import.meta.url).resolve("tailwindcss/index.css"), "utf8"));

let defaultCompiler: ReturnType<typeof compile> | undefined;

/** Class names used in the document (Tailwind ignores the ones that are not utilities). */
export function candidates(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    for (const c of (m[1] ?? m[2] ?? "").split(/\s+/)) if (c) out.add(c);
  }
  return [...out];
}

/** CSS for the document: preflight, theme and the utilities it uses, plus `<style type="text/tailwindcss">` blocks. */
export async function tailwindCss(html: string, extra: string[]): Promise<string> {
  const css = await loadSource();
  const compiler = extra.length
    ? compile(`${css}\n${BASE}\n${extra.join("\n")}`)
    : (defaultCompiler ??= compile(`${css}\n${BASE}`));
  try {
    return (await compiler).build(candidates(html));
  } catch (err) {
    if (!extra.length) defaultCompiler = undefined;
    throw new Error(`Tailwind could not compile the styles: ${err instanceof Error ? err.message : String(err)}`);
  }
}
