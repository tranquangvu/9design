import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  iconAssetKey,
  type Asset,
  type AssetMap,
  type DslNode,
  type RenderInput,
  type ToolName,
  type UpdateInput,
} from "@9design/shared";

import { ASSET_PREFIX, brandAssetImage } from "./brand-assets";

/**
 * Downloads icons (Iconify) and images referenced by a render call, so the
 * plugin sandbox (which has no network) can embed them. Image URLs come from
 * model output, so fetching is restricted to public https hosts (no SSRF into
 * the user's local network).
 */

const ICON_RE = /^([a-z0-9-]+):([a-z0-9-]+)$/;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif"]);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_ASSETS = 40;
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

const iconCache = new Map<string, Asset>();
/** Recently downloaded images (render_html fetches an image for layout, then the render needs it again). */
const imageCache = new Map<string, { at: number; asset: Asset }>();
const IMAGE_CACHE_MS = 10 * 60_000;
const IMAGE_CACHE_MAX = 40;

/** Image URLs in fills (frames, shapes, update payloads). */
function fillImages(fill: unknown): string[] {
  const list = Array.isArray(fill) ? fill : [fill];
  return list.flatMap((f) =>
    f && typeof f === "object" && (f as { type?: string }).type === "image" ? [(f as { url: string }).url] : [],
  );
}

export async function resolveAssets(tool: ToolName, input: unknown): Promise<AssetMap | undefined> {
  if (tool !== "render" && tool !== "update") return undefined;
  const nodes: DslNode[] = tool === "render" ? (input as RenderInput).nodes : [];
  const fills =
    tool === "render"
      ? nodes.map((n) => ("fill" in n ? n.fill : undefined))
      : // `changes` has a default in the schema, so a model's input always carries it; a companion
        // command that calls the tool directly (a delete, say) is not parsed and may leave it out.
        ((input as UpdateInput).changes ?? []).map((c) => c.set.fill);
  const icons = unique(nodes.flatMap((n) => (n.type === "icon" ? [n.icon] : [])));
  // figma://node/<id> images are exported by the plugin itself.
  const images = unique([
    ...nodes.flatMap((n) => (n.type === "image" ? [n.url] : [])),
    ...fills.flatMap(fillImages),
  ]).filter((u) => u.startsWith("https://"));
  if (!icons.length && !images.length) return undefined;

  // Cut the lists before anything starts: what is past the limit would be downloaded and dropped.
  const iconIds = icons.slice(0, MAX_ASSETS);
  const jobs: Promise<[string, Asset]>[] = [
    ...iconIds.map(async (icon): Promise<[string, Asset]> => [iconAssetKey(icon), await fetchIcon(icon)]),
    ...images
      .slice(0, MAX_ASSETS - iconIds.length)
      .map(async (url): Promise<[string, Asset]> => [url, await fetchImage(url)]),
  ];
  return Object.fromEntries(await Promise.all(jobs));
}

