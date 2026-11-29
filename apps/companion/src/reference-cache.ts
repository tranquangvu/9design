import { createHash } from "node:crypto";
import { readdir, readFile, rm, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { ScreenshotResult } from "@9design/shared";
import { HOME, writePrivate } from "./config";

/**
 * What the reference browser returned for a page, kept on disk so the same page does not need a
 * browser the next time: the screenshot, the text the model reads and the page's outline. Shared
 * by all projects (references are the user's, not a file's). Entries expire after two weeks, since
 * galleries add blocks, and the oldest go when there are too many.
 */

const DIR = join(HOME, "reference-cache");
// Longer than the library's weekly sync, so the listing pages it refreshes never lapse in between.
export const CACHE_TTL_MS = 14 * 24 * 60 * 60_000;
const MAX_ENTRIES = 1200;

export interface CacheEntry<T> {
  key: string;
  savedAt: number;
  result: ScreenshotResult | string;
  extra?: T;
}

/** File names are hashes: a key holds a URL, which is not a safe path. */
const fileOf = (key: string) => join(DIR, `${createHash("sha256").update(key).digest("hex")}.json`);

export async function readCached<T = unknown>(key: string, now = Date.now()): Promise<CacheEntry<T> | null> {
  const file = fileOf(key);
  try {
    const entry = JSON.parse(await readFile(file, "utf8")) as CacheEntry<T>;
    if (entry.key !== key || typeof entry.savedAt !== "number") return null;
    if (now - entry.savedAt > CACHE_TTL_MS) {
      await unlink(file).catch(() => {});
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

export async function writeCached<T>(key: string, result: ScreenshotResult | string, extra?: T): Promise<void> {
  const entry: CacheEntry<T> = { key, savedAt: Date.now(), result, ...(extra !== undefined ? { extra } : {}) };
  await writePrivate(fileOf(key), JSON.stringify(entry));
  await prune();
}

async function entries(): Promise<string[]> {
  try {
    return (await readdir(DIR)).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
}

/** Keep the newest MAX_ENTRIES. */
async function prune() {
  const files = await entries();
  if (files.length <= MAX_ENTRIES) return;
  const dated = await Promise.all(
    files.map(async (f) => ({ f, at: (await stat(join(DIR, f)).catch(() => null))?.mtimeMs ?? 0 })),
  );
  dated.sort((a, b) => a.at - b.at);
  await Promise.all(dated.slice(0, dated.length - MAX_ENTRIES).map(({ f }) => unlink(join(DIR, f)).catch(() => {})));
}

export const referenceCacheCount = async () => (await entries()).length;

/** Forget every cached page. Returns how many there were. */
export async function clearReferenceCache(): Promise<number> {
  const count = await referenceCacheCount();
  await rm(DIR, { recursive: true, force: true });
  return count;
}

/** "3 hours", "2 days": how long ago an entry was saved. */
export function age(savedAt: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - savedAt) / 60_000));
  if (minutes < 1) return "moments";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}
