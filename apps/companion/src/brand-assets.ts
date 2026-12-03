import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Asset } from "@9design/shared/constants";
import { isSafeId, projectDir } from "./sessions";

/**
 * Brand assets: a logo, a mark, a product shot the user uploads once and every design of the
 * project uses (`save_brand_asset`). They live in the project folder (`projects/<id>/assets/`).
 *
 * - In render_html, `<img src="asset:<name>">` places one. An SVG is inlined (it becomes vector
 *   layers, recolorable); a PNG, JPEG or GIF goes through the usual image path under a private
 *   URL (`https://asset.9design.invalid/<project>/<name>`) that `fetchImage` reads from disk.
 * - Names are a short kebab-case word, so they are safe in paths and URLs.
 */

export const ASSET_PREFIX = "https://asset.9design.invalid/";
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_ASSETS = 30;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_SVG_CHARS = 400_000;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif" };

export interface BrandAsset {
  name: string;
  kind: "svg" | "image";
  file: string;
}

const assetsDir = (projectId: string) => join(projectDir(projectId), "assets");

export function assetName(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  if (!NAME.test(clean)) throw new Error(`"${name}" is not a usable asset name (letters, digits and dashes).`);
  return clean;
}

export async function listBrandAssets(projectId: string): Promise<BrandAsset[]> {
  const files = await readdir(assetsDir(projectId)).catch(() => [] as string[]);
  return files
    .flatMap((file) => {
      const m = /^([a-z0-9-]+)\.(svg|png|jpg|gif)$/.exec(file);
      return m ? [{ name: m[1]!, kind: m[2] === "svg" ? ("svg" as const) : ("image" as const), file }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Saves (or replaces) an asset; an SVG is cleaned of scripts and event handlers first. */
export async function saveBrandAsset(
  projectId: string,
  rawName: string,
  data: { kind: "svg"; svg: string } | { kind: "image"; base64: string; mime: string },
): Promise<BrandAsset> {
  const name = assetName(rawName);
  const existing = await listBrandAssets(projectId);
  if (existing.length >= MAX_ASSETS && !existing.some((a) => a.name === name))
    throw new Error(`A project keeps at most ${MAX_ASSETS} brand assets.`);

  let file: string;
  let bytes: Buffer | string;
  if (data.kind === "svg") {
    const svg = cleanSvg(data.svg);
    if (svg.length > MAX_SVG_CHARS) throw new Error("The SVG is too large (400 KB at most).");
    file = `${name}.svg`;
    bytes = svg;
  } else {
    const ext = EXT[data.mime];
    if (!ext) throw new Error("Figma takes PNG, JPEG or GIF images (or an SVG file): convert the image first.");
    bytes = Buffer.from(data.base64, "base64");
    if (bytes.length > MAX_BYTES) throw new Error("The image is too large (8 MB at most).");
    file = `${name}.${ext}`;
  }

  const dir = assetsDir(projectId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // One file per name: a new upload replaces the old one, whatever its format.
  for (const old of existing.filter((a) => a.name === name && a.file !== file))
    await rm(join(dir, old.file), { force: true });
  await writeFile(join(dir, file), bytes);
  return { name, kind: data.kind, file };
}

export async function deleteBrandAsset(projectId: string, name: string): Promise<boolean> {
  const found = (await listBrandAssets(projectId)).filter((a) => a.name === name);
  for (const a of found) await rm(join(assetsDir(projectId), a.file), { force: true });
  return found.length > 0;
}

/** The image behind a private asset URL (fetchImage), or an error asset. */
export async function brandAssetImage(url: string): Promise<Asset> {
  const [projectId = "", name = ""] = url.slice(ASSET_PREFIX.length).split("/");
  if (!isSafeId(projectId) || !NAME.test(name)) return { kind: "error", message: `Unknown brand asset ${url}` };
  const asset = (await listBrandAssets(projectId)).find((a) => a.name === name && a.kind === "image");
  if (!asset) return { kind: "error", message: `No brand asset "${name}" in this project.` };
  const ext = asset.file.split(".").pop()!;
  const bytes = await readFile(join(assetsDir(projectId), asset.file));
  return { kind: "image", base64: bytes.toString("base64"), mime: MIME[ext]! };
}

const IMG_ASSET = /<img\b[^>]*?\bsrc\s*=\s*(["'])asset:([^"']+)\1[^>]*>/gi;

/**
 * `<img src="asset:<name>">` in render_html: SVGs inlined with the img's class, style and
 * data-name, images pointed at their private URL. Unknown names fail with the list of saved ones.
 */
export async function inlineBrandAssets(projectId: string, html: string): Promise<string> {
  if (!/\bsrc\s*=\s*["']asset:/i.test(html)) return html;
  const assets = await listBrandAssets(projectId);
  const svgs = new Map<string, string>();
  for (const a of assets)
    if (a.kind === "svg") svgs.set(a.name, await readFile(join(assetsDir(projectId), a.file), "utf8"));

  const missing = new Set<string>();
  const out = html.replace(IMG_ASSET, (tag: string, _q: string, raw: string) => {
    const name = raw.trim().toLowerCase();
    const asset = assets.find((a) => a.name === name);
    if (!asset) {
      missing.add(raw);
      return tag;
    }
    if (asset.kind === "image") return tag.replace(/asset:[^"']+/, `${ASSET_PREFIX}${projectId}/${asset.name}`);
    const attrs = ["class", "style", "data-name"]
      .map((a) => {
        const m = new RegExp(`\\b${a}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(tag);
        return m ? ` ${a}="${m[2]}"` : "";
      })
      .join("");
    const name2 = /\bdata-name\s*=/.test(attrs) ? "" : ` data-name="${asset.name}"`;
    // The img's own size classes size the logo; the SVG's fixed width/height would fight them.
    return svgs
      .get(asset.name)!
      .replace(/^[\s\S]*?(<svg\b)/i, "$1")
      .replace(/<svg\b([^>]*)>/i, (_m, rest: string) => {
        const kept = rest.replace(/\s(width|height|class|style)\s*=\s*(["']).*?\2/gi, "");
        return `<svg${kept}${attrs}${name2}>`;
      });
  });
  if (missing.size) {
    const saved = assets.map((a) => a.name).join(", ") || "none";
    throw new Error(
      `No brand asset ${[...missing].map((m) => `"${m}"`).join(", ")} in this project (saved: ${saved}).`,
    );
  }
  return out;
}

/** An uploaded SVG is data: no scripts, event handlers, foreign HTML or external references. */
export function cleanSvg(svg: string): string {
  const start = svg.search(/<svg\b/i);
  if (start < 0) throw new Error("This file is not an SVG.");
  return svg
    .slice(start)
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(["']).*?\1/gi, "")
    .replace(/\s(xlink:)?href\s*=\s*(["'])(?!#).*?\2/gi, "")
    .trim();
}

/** The workspace block that tells the model which brand assets exist. */
export function brandAssetsPrompt(assets: BrandAsset[]): string | null {
  if (!assets.length) return null;
  const list = assets.map((a) => `- ${a.name} (${a.kind === "svg" ? "SVG, vector" : "image"})`).join("\n");
  return `# Brand assets\nThe user's own logo and brand images. Use them wherever the brand appears (headers, splash, footers, app icons) with <img src="asset:<name>" class="h-8 w-auto"> in render_html; never redraw or replace them.\n${list}`;
}
