import { RenderInput, type DslNode } from "@9design/shared";
import { z } from "zod";
import { snapshot } from "./browser";
import { colorHex } from "./color";
import { cssVarNames } from "./convert-binder";
import { convert, type ConvertOptions, type ConvertResult } from "./convert";
import { tailwindCss } from "./tailwind";

/**
 * HTML → DSL: lay the page out in headless Chrome (Tailwind compiled in the
 * companion), read the boxes back and convert them to auto-layout DSL nodes,
 * which then go through the normal render tool.
 */

export interface HtmlToDslOptions {
  html: string;
  width: number;
  height?: number;
  name?: string;
  signal?: AbortSignal;
  /** The project's design system: extra Tailwind input (theme + kit) and token/text-style binding. */
  design?: { css: string } & Pick<
    ConvertOptions,
    "tokens" | "classTokens" | "textStyles" | "snapSpacing" | "instance" | "effectStyles"
  >;
}

export interface HtmlToDslResult {
  nodes: DslNode[];
  warnings: string[];
  checks: ConvertResult["checks"];
  photos: ConvertResult["photos"];
  ids: Record<string, string>;
  shared: ConvertResult["shared"];
}

const TAILWIND_BLOCK = /<style\b[^>]*type\s*=\s*["']text\/tailwindcss["'][^>]*>([\s\S]*?)<\/style>/gi;

/** Pull out `<style type="text/tailwindcss">` blocks (compiled by Tailwind, not the browser). */
export function splitTailwindBlocks(html: string): { html: string; blocks: string[] } {
  const blocks: string[] = [];
  const rest = html.replace(TAILWIND_BLOCK, (_, css: string) => {
    blocks.push(css);
    return "";
  });
  return { html: rest, blocks };
}

/** A full document with our stylesheet first, so the page's own styles win. Fragments get a body. */
export function buildDocument(html: string, css: string): string {
  // Scrollbars would take space from scrolling regions (Figma has none).
  const style = `<meta charset="utf-8"><style>*{scrollbar-width:none}${css.replace(/<\/style/gi, "<\\/style")}</style>`;
  if (/<head[\s>]/i.test(html)) return html.replace(/<head(\s[^>]*)?>/i, (m) => m + style);
  if (/<html[\s>]/i.test(html)) return html.replace(/<html(\s[^>]*)?>/i, (m) => `${m}<head>${style}</head>`);
  return `<!doctype html><html><head>${style}</head><body>${html}</body></html>`;
}

export async function htmlToDsl(opts: HtmlToDslOptions): Promise<HtmlToDslResult> {
  const { html, blocks } = splitTailwindBlocks(opts.html);
  const css = await tailwindCss(html, opts.design ? [opts.design.css, ...blocks] : blocks);
  const viewportHeight = opts.height ?? (opts.width < 600 ? 844 : 900);
  // The file's token names, so the page can be asked for a CSS variable named after each of them.
  const wanted = Object.keys(opts.design?.tokens ?? {}).map((t) => [t, cssVarNames(t)] as [string, string[]]);
  const snap = await snapshot(
    buildDocument(html, css),
    { width: opts.width, height: viewportHeight },
    opts.signal,
    wanted,
  );
  const cssVars: Record<string, string> = {};
  for (const [token, value] of Object.entries(snap.vars)) {
    const hex = colorHex(value);
    if (hex) cssVars[token] = hex;
  }
  const { css: _css, ...binding } = opts.design ?? { css: "" };
  const result = convert(snap.root, {
    width: opts.width,
    ...(opts.height ? { height: opts.height } : {}),
    ...(opts.name ? { name: opts.name } : {}),
    ...binding,
    ...(Object.keys(cssVars).length ? { cssVars } : {}),
  });
  // The converter's output must be valid render input; a failure here is a converter bug, not the model's.
  const checked = RenderInput.safeParse({ nodes: result.nodes });
  if (!checked.success)
    throw new Error(`Internal HTML conversion error: ${z.prettifyError(checked.error).slice(0, 800)}`);
  return {
    nodes: checked.data.nodes,
    warnings: [...snap.warnings, ...result.warnings],
    ids: result.ids,
    checks: result.checks,
    photos: result.photos,
    shared: result.shared,
  };
}
