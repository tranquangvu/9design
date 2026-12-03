#!/usr/bin/env node
// Checks a release before the owner publishes it (docs/publishing.md): the companion's npm package
// and the Figma plugin build. Publishing itself (npm OTP, Figma's publish dialog) stays manual.
//
//   pnpm release:check
//
// Builds everything, then fails on anything that would ship broken, and warns about what still
// needs the owner (the Figma plugin id, the npm scope).
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const companion = `${root}apps/companion/`;
const plugin = `${root}apps/plugin/`;
const errors = [];
const warnings = [];
const ok = (text) => console.log(`  ✓ ${text}`);
const fail = (text) => errors.push(text);
const warn = (text) => warnings.push(text);
const run = (cmd, args, cwd = root) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

console.log("Building…");
run("pnpm", ["build"]);

// ---------- companion (npm) ----------
console.log("\nCompanion (@9design/companion)");
const pkg = JSON.parse(readFileSync(`${companion}package.json`, "utf8"));
const versionTs = /VERSION = "([^"]+)"/.exec(readFileSync(`${companion}src/version.ts`, "utf8"))?.[1];
if (versionTs === pkg.version) ok(`version ${pkg.version} (package.json = src/version.ts)`);
else fail(`version mismatch: package.json ${pkg.version}, src/version.ts ${versionTs}`);

const printed = run("node", [`${companion}dist/9design.mjs`, "--version"]).trim();
if (printed === pkg.version) ok(`\`9design --version\` prints ${printed}`);
else fail(`\`9design --version\` printed "${printed}"`);

if (readFileSync(`${companion}dist/9design.mjs`, "utf8").startsWith("#!/usr/bin/env node"))
  ok("bin has a node shebang");
else fail("dist/9design.mjs has no shebang");

const [packed] = JSON.parse(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], companion));
const files = packed.files.map((f) => f.path);
for (const required of [
  "dist/9design.mjs",
  "dist/9design.mjs.LEGAL.txt",
  "package.json",
  "README.md",
  "LICENSE",
  "CREDITS.md",
]) {
  if (!files.includes(required)) fail(`npm package lacks ${required}`);
}
if (!files.some((f) => f.startsWith("skills/") && f.endsWith("SKILL.md"))) fail("npm package has no built-in skills");
const leaked = files.filter((f) => /^(src|test)\/|\.map$|\.env|config\.json$/.test(f));
if (leaked.length) fail(`npm package would ship ${leaked.join(", ")}`);
else ok(`${files.length} files, no sources, tests, maps or secrets`);
if (packed.size > 15 * 1024 * 1024) fail(`package is ${mb(packed.size)} (over 15 MB)`);
else ok(`package ${mb(packed.size)} (unpacked ${mb(packed.unpackedSize)})`);

const deps = Object.keys(pkg.dependencies ?? {});
if (deps.length) fail(`runtime dependencies ${deps.join(", ")}: everything but the keychain is bundled`);
else ok("no runtime dependencies besides the optional keychain module");

try {
  run("npm", ["view", "@9design/companion", "version"]);
  ok("the @9design scope exists on npm");
} catch {
  warn("@9design/companion is not on npm yet: create the npm organization `9design` before the first publish");
}

// ---------- plugin (Figma) ----------
console.log("\nPlugin (Figma)");
const manifest = JSON.parse(readFileSync(`${plugin}manifest.json`, "utf8"));
if (manifest.id === "9design-dev")
  warn('manifest id is the placeholder "9design-dev": put the id Figma issues in manifest.json');
else ok(`manifest id ${manifest.id}`);
const domains = manifest.networkAccess?.allowedDomains ?? [];
if (domains.every((d) => /^(https?|wss?):\/\/localhost:\d+$/.test(d)))
  ok(`network access only to ${domains.join(", ")}`);
else fail(`network access beyond localhost: ${domains.join(", ")}`);
if (!manifest.networkAccess?.reasoning) fail("networkAccess has no reasoning");

const code = readFileSync(`${plugin}dist/code.js`, "utf8");
if (/\bZodError\b|zod/i.test(code)) fail("dist/code.js contains Zod (the sandbox must stay Zod-free)");
else ok(`dist/code.js ${mb(code.length)}, Zod-free`);
if (/\bfetch\(/.test(code)) fail("dist/code.js calls fetch (the plugin sandbox has no network)");
const ui = statSync(`${plugin}dist/ui.html`).size;
ok(`dist/ui.html ${mb(ui)} (one inlined file)`);

for (const asset of ["assets/brand/figma-icon-128.png", "assets/brand/figma-cover.png"]) {
  try {
    statSync(`${root}${asset}`);
    ok(`${asset} for the publish dialog`);
  } catch {
    fail(`missing ${asset}`);
  }
}

// ---------- result ----------
if (warnings.length) {
  console.log("\nNeeds the owner:");
  for (const w of warnings) console.log(`  ! ${w}`);
}
if (errors.length) {
  console.log("\nBlocked:");
  for (const e of errors) console.log(`  ✗ ${e}`);
  process.exit(1);
}
console.log("\nReady. Publish with docs/publishing.md (npm needs your one-time code; Figma's dialog needs you).");
