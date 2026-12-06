import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { writePrivate } from "./config";
import { isPhotoMarker } from "./photos";
import { projectDir } from "./sessions";

/**
 * The user's word on stock photos. When a prompt says to draw instead of using photos or reference
 * images, the model turns stock photos off (set_stock_photos) for that prompt or for the project, and
 * render_html then refuses <img data-photo> and images from stock sites rather than fetching them.
 * It is a rule the companion enforces, not a hint the model may forget halfway through a flow.
 */

const FILE = "photos.json";

/** Stock and placeholder photo sites: never used while stock photos are off. */
const STOCK_HOSTS =
  /(^|\.)(unsplash\.com|pexels\.com|picsum\.photos|pixabay\.com|istockphoto\.com|shutterstock\.com|gettyimages\.[a-z.]+|stock\.adobe\.com|freepik\.com|placeimg\.com|loremflickr\.com)$/i;

export const isStockUrl = (url: string) => {
  if (isPhotoMarker(url)) return true;
  try {
    return STOCK_HOSTS.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** The project's rule: false when the user turned stock photos off for the whole project. */
export async function projectStockPhotos(projectId: string): Promise<boolean> {
  try {
    const saved = JSON.parse(await readFile(join(projectDir(projectId), FILE), "utf8")) as { stock?: unknown };
    return saved.stock !== false;
  } catch {
    return true;
  }
}

export async function saveProjectStockPhotos(projectId: string, allowed: boolean): Promise<void> {
  const path = join(projectDir(projectId), FILE);
  // Allowed is the default: no file.
  if (allowed) await rm(path, { force: true });
  else await writePrivate(path, JSON.stringify({ stock: false }) + "\n");
}

/** The <context> line while the project keeps stock photos off. */
export const NO_STOCK_PHOTOS_CONTEXT =
  "Stock photos: off for this project (the user asked for drawn imagery). Draw instead: inline <svg data-illustration>, shapes, color and icons. render_html refuses <img data-photo> and stock image sites.";

/**
 * What a converted design would take from stock sites: the described photos and the image URLs
 * (image nodes and image fills) on stock hosts. Empty when nothing would be.
 */
export function stockPhotoUses(
  nodes: Record<string, unknown>[],
  photos: { query: string; kind?: "photo" | "illustration" }[],
): string[] {
  const uses = photos.filter((p) => p.kind !== "illustration").map((p) => `data-photo "${p.query}"`);
  const urls = new Set<string>();
  for (const node of nodes) {
    if (typeof node.url === "string" && !isPhotoMarker(node.url) && isStockUrl(node.url)) urls.add(node.url);
    if (Array.isArray(node.fill))
      for (const f of node.fill as { url?: unknown }[])
        if (typeof f?.url === "string" && !isPhotoMarker(f.url) && isStockUrl(f.url)) urls.add(f.url);
  }
  return [...uses, ...[...urls].map((u) => `image ${u}`)];
}

/** The error render_html gives while stock photos are off, so the model redraws instead of retrying. */
export const noStockPhotosError = (uses: string[]) =>
  `The user asked for no stock photos, so nothing was drawn. Replace ${uses.length === 1 ? "this" : `these ${uses.length}`} and call render_html again: ${uses.slice(0, 8).join("; ")}${uses.length > 8 ? "; …" : ""}. Draw the imagery yourself (inline <svg data-illustration> following the illustration skill, or shapes, color, type and icons); a generated <img data-illustration> is fine when the Illustrations line in <context> says so.`;
