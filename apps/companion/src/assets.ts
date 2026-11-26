import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { iconAssetKey, type Asset, type AssetMap, type RenderInput, type ToolName } from "@9design/shared";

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

export async function resolveAssets(tool: ToolName, input: unknown): Promise<AssetMap | undefined> {
  if (tool !== "render") return undefined;
  const nodes = (input as RenderInput).nodes;
  const icons = unique(nodes.flatMap((n) => (n.type === "icon" ? [n.icon] : [])));
  const images = unique(nodes.flatMap((n) => (n.type === "image" ? [n.url] : [])));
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
