/**
 * Renders the Figma Community cover (assets/brand/figma-cover.png, 1920x1080) with headless Chrome.
 *
 * The cover carries the tagline, so it has to be rebuilt whenever the tagline in docs/publishing.md
 * changes. It used to be a one-off render with no script, which is why this one exists.
 *
 *   node scripts/gen-cover.mjs ["a tagline"]
 *
 * Without an argument it reads the tagline from docs/publishing.md, the one the publish dialog gets.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "apps/plugin/package.json"));

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const OUT = join(root, "assets/brand/figma-cover.png");
const WIDTH = 1920;
const HEIGHT = 1080;

/** The tagline the publish dialog gets, so the cover and the listing cannot drift apart. */
function taglineFromDocs() {
  const docs = readFileSync(join(root, "docs/publishing.md"), "utf8");
  const found = docs.match(/^- \*\*Tagline:\*\* (.+)$/m);
  if (!found) throw new Error("no '- **Tagline:** …' line in docs/publishing.md");
  return found[1].trim();
}

const tagline = process.argv[2] ?? taglineFromDocs();

const fontPath = require.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2");
const font = readFileSync(fontPath).toString("base64");

// The mark of assets/brand/logo.svg, on the lighter square the cover uses.
const MARK = `
  <svg viewBox="0 0 128 128" width="288" height="288">
    <defs>
      <linearGradient id="tile" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#5E9DFF"/>
        <stop offset="1" stop-color="#2E63E8"/>
      </linearGradient>
    </defs>
    <rect width="128" height="128" rx="30" fill="url(#tile)"/>
    <circle cx="61" cy="64" r="20" fill="none" stroke="#fff" stroke-width="12"/>
    <path d="M87 26V84C87 96 79 104 67 104" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"/>
  </svg>`;

const html = `<!doctype html>
<meta charset="utf-8">
<style>
  @font-face {
    font-family: "Inter";
    font-weight: 100 900;
    font-display: block;
    src: url(data:font/woff2;base64,${font}) format("woff2");
  }
  html, body { margin: 0; padding: 0; }
  body {
    width: ${WIDTH}px; height: ${HEIGHT}px;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    font-family: "Inter", sans-serif;
    color: #fff;
    background:
      /* The faint grid of the original cover. */
      repeating-linear-gradient(to right, rgba(255,255,255,.045) 0 1px, transparent 1px 64px),
      repeating-linear-gradient(to bottom, rgba(255,255,255,.045) 0 1px, transparent 1px 64px),
      linear-gradient(135deg, #3D8BFF 0%, #1F4FE0 100%);
    overflow: hidden;
  }
  .tile { filter: drop-shadow(0 24px 48px rgba(10, 40, 110, .35)); line-height: 0; }
  .wordmark {
    font-size: 170px; font-weight: 700; letter-spacing: -.03em;
    margin: 42px 0 0; line-height: 1.05;
  }
  .tagline {
    font-size: 42px; font-weight: 500; letter-spacing: -.01em;
    color: rgba(255,255,255,.88);
    /* Clear of the wordmark's descender: the "g" of 9design reaches well below its baseline. */
    margin: 44px 0 0; max-width: 1580px; text-align: center;
  }
</style>
<div class="tile">${MARK}</div>
<div class="wordmark">9design</div>
<div class="tagline">${tagline.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</div>
`;

const dir = mkdtempSync(join(tmpdir(), "9design-cover-"));
try {
  const page = join(dir, "cover.html");
  writeFileSync(page, html);
  execFileSync(
    CHROME,
    [
      "--headless",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--screenshot=${join(dir, "cover.png")}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      `--user-data-dir=${join(dir, "profile")}`,
      page,
    ],
    { stdio: "ignore" },
  );
  copyFileSync(join(dir, "cover.png"), OUT);
  console.log(`assets/brand/figma-cover.png — ${WIDTH}x${HEIGHT}\n  tagline: ${tagline}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
