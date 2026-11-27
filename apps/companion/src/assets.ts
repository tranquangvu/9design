import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { iconAssetKey, type Asset, type AssetMap, type DslNode, type RenderInput, type ToolName, type UpdateInput } from "@9design/shared";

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
  return list.flatMap((f) => (f && typeof f === "object" && (f as { type?: string }).type === "image" ? [(f as { url: string }).url] : []));
}

export async function resolveAssets(tool: ToolName, input: unknown): Promise<AssetMap | undefined> {
  if (tool !== "render" && tool !== "update") return undefined;
  const nodes: DslNode[] = tool === "render" ? (input as RenderInput).nodes : [];
  const fills = tool === "render" ? nodes.map((n) => ("fill" in n ? n.fill : undefined)) : (input as UpdateInput).changes.map((c) => c.set.fill);
  const icons = unique(nodes.flatMap((n) => (n.type === "icon" ? [n.icon] : [])));
  // figma://node/<id> images are exported by the plugin itself.
  const images = unique([...nodes.flatMap((n) => (n.type === "image" ? [n.url] : [])), ...fills.flatMap(fillImages)]).filter((u) => u.startsWith("https://"));
  if (!icons.length && !images.length) return undefined;

  const jobs: Promise<[string, Asset]>[] = [
    ...icons.map(async (icon): Promise<[string, Asset]> => [iconAssetKey(icon), await fetchIcon(icon)]),
    ...images.map(async (url): Promise<[string, Asset]> => [url, await fetchImage(url)]),
  ].slice(0, MAX_ASSETS);
  return Object.fromEntries(await Promise.all(jobs));
}

export async function fetchIcon(icon: string): Promise<Asset> {
  const cached = iconCache.get(icon);
  if (cached) return cached;
  const m = ICON_RE.exec(icon);
  if (!m) return { kind: "error", message: `Invalid icon id "${icon}"` };
  try {
    const res = await fetch(`https://api.iconify.design/${m[1]}/${m[2]}.svg`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const svg = res.ok ? await res.text() : "";
    // Iconify answers unknown icons with 404 (or a literal "404" body).
    const asset: Asset = svg.trimStart().startsWith("<svg")
      ? { kind: "svg", svg }
      : { kind: "error", message: `Unknown icon "${icon}". Try another name in the lucide set.` };
    iconCache.set(icon, asset);
    return asset;
  } catch (err) {
    return { kind: "error", message: `Could not fetch icon: ${errMsg(err)}` };
  }
}

export async function fetchImage(url: string): Promise<Asset> {
  const hit = imageCache.get(url);
  if (hit && Date.now() - hit.at < IMAGE_CACHE_MS) return hit.asset;
  const asset = await downloadImage(url);
  if (asset.kind === "image") {
    imageCache.delete(url);
    imageCache.set(url, { at: Date.now(), asset });
    while (imageCache.size > IMAGE_CACHE_MAX) imageCache.delete(imageCache.keys().next().value!);
  }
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
      if (!IMAGE_TYPES.has(mime)) throw new Error(`unsupported type "${mime || "unknown"}" (Figma accepts PNG, JPEG, GIF)`);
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
    const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "Mozilla/5.0 (9design brand reader)" } });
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
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new Error("private network addresses are not allowed");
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
