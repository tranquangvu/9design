// Bundles the companion into a single ESM file runnable with plain `node`.
// The native keychain module stays external (it ships per-platform binaries).
import * as esbuild from "esbuild";
import { chmod } from "node:fs/promises";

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
  logLevel: "info",
});
await chmod("dist/9design.mjs", 0o755);
