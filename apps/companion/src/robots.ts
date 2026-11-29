import { fetchText } from "./assets";

/**
 * robots.txt for the reference browser. The agent is an automated visitor, so it stays out of
 * what a site closes to robots, both when it looks at a page for the user and when the library
 * sync walks a gallery in the background.
 */

export interface RobotsRules {
  allow: string[];
  disallow: string[];
}

const NONE: RobotsRules = { allow: [], disallow: [] };
const MAX_BYTES = 500_000;
const CACHE_MS = 24 * 60 * 60_000;

/** The rules that apply to us: the `*` group (we do not claim a crawler name). */
export function parseRobots(text: string): RobotsRules {
  const rules: RobotsRules = { allow: [], disallow: [] };
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const at = line.indexOf(":");
    if (at < 0) continue;
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (field === "user-agent") {
      // Consecutive user-agent lines share the rules that follow.
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      inRules = true;
      if (agents.includes("*") && value) rules[field].push(value);
    }
  }
  return rules;
}

/** Compiled patterns: every navigation of the reference browser checks a site's whole rule list. */
const patterns = new Map<string, RegExp>();
const MAX_PATTERNS = 2_000;

/** A robots pattern (`*` wildcard, `$` end anchor) as a regular expression. */
function compilePattern(pattern: string): RegExp {
  let re = patterns.get(pattern);
  if (re) return re;

  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  re = new RegExp(`^${body}${anchored ? "$" : ""}`);
  if (patterns.size >= MAX_PATTERNS) patterns.clear();
  patterns.set(pattern, re);
  return re;
}

/** A robots pattern against a path with its query. */
const matches = (pattern: string, path: string) => compilePattern(pattern).test(path);

/** The longest matching rule decides; a tie goes to Allow. */
export function robotsAllow(rules: RobotsRules, url: URL): boolean {
  const path = url.pathname + url.search;
  const longest = (list: string[]) => list.reduce((n, p) => (matches(p, path) ? Math.max(n, p.length) : n), -1);
  return longest(rules.allow) >= longest(rules.disallow);
}

const cache = new Map<string, { at: number; rules: Promise<RobotsRules> }>();

/** A site's rules, fetched once a day. No robots.txt, or one we cannot read, closes nothing. */
export function robotsFor(origin: string): Promise<RobotsRules> {
  const hit = cache.get(origin);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rules;
  const rules = fetchText(`${origin}/robots.txt`, /^text\//, MAX_BYTES).then(
    (r) => parseRobots(r.text),
    () => NONE,
  );
  cache.set(origin, { at: Date.now(), rules });
  return rules;
}

/** Whether the site lets automated visitors open this address. */
export async function allowedByRobots(url: URL): Promise<boolean> {
  if (url.protocol !== "https:") return true;
  return robotsAllow(await robotsFor(url.origin), url);
}

export const ROBOTS_REFUSAL = (url: URL) =>
  `${url.hostname} asks automated visitors (robots.txt) not to open ${url.pathname}. Look at it where the site shows it instead: its block or category page.`;