export async function fetchIcon(icon: string): Promise<Asset> {
  const cached = iconCache.get(icon);
  if (cached) return cached;
  const m = ICON_RE.exec(icon);
  if (!m) return { kind: "error", message: `Invalid icon id "${icon}"` };
  try {
    // NINEDESIGN_ICONIFY_URL exists for tests (a local stand-in); it is not a setting.
    const base = process.env.NINEDESIGN_ICONIFY_URL ?? "https://api.iconify.design";
    const res = await fetch(`${base}/${m[1]}/${m[2]}.svg`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    // Rate limits and server errors pass: report them, and do not remember the icon as unknown.
    if (res.status === 429 || res.status >= 500)
      return { kind: "error", message: `Iconify is busy (HTTP ${res.status}); try again in a minute.` };
    const svg = res.ok ? await res.text() : "";
    // Iconify answers unknown icons with 404 (or a literal "404" body).
    const asset: Asset = svg.trimStart().startsWith("<svg")
      ? { kind: "svg", svg }
      : { kind: "error", message: `Unknown icon "${icon}". Try another name in the ${m[1]} set.` };
    iconCache.set(icon, asset);
    return asset;
  } catch (err) {
    return { kind: "error", message: `Could not fetch icon: ${errMsg(err)}` };
  }
}

/** The cache's size in base64 characters: 40 images of up to 8 MB would otherwise hold ~430 MB. */
const IMAGE_CACHE_CHARS = 96 * 1024 * 1024;
let cachedChars = 0;
const sizeOf = (asset: Asset) => (asset.kind === "image" ? asset.base64.length : 0);

/** Keep an image as the most recent entry, then drop the oldest past the count or the size limit. */
function remember(url: string, asset: Asset) {
  const old = imageCache.get(url);
  if (old) {
    cachedChars -= sizeOf(old.asset);
    imageCache.delete(url);
  }
  imageCache.set(url, { at: Date.now(), asset });
  cachedChars += sizeOf(asset);
  while (imageCache.size > 1 && (imageCache.size > IMAGE_CACHE_MAX || cachedChars > IMAGE_CACHE_CHARS)) {
    const oldest = imageCache.keys().next().value!;
    cachedChars -= sizeOf(imageCache.get(oldest)!.asset);
    imageCache.delete(oldest);
  }
}

/** Put generated bytes where fetchImage finds them (illustrations made in the companion). */
export function cacheImage(url: string, asset: Asset) {
  remember(url, asset);
}

/** Downloads under way, so the layout and the render asking for the same image share one. */
const downloading = new Map<string, Promise<Asset>>();

export async function fetchImage(url: string): Promise<Asset> {
  // The project's own uploads (brand-assets.ts) come from disk, never the network.
  if (url.startsWith(ASSET_PREFIX)) return brandAssetImage(url);
  const hit = imageCache.get(url);
  if (hit && Date.now() - hit.at < IMAGE_CACHE_MS) return hit.asset;
  let pending = downloading.get(url);
  if (!pending) {
    pending = downloadImage(url).finally(() => downloading.delete(url));
    downloading.set(url, pending);
  }
  const asset = await pending;
  if (asset.kind === "image") remember(url, asset);
  return asset;
}

async function downloadImage(url: string): Promise<Asset> {
  try {
    let current = new URL(url);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (current.protocol !== "https:") throw new Error("only https URLs are allowed");
      await assertPublicHost(current.hostname);
      const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        current = new URL(location, current); // re-validated on the next hop
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const mime = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!IMAGE_TYPES.has(mime))
        throw new Error(`unsupported type "${mime || "unknown"}" (Figma accepts PNG, JPEG, GIF)`);
      if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) throw new Error("image larger than 8 MB");
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error("image larger than 8 MB");
      return { kind: "image", base64: bytes.toString("base64"), mime };
    }
    throw new Error("too many redirects");
  } catch (err) {
    return { kind: "error", message: errMsg(err) };
  }
}

/** A public https text resource (a web page, a stylesheet), with the same SSRF guard as images. */
export async function fetchText(url: string, types: RegExp, maxBytes: number): Promise<{ text: string; url: string }> {
  let current = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (current.protocol !== "https:") throw new Error("only https URLs are allowed");
    await assertPublicHost(current.hostname);
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "Mozilla/5.0 (9design brand reader)" },
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${current.href}`);
    const mime = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!types.test(mime)) throw new Error(`unexpected type "${mime || "unknown"}" for ${current.href}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error(`${current.href} is larger than ${Math.round(maxBytes / 1e6)} MB`);
    return { text: bytes.toString("utf8"), url: current.href };
  }
  throw new Error("too many redirects");
}

async function assertPublicHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("local hosts are not allowed");
  }
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(isPrivateAddress))
    throw new Error("private network addresses are not allowed");
}

/** Loopback, private, link-local, CGNAT, unspecified and multicast ranges (IPv4 and IPv6). */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number) as [number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff");
}

const unique = <T>(xs: T[]) => [...new Set(xs)];
const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));
