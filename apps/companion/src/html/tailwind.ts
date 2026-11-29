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

type Compiler = ReturnType<typeof compile>;

/**
 * Compiled stylesheets by their extra input (the design system's theme and kit, the page's
 * `<style type="text/tailwindcss">` blocks). Compiling parses all of Tailwind plus the kit, which
 * costs far more than building a page's classes, and a project renders with the same input every
 * time (and once per width for responsive groups). The key is the exact input, so a changed
 * design system compiles again. Like the default compiler before it, a cached one accumulates the
 * classes of every page it built: rules for classes a page does not use match nothing in it.
 */
const compilers = new Map<string, Compiler>();
const MAX_COMPILERS = 4;

function compilerFor(css: string, extra: string[]): Compiler {
  const key = extra.join("\n");
  const cached = compilers.get(key);
  if (cached) {
    // Most recently used last, so the oldest is the one dropped.
    compilers.delete(key);
    compilers.set(key, cached);
    return cached;
  }

  const compiler = compile(extra.length ? `${css}\n${BASE}\n${key}` : `${css}\n${BASE}`);
  compilers.set(key, compiler);
  if (compilers.size > MAX_COMPILERS) compilers.delete(compilers.keys().next().value!);
  return compiler;
}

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
  const key = extra.join("\n");
  const compiler = compilerFor(css, extra);
  try {
    return (await compiler).build(candidates(html));
  } catch (err) {
    // A failed compile (invalid CSS in a block) must not be served again.
    if (compilers.get(key) === compiler) compilers.delete(key);
    throw new Error(`Tailwind could not compile the styles: ${err instanceof Error ? err.message : String(err)}`, {
      cause: err,
    });
  }
}
