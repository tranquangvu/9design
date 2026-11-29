import type { PhotoProvider } from "@9design/shared";

/**
 * Content-aware photos for designs: the model describes the photo it wants
 * (`<img data-photo="barista pouring latte art, warm morning light">`), and
 * after layout the companion searches Unsplash or Pexels with the user's own
 * API key, picks the result whose shape best fits the laid-out box, and asks
 * for a 2× crop of it. Credits go into the layer name, as both services ask.
 * Without a key, a placeholder photo of the right size is used.
 */

export const PHOTO_PREFIX = "https://photo.9design.invalid/";
const TIMEOUT_MS = 10_000;
const PER_PAGE = 12;
const MAX_PX = 2400;
/** Unsplash asks for a referral link back with the app's name. */
const UTM = "utm_source=9design&utm_medium=referral";

export interface PhotoKeys {
  unsplash?: string;
  pexels?: string;
}

export interface Photo {
  url: string;
  credit: string;
  source: PhotoProvider | "placeholder";
  /** Unsplash: ping when a photo is used (API guidelines). */
  downloadLocation?: string;
}

interface Candidate {
  id: string;
  width: number;
  height: number;
  base: string;
  credit: string;
  downloadLocation?: string;
}

/** The marker URL convert.ts gives an <img data-photo> (valid for the DSL; replaced before rendering). */
export const photoMarker = (query: string) => PHOTO_PREFIX + encodeURIComponent(query.slice(0, 200));
export const isPhotoMarker = (url: string) => url.startsWith(PHOTO_PREFIX);
export const markerQuery = (url: string) => decodeURIComponent(url.slice(PHOTO_PREFIX.length));

const orientation = (w: number, h: number) => (w / h > 1.2 ? "landscape" : h / w > 1.2 ? "portrait" : "squarish");

const cache = new Map<string, Candidate[]>();

async function searchUnsplash(query: string, w: number, h: number, key: string): Promise<Candidate[]> {
  const url = `https://api.unsplash.com/search/photos?${new URLSearchParams({ query, orientation: orientation(w, h), per_page: String(PER_PAGE), content_filter: "high" })}`;
  const res = await fetch(url, {
    headers: { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403) throw new Error("Unsplash rejected the access key");
  if (!res.ok) throw new Error(`Unsplash search failed (${res.status})`);
  const body = (await res.json()) as { results?: UnsplashPhoto[] };
  return (body.results ?? []).map((p) => ({
    id: `unsplash:${p.id}`,
    width: p.width,
    height: p.height,
    base: p.urls.raw,
    credit: `Photo by ${p.user.name} on Unsplash (${p.user.links.html}?${UTM})`,
    downloadLocation: p.links.download_location,
  }));
}

interface UnsplashPhoto {
  id: string;
  width: number;
  height: number;
  urls: { raw: string };
  user: { name: string; links: { html: string } };
  links: { download_location: string };
}

async function searchPexels(query: string, w: number, h: number, key: string): Promise<Candidate[]> {
  const o = orientation(w, h);
  const url = `https://api.pexels.com/v1/search?${new URLSearchParams({ query, orientation: o === "squarish" ? "square" : o, per_page: String(PER_PAGE) })}`;
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 401 || res.status === 403) throw new Error("Pexels rejected the API key");
  if (!res.ok) throw new Error(`Pexels search failed (${res.status})`);
  const body = (await res.json()) as { photos?: PexelsPhoto[] };
  return (body.photos ?? []).map((p) => ({
    id: `pexels:${p.id}`,
    width: p.width,
    height: p.height,
    base: p.src.original,
    credit: `Photo by ${p.photographer} on Pexels (${p.url})`,
  }));
}

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  src: { original: string };
}

