// Builds the Figma plugin: dist/code.js (main thread) and dist/ui.html (UI with JS/CSS inlined).
// Figma loads the UI as a single HTML string, so everything must be inlined.
// The UI is React + shadcn/ui; its Tailwind CSS is compiled here for the classes the sources use.
import * as esbuild from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

const watch = process.argv.includes("--watch");

/** @type {esbuild.BuildOptions} */
const main = {
  entryPoints: ["src/main/code.ts"],
  bundle: true,
  outfile: "dist/code.js",
  format: "iife",
  target: "es2017", // the Figma plugin sandbox is conservative about newer syntax
  minify: !watch,
  logLevel: "info",
};

/** Tailwind v4: compile src/ui/index.css with the candidates found in the UI sources. */
async function tailwind() {
  const base = resolve("src/ui");
  const compiler = await compile(await readFile(`${base}/index.css`, "utf8"), { base, onDependency: () => {} });
  const scanner = new Scanner({ sources: [{ base, pattern: "**/*.{ts,tsx}", negated: false }] });
  const css = compiler.build(scanner.scan());
  return watch ? css : optimize(css, { minify: true }).code;
}

/**
 * Inter, Figma's own UI font, inlined as @font-face rules with base64 woff2 (variable weight 100-900,
 * upright and italic, every subset Inter ships: Latin, Latin Extended, Vietnamese, Cyrillic, Greek).
 * The plugin UI may not fetch fonts and most systems lack Inter, so it travels inside ui.html.
 * Source: @fontsource-variable/inter (SIL Open Font License 1.1, see its LICENSE file).
 */
async function interFontFaces() {
  const require = createRequire(import.meta.url);
  const rules = [];
  for (const sheet of ["wght.css", "wght-italic.css"]) {
    const path = require.resolve(`@fontsource-variable/inter/${sheet}`);
    let css = await readFile(path, "utf8");
    const files = [...new Set([...css.matchAll(/url\(\.\/(files\/[\w.-]+\.woff2)\)/g)].map((m) => m[1]))];
    for (const f of files)
      css = css.replaceAll(
        `url(./${f})`,
        `url(data:font/woff2;base64,${(await readFile(resolve(dirname(path), f))).toString("base64")})`,
      );
    // The family is "Inter" here, the name Figma and index.css use.
    rules.push(css.replaceAll("'Inter Variable'", "Inter").replace(/\/\*[^*]*\*\/\s*/g, ""));
  }
  return rules.join("");
}

const inlineHtml = {
  name: "inline-html",
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length) return;
      const js = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
      const css = await tailwind();
      const fonts = await interFontFaces();
      // The favicon (assets/brand/favicon.svg) as a data URI: it shows wherever ui.html is opened as a page.
      const favicon = `data:image/svg+xml,${encodeURIComponent((await readFile(resolve(import.meta.dirname, "../../assets/brand/favicon.svg"), "utf8")).trim())}`;
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>9design</title><link rel="icon" type="image/svg+xml" href="${favicon}"><style>${fonts}</style><style>${css}</style></head><body><div id="app"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
      await mkdir("dist", { recursive: true });
      await writeFile("dist/ui.html", html);
      console.log(`  dist/ui.html  ${(html.length / 1024).toFixed(1)}kb`);
    });
  },
};

/** @type {esbuild.BuildOptions} */
const ui = {
  entryPoints: ["src/ui/main.tsx"],
  bundle: true,
  outdir: "dist/.ui",
  write: false,
  format: "iife",
  target: "es2020",
  jsx: "automatic",
  jsxImportSource: "react",
  define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") },
  minify: !watch,
  plugins: [inlineHtml],
  logLevel: "info",
};

if (watch) {
  const contexts = await Promise.all([esbuild.context(main), esbuild.context(ui)]);
  await Promise.all(contexts.map((c) => c.watch()));
  console.log("watching for changes…");
} else {
  await Promise.all([esbuild.build(main), esbuild.build(ui)]);
}
