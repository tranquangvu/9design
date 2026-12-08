import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  Browser as BrowserKind,
  detectBrowserPlatform,
  getInstalledBrowsers,
  install,
  resolveBuildId,
} from "@puppeteer/browsers";
import puppeteer, { type Browser, type BrowserContext, type HTTPRequest, type Page } from "puppeteer-core";
import { fetchImage } from "../assets";
import { HOME } from "../config";
import { primaryFamily, SYSTEM_FONTS } from "./css";
import {
  CSS_VARS_SCRIPT,
  EXTRACT_SCRIPT,
  FAMILIES_SCRIPT,
  LOAD_FONTS_SCRIPT,
  PSEUDO_SCRIPT,
  type RawEl,
} from "./extract";

/**
 * Headless Chrome for laying out model-written HTML.
 *
 * The page is sandboxed beyond Chrome's own sandbox: a CSP blocks every script,
 * and request interception answers only the document itself, Google Fonts and
 * images. Images go through fetchImage (https, public hosts, size and type
 * limits), so a page can never reach localhost or the user's network.
 */

const ORIGIN = "https://render.9design.invalid/";
const FONT_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data:",
  "img-src https: data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");
const BROWSERS_DIR = join(HOME, "browsers");
const IDLE_MS = 3 * 60_000;
const LOAD_TIMEOUT_MS = 25_000;
const FONT_TIMEOUT_MS = 5_000;
const MAX_FONT_FAMILIES = 8;

export interface BrowserInfo {
  path: string;
  /** chrome-headless-shell (installed by `9design browser install`). */
  shell: boolean;
}

/** System browsers in order of preference: Chrome, Chromium, Edge, Brave. */
function systemCandidates(): string[] {
  if (process.platform === "darwin") {
    const apps = [
      "Google Chrome.app/Contents/MacOS/Google Chrome",
      "Chromium.app/Contents/MacOS/Chromium",
      "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "Brave Browser.app/Contents/MacOS/Brave Browser",
    ];
    return [...apps.map((a) => `/Applications/${a}`), ...apps.map((a) => join(homedir(), "Applications", a))];
  }
  if (process.platform === "win32") {
    const roots = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(
      Boolean,
    ) as string[];
    const rel = [
      "Google\\Chrome\\Application\\chrome.exe",
      "Microsoft\\Edge\\Application\\msedge.exe",
      "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
    ];
    return roots.flatMap((r) => rel.map((p) => join(r, p)));
  }
  const names = [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
    "brave-browser",
  ];
  const dirs = (process.env.PATH ?? "").split(":").concat(["/usr/bin", "/usr/local/bin", "/snap/bin"]);
  return names.flatMap((n) => dirs.map((d) => join(d, n)));
}

const executable = async (path: string) =>
  access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK).then(
    () => true,
    () => false,
  );

/** NINEDESIGN_CHROME_BIN, then a browser installed by 9design, then the user's own Chrome/Chromium/Edge/Brave. */
export async function findBrowser(): Promise<BrowserInfo | null> {
  const env = process.env.NINEDESIGN_CHROME_BIN;
  if (env) return (await executable(env)) ? { path: env, shell: /headless.shell/i.test(env) } : null;
  try {
    const installed = (await getInstalledBrowsers({ cacheDir: BROWSERS_DIR })).filter(
      (b) => b.browser === BrowserKind.CHROMEHEADLESSSHELL || b.browser === BrowserKind.CHROME,
    );
    const pick = installed.at(-1);
    if (pick && (await executable(pick.executablePath)))
      return { path: pick.executablePath, shell: pick.browser === BrowserKind.CHROMEHEADLESSSHELL };
  } catch {
    // no cache dir yet
  }
  for (const path of systemCandidates()) if (await executable(path)) return { path, shell: false };
  return null;
}