/** A crop of the photo at 2× the box (capped), from the service's own image CDN. */
function sized(c: Candidate, w: number, h: number): string {
  const scale = Math.min(2, MAX_PX / Math.max(w, h));
  const W = Math.round(w * scale),
    H = Math.round(h * scale);
  const url = new URL(c.base);
  if (c.id.startsWith("unsplash:")) {
    for (const [k, v] of Object.entries({
      w: String(W),
      h: String(H),
      fit: "crop",
      crop: "entropy",
      q: "80",
      fm: "jpg",
    }))
      url.searchParams.set(k, v);
  } else {
    for (const [k, v] of Object.entries({ auto: "compress", cs: "tinysrgb", w: String(W), h: String(H), fit: "crop" }))
      url.searchParams.set(k, v);
  }
  return url.toString();
}

/**
 * Find photos for every requested box. Results are spread so one design does
 * not repeat a photo, and the best fit is the candidate whose aspect ratio is
 * closest to the box (less cropping) among the most relevant ones.
 */
export async function findPhotos(
  requests: { query: string; width: number; height: number }[],
  keys: PhotoKeys,
): Promise<{ photos: Photo[]; warnings: string[] }> {
  const used = new Set<string>();
  const warnings = new Set<string>();
  const photos: Photo[] = [];
  for (const r of requests) {
    const w = Math.max(1, Math.round(r.width)),
      h = Math.max(1, Math.round(r.height));
    let candidates: Candidate[] = [];
    for (const [provider, key] of [
      ["unsplash", keys.unsplash],
      ["pexels", keys.pexels],
    ] as const) {
      if (!key || candidates.length) continue;
      const cacheKey = `${provider}:${orientation(w, h)}:${r.query.toLowerCase()}`;
      try {
        candidates =
          cache.get(cacheKey) ??
          (provider === "unsplash" ? await searchUnsplash(r.query, w, h, key) : await searchPexels(r.query, w, h, key));
        cache.set(cacheKey, candidates);
      } catch (err) {
        warnings.add(err instanceof Error ? err.message : String(err));
      }
    }
    const fresh = candidates.filter((c) => !used.has(c.id));
    const pool = (fresh.length ? fresh : candidates).slice(0, 6);
    const target = w / h;
    const best = pool.sort(
      (a, b) => Math.abs(Math.log(a.width / a.height / target)) - Math.abs(Math.log(b.width / b.height / target)),
    )[0];
    if (best) {
      used.add(best.id);
      photos.push({
        url: sized(best, w, h),
        credit: best.credit,
        source: best.id.startsWith("unsplash:") ? "unsplash" : "pexels",
        ...(best.downloadLocation ? { downloadLocation: best.downloadLocation } : {}),
      });
    } else {
      if (keys.unsplash || keys.pexels)
        warnings.add(`No photo found for "${r.query}"; used a placeholder. Try a simpler description.`);
      let seed =
        r.query
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 40) || "photo";
      for (let k = 2; used.has(`seed:${seed}`); k++) seed = `${seed.replace(/-\d+$/, "")}-${k}`;
      used.add(`seed:${seed}`);
      photos.push({
        url: `https://picsum.photos/seed/${seed}/${Math.min(MAX_PX, w * 2)}/${Math.min(MAX_PX, h * 2)}`,
        credit: "Placeholder photo (Lorem Picsum)",
        source: "placeholder",
      });
    }
  }
  if (!keys.unsplash && !keys.pexels && requests.length)
    warnings.add(
      "Photos are placeholders: add an Unsplash or Pexels key in the plugin (Models → Photos) for real, matching photos.",
    );
  return { photos, warnings: [...warnings] };
}

/** Unsplash counts a download when a photo is used in a design (required by its API guidelines). */
export function reportUse(photos: Photo[], keys: PhotoKeys): void {
  if (!keys.unsplash) return;
  for (const p of photos) {
    // The key only ever goes to Unsplash's own API host.
    if (!p.downloadLocation || !/^https:\/\/api\.unsplash\.com\//.test(p.downloadLocation)) continue;
    void fetch(p.downloadLocation, {
      headers: { Authorization: `Client-ID ${keys.unsplash}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => {});
  }
}

/** Check a key with a one-result search. */
export async function verifyPhotoKey(provider: PhotoProvider, key: string): Promise<void> {
  if (provider === "unsplash") await searchUnsplash("office", 400, 300, key);
  else await searchPexels("office", 400, 300, key);
}
