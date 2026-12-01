// Bundles the companion into a single ESM file runnable with plain `node`.
// The native keychain module stays external (it ships per-platform binaries).
// Puppeteer is bundled; it drives the user's own Chrome, so no browser download is involved.
import * as esbuild from "esbuild";
import { chmod, copyFile, readFile } from "node:fs/promises";
import { createRequire } from "node:module";

// Tailwind's stylesheet is inlined so the bundle works without node_modules.
const tailwindCss = await readFile(createRequire(import.meta.url).resolve("tailwindcss/index.css"), "utf8");

await esbuild.build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/9design.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["@napi-rs/keyring", "bufferutil", "utf-8-validate"],
  banner: {
    // Shebang + a `require` for bundled CommonJS dependencies (ws) inside ESM.
    js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  define: { __TAILWIND_CSS__: JSON.stringify(tailwindCss) },
  // A smaller package that is harder to read. No source map: it would ship the source again.
  // Scripts that run inside pages stay strings (extract.ts), so renaming cannot break them.
  minify: true,
  // The licenses of the bundled packages travel with the bundle (dist/9design.mjs.LEGAL.txt).
  legalComments: "linked",
  logLevel: "info",
});
await chmod("dist/9design.mjs", 0o755);
// The license, and notices for code this package derives from (shadcn/ui themes and presets), ship next to it.
await copyFile(new URL("../../LICENSE", import.meta.url), new URL("LICENSE", import.meta.url));
await copyFile(new URL("../../CREDITS.md", import.meta.url), new URL("CREDITS.md", import.meta.url));
