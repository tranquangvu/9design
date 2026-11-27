// Builds the Figma plugin: dist/code.js (main thread) and dist/ui.html (UI with JS/CSS inlined).
// Figma loads the UI as a single HTML string, so everything must be inlined.
// The UI is React + shadcn/ui; its Tailwind CSS is compiled here for the classes the sources use.
import * as esbuild from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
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

const inlineHtml = {
  name: "inline-html",
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length) return;
      const js = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
      const css = await tailwind();
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="app"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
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