/** Download Chrome Headless Shell (~100 MB) into ~/.9design/browsers. */
export async function installBrowser(onProgress?: (done: number, total: number) => void): Promise<string> {
  const platform = detectBrowserPlatform();
  if (!platform) throw new Error("This platform is not supported by Chrome for Testing.");
  const browser = BrowserKind.CHROMEHEADLESSSHELL;
  const buildId = await resolveBuildId(browser, platform, "stable");
  const installed = await install({
    browser,
    buildId,
    platform,
    cacheDir: BROWSERS_DIR,
    ...(onProgress ? { downloadProgressCallback: onProgress } : {}),
  });
  return installed.executablePath;
}

export const BROWSER_MISSING =
  "render_html needs Google Chrome, Chromium, Microsoft Edge or Brave on this computer, and none was found. " +
  "Install one, or run `9design browser install` in a terminal. Until then, build the design with the render tool.";

/**
 * Setting up a browser when the computer has none: Chrome Headless Shell is downloaded once into
 * ~/.9design/browsers (no window, nothing installed system-wide), so a designer without Chrome,
 * Edge or Brave (a Mac with Safari only) still gets render_html. Off with NINEDESIGN_AUTO_BROWSER=off,
 * or when NINEDESIGN_CHROME_BIN names a browser.
 */
export type BrowserSetup =
  | { state: "idle" }
  | { state: "downloading"; done: number; total: number }
  | { state: "ready"; path: string }
  | { state: "failed"; error: string };

/** A failed download is not tried again on every render: it waits this long. */
const RETRY_MS = 10 * 60_000;

let setup: BrowserSetup = { state: "idle" };
let ensuring: Promise<BrowserInfo | null> | undefined;
let failedAt = 0;
const listeners = new Set<(s: BrowserSetup) => void>();

export const browserSetup = () => setup;

export const autoInstallBrowser = () =>
  process.env.NINEDESIGN_AUTO_BROWSER !== "off" && !process.env.NINEDESIGN_CHROME_BIN;

/** Hear about the download: it starts, progresses (whole percents), ends ready or failed. */
export function onBrowserSetup(listener: (s: BrowserSetup) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function emit(next: BrowserSetup) {
  const prev = setup;
  setup = next;
  // Progress only when the whole percent changes: the download calls back for every chunk.
  if (prev.state === "downloading" && next.state === "downloading") {
    const pct = (s: { done: number; total: number }) => (s.total ? Math.floor((s.done / s.total) * 100) : 0);
    if (pct(prev) === pct(next)) return;
  }
  for (const listener of listeners) listener(next);
}

/** The browser to render with: the one found, or Chrome Headless Shell, downloaded the first time. */
export function ensureBrowser(): Promise<BrowserInfo | null> {
  ensuring ??= (async () => {
    const found = await findBrowser();
    if (found || !autoInstallBrowser() || Date.now() - failedAt < RETRY_MS) return found;
    emit({ state: "downloading", done: 0, total: 0 });
    try {
      const path = await installBrowser((done, total) => emit({ state: "downloading", done, total }));
      emit({ state: "ready", path });
      return { path, shell: true };
    } catch (err) {
      failedAt = Date.now();
      emit({ state: "failed", error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  })().finally(() => (ensuring = undefined));
  return ensuring;
}

const missing = () =>
  setup.state === "failed"
    ? `${BROWSER_MISSING} (Downloading Chrome Headless Shell failed: ${setup.error})`
    : BROWSER_MISSING;

/** One shared browser, started on first use and closed after a few idle minutes. */
class BrowserPool {
  private browser?: Promise<Browser>;
  private idle?: NodeJS.Timeout;
  private open = 0;

  /**
   * Starts the browser while the model is still thinking, so the turn's first render does not wait
   * for Chrome to launch. Only a browser already on this computer: never a download.
   */
  warm() {
    if (this.browser || this.open || process.env.NINEDESIGN_BROWSER_PREWARM === "off") return;
    void findBrowser().then((found) => {
      if (!found || this.browser) return;
      const launching = (this.browser = this.launch());
      launching.then(
        () => {
          if (this.open) return;
          clearTimeout(this.idle);
          this.idle = setTimeout(() => void this.close(), IDLE_MS).unref();
        },
        () => {
          if (this.browser === launching) this.browser = undefined;
        },
      );
    });
  }

  async page(): Promise<{ page: Page; release: () => Promise<void> }> {
    clearTimeout(this.idle);
    this.open++;
    try {
      const browser = await (this.browser ??= this.launch());
      const page = await browser.newPage();
      return {
        page,
        release: async () => {
          await page.close().catch(() => {});
          if (--this.open === 0) this.idle = setTimeout(() => void this.close(), IDLE_MS).unref();
        },
      };
    } catch (err) {
      this.open--;
      this.browser = undefined;
      throw err;
    }
  }

  /**
   * An isolated (incognito) context for pages that are not ours (the reference browser): no cookies,
   * cache or storage shared with render pages, nothing kept once it closes, and every connection
   * through the given proxy.
   */
  async context(proxyServer: string): Promise<{ context: BrowserContext; release: () => Promise<void> }> {
    clearTimeout(this.idle);
    this.open++;
    try {
      const browser = await (this.browser ??= this.launch());
      // "<-loopback>": Chrome skips the proxy for localhost unless told otherwise, and the proxy is what keeps pages off it.
      const context = await browser.createBrowserContext({ proxyServer, proxyBypassList: ["<-loopback>"] });
      let released = false;
      return {
        context,
        release: async () => {
          if (released) return;
          released = true;
          await context.close().catch(() => {});
          if (--this.open === 0) this.idle = setTimeout(() => void this.close(), IDLE_MS).unref();
        },
      };
    } catch (err) {
      this.open--;
      this.browser = undefined;
      throw err;
    }
  }

  private async launch(): Promise<Browser> {
    // The first render on a computer without a browser waits for the download.
    const info = await ensureBrowser();
    if (!info) throw new Error(missing());
    const browser = await puppeteer.launch({
      executablePath: info.path,
      headless: info.shell ? "shell" : true,
      pipe: true,
      args: [
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--mute-audio",
        "--hide-scrollbars",
        "--force-color-profile=srgb",
      ],
    });
    browser.on("disconnected", () => {
      this.browser = undefined;
    });
    return browser;
  }

  async close() {
    const b = this.browser;
    this.browser = undefined;
    if (b) await (await b).close().catch(() => {});
  }
}

export const browserPool = new BrowserPool();

export interface Snapshot {
  root: RawEl;
  warnings: string[];
  /** File token → the CSS value of the page variable named after it (when the page has one). */
  vars: Record<string, string>;
}

/**
 * Serve the document in the locked-down page (see `answer`) and wait for it to load. A draft
 * skips the web fonts (quick, every few seconds) but still shows its images.
 */
async function loadDocument(
  page: Page,
  document: string,
  viewport: { width: number; height: number; deviceScaleFactor?: number },
  failedImages: Set<string>,
  draft = false,
) {
  await page.setViewport({ deviceScaleFactor: 1, ...viewport });
  await page.setRequestInterception(true);
  page.on("request", (req) => void answer(req, document, failedImages, draft));
  await page.goto(ORIGIN, { waitUntil: "load", timeout: LOAD_TIMEOUT_MS });
}

/** Web fonts make text measure like it will in Figma. NINEDESIGN_HTML_FONTS=off skips them (tests, offline). */
async function loadWebFonts(page: Page) {
  if (process.env.NINEDESIGN_HTML_FONTS === "off") return;
  const stacks = (await page.evaluate(FAMILIES_SCRIPT)) as string[];
  const families = [...new Set(stacks.map(primaryFamily))]
    .filter((f) => !SYSTEM_FONTS.has(f.toLowerCase()))
    .slice(0, MAX_FONT_FAMILIES);
  if (families.length) await page.evaluate(LOAD_FONTS_SCRIPT(families.map(fontUrls), FONT_TIMEOUT_MS));
}

/** The size of the design: the body's first element (the viewport may be taller than the frame). */
const FIRST_BOX_SCRIPT =
  "(() => { const el = document.body.firstElementChild || document.body; const r = el.getBoundingClientRect(); return { w: Math.ceil(r.width), h: Math.ceil(r.height) }; })()";

/** Lay out a full HTML document at the given viewport and read back the box tree. */
export async function snapshot(
  document: string,
  viewport: { width: number; height: number },
  signal?: AbortSignal,
  /** Token names of the file, to look for CSS variables of the same name. */
  tokens: [token: string, names: string[]][] = [],
): Promise<Snapshot> {
  const { page, release } = await browserPool.page();
  const failedImages = new Set<string>();
  const onAbort = () => void page.close().catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    await loadDocument(page, document, { width: viewport.width, height: viewport.height }, failedImages);
    await loadWebFonts(page);

    // ::before / ::after become real elements before anything is measured: the page has to lay them out as boxes.
    await page.evaluate(PSEUDO_SCRIPT);
    const vars = tokens.length ? ((await page.evaluate(CSS_VARS_SCRIPT(tokens))) as Record<string, string>) : {};
    const root = (await page.evaluate(EXTRACT_SCRIPT)) as RawEl;
    if (signal?.aborted) throw new Error("Aborted by the user.");
    const warnings = failedImages.size
      ? [`${failedImages.size} image(s) could not be downloaded (only https PNG/JPEG/GIF from public hosts)`]
      : [];
    return { root, warnings, vars };
  } catch (err) {
    // Aborting closes the page, which fails whatever was in flight: report the abort, not that.
    if (signal?.aborted) throw new Error("Aborted by the user.", { cause: err });
    throw err;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await release();
  }
}

/** A full-page PNG of an HTML document in the same locked-down page (for evals). */
export async function screenshotHtml(
  document: string,
  width: number,
): Promise<{ base64: string; width: number; height: number }> {
  const { page, release } = await browserPool.page();
  const failedImages = new Set<string>();
  try {
    await loadDocument(page, document, { width, height: 900 }, failedImages);
    await loadWebFonts(page);

    // Shoot exactly the design's box.
    const box = (await page.evaluate(FIRST_BOX_SCRIPT)) as { w: number; h: number };
    const height = Math.max(1, Math.min(8000, box.h));
    await page.setViewport({ width, height: Math.max(height, 100), deviceScaleFactor: 1 });
    const base64 = (await page.screenshot({
      type: "png",
      encoding: "base64",
      clip: { x: 0, y: 0, width: Math.min(width, Math.max(1, box.w)), height },
    })) as string;
    return { base64, width: Math.min(width, box.w), height };
  } finally {
    await release();
  }
}

/**
 * A quick look at HTML that is still being written: the same locked-down page, but nothing is
 * fetched (no images, no web fonts) so it takes a fraction of a second. JPEG, scaled to ~840px wide (sharp enough to enlarge).
 */
/**
 * Pixels across a draft preview. The plugin shows it on Retina screens, at the window width or at
 * 100%, so a phone design is shot at 2x and a desktop one at 1440 px wide.
 */
const PREVIEW_PIXELS = 1440;

export async function previewHtml(
  document: string,
  width: number,
  viewportHeight: number,
  maxHeight: number,
): Promise<{ base64: string; width: number; height: number }> {
  const { page, release } = await browserPool.page();
  try {
    const scale = Math.min(2, PREVIEW_PIXELS / width);
    await loadDocument(page, document, { width, height: viewportHeight, deviceScaleFactor: scale }, new Set(), true);

    const box = (await page.evaluate(FIRST_BOX_SCRIPT)) as { w: number; h: number };
    const height = Math.max(1, Math.min(maxHeight, Math.max(box.h, viewportHeight)));
    await page.setViewport({ width, height, deviceScaleFactor: scale });
    const base64 = (await page.screenshot({
      type: "jpeg",
      quality: 82,
      encoding: "base64",
      clip: { x: 0, y: 0, width, height },
    })) as string;
    // The size of the design (CSS pixels), not of the picture: the plugin shows "100%" at this width.
    return { base64, width: Math.round(width), height: Math.round(height) };
  } finally {
    await release();
  }
}

/** Google Fonts CSS URLs to try for a family: variable weights with italics, weights only, then the plain family. */
function fontUrls(family: string): string[] {
  const base = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}`;
  return [
    `${base}:ital,wght@0,100..900;1,100..900&display=block`,
    `${base}:wght@100..900&display=block`,
    `${base}&display=block`,
  ];
}

/** Google Fonts responses (CSS and font files) by URL, oldest first; a family's unknown variants (400) too. */
const fontCache = new Map<string, Promise<FontResponse>>();
const FONT_CACHE_MAX = 300;
const FONT_FETCH_TIMEOUT_MS = 10_000;
interface FontResponse {
  status: number;
  contentType: string;
  headers: Record<string, string>;
  body: Buffer;
}

/**
 * A Google Fonts request answered from memory, fetched once per URL. Only fonts.googleapis.com and
 * fonts.gstatic.com reach here (the sandbox is unchanged: the same two hosts, https). The CSS depends
 * on the browser (woff2 for Chrome), so the page's user agent goes with the request.
 */
function googleFont(url: string, userAgent: string): Promise<FontResponse> {
  let hit = fontCache.get(url);
  if (hit) {
    fontCache.delete(url);
    fontCache.set(url, hit);
    return hit;
  }
  hit = (async () => {
    const res = await fetch(url, {
      headers: userAgent ? { "user-agent": userAgent } : {},
      redirect: "error",
      signal: AbortSignal.timeout(FONT_FETCH_TIMEOUT_MS),
    });
    if (res.status >= 500) throw new Error(`fonts: ${res.status}`);
    return {
      status: res.status,
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      // Font files are fetched cross-origin from the CSS.
      headers: { "access-control-allow-origin": "*" },
      body: Buffer.from(await res.arrayBuffer()),
    };
  })();
  // A failure is not kept: the next layout asks again.
  hit.catch(() => fontCache.get(url) === hit && fontCache.delete(url));
  fontCache.set(url, hit);
  while (fontCache.size > FONT_CACHE_MAX) fontCache.delete(fontCache.keys().next().value!);
  return hit;
}

async function answer(req: HTTPRequest, document: string, failedImages: Set<string>, draft = false) {
  try {
    const url = req.url();
    if (url === ORIGIN) {
      return await req.respond({
        status: 200,
        contentType: "text/html; charset=utf-8",
        headers: { "content-security-policy": CSP },
        body: document,
      });
    }
    if (req.isNavigationRequest()) return await req.abort("blockedbyclient");
    const parsed = new URL(url);
    const type = req.resourceType();
    if (
      !draft &&
      parsed.protocol === "https:" &&
      FONT_HOSTS.has(parsed.hostname) &&
      (type === "stylesheet" || type === "font")
    ) {
      // From memory when this companion fetched it before: most of a layout's time was these requests.
      const cached = await googleFont(url, req.headers()["user-agent"] ?? "").catch(() => null);
      return cached ? await req.respond(cached) : await req.continue();
    }
    if (type === "image" && parsed.protocol === "https:") {
      const asset = await fetchImage(url);
      if (asset.kind === "image")
        return await req.respond({ status: 200, contentType: asset.mime, body: Buffer.from(asset.base64, "base64") });
      failedImages.add(url);
    }
    return await req.abort("blockedbyclient");
  } catch {
    // The page was closed or the request already handled.
  }
}
