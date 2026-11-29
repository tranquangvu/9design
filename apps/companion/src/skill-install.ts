import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { HOME } from "./config";
import { projectDir } from "./sessions";
import { parseSkill } from "./skills";

/**
 * Installing skills from GitHub (or a direct SKILL.md URL) into
 * ~/.9design/skills (all projects) or the project's skills folder.
 *
 * A repo may hold several skills; every folder with a SKILL.md is one. Only
 * text a model can read is kept: every Markdown/text file, plus small data
 * and code files up to a budget. Images, fonts and other binaries are
 * skipped, and nothing in a skill (scripts, Claude Code hooks) is ever run.
 */

export type SkillScope = "user" | "project";

export interface SkillSource {
  kind: "github" | "url";
  url: string;
  repo?: string;
  ref?: string;
  path?: string;
  commit?: string;
  installedAt: string;
  files: number;
  skippedFiles: number;
}

export const SOURCE_FILE = ".source.json";
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ALWAYS = /\.(md|mdx|markdown|txt)$/i;
const SMALL_TEXT = /\.(json|ya?ml|css|html?|m?js|cjs|ts|tsx|jsx|svg|csv|toml|xml)$/i;
const MAX_MD_BYTES = 512 * 1024;
const MAX_SMALL_BYTES = 64 * 1024;
const MAX_SKILL_BYTES = 3 * 1024 * 1024;
const MAX_FILES = 150;
const TIMEOUT_MS = 20_000;

export const skillsRoot = (scope: SkillScope, projectId: string) =>
  scope === "user" ? join(HOME, "skills") : join(projectDir(projectId), "skills");

interface GithubTarget {
  owner: string;
  repo: string;
  ref?: string;
  path: string;
}

/** github.com/o/r[/tree|blob/ref/path], o/r[/path]; null for other URLs. */
export function parseGithubUrl(input: string): GithubTarget | null {
  // "github.com/o/r" without a scheme is a URL too.
  const value = input
    .trim()
    .replace(/\.git$/, "")
    .replace(/\/+$/, "")
    .replace(/^(?:www\.)?github\.com\//i, "https://github.com/");
  const short = /^([\w.-]+)\/([\w.-]+)(?:\/(.+))?$/.exec(value);
  if (short && !value.includes(":")) return { owner: short[1]!, repo: short[2]!, path: short[3] ?? "" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  const [owner, repo, kind, ref, ...rest] = url.pathname.split("/").filter(Boolean);
  if (!owner || !repo) return null;
  if (kind === "tree" || kind === "blob") {
    let path = rest.join("/");
    if (kind === "blob") path = posix.dirname(path) === "." ? "" : posix.dirname(path);
    return { owner, repo, ...(ref ? { ref } : {}), path };
  }
  return { owner, repo, path: "" };
}

async function get(url: string, accept = "application/vnd.github+json"): Promise<Response> {
  const headers: Record<string, string> = { accept, "user-agent": "9design-companion" };
  if (process.env.GITHUB_TOKEN && url.startsWith("https://api.github.com/"))
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
  if (res.status === 403 || res.status === 429)
    throw new Error("GitHub rate limit reached. Try again later or set GITHUB_TOKEN for the companion.");
  if (res.status === 404) throw new Error("Not found on GitHub (is the repository public and the path right?).");
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}.`);
  return res;
}

interface TreeEntry {
  path: string;
  type: string;
  size?: number;
}

/** Skill folders under a path: each directory holding a SKILL.md. */
function skillDirs(tree: TreeEntry[], base: string): string[] {
  const prefix = base ? `${base}/` : "";
  return tree
    .filter(
      (e) =>
        e.type === "blob" &&
        posix.basename(e.path) === "SKILL.md" &&
        (e.path === `${prefix}SKILL.md` || e.path.startsWith(prefix)),
    )
    .map((e) => posix.dirname(e.path))
    .map((d) => (d === "." ? "" : d));
}

/** Which files of a skill folder to keep, within the budget (Markdown first, then small text). */
export function pickFiles(tree: TreeEntry[], dir: string): { keep: TreeEntry[]; skipped: number } {
  const prefix = dir ? `${dir}/` : "";
  const files = tree.filter(
    (e) =>
      e.type === "blob" &&
      e.path.startsWith(prefix) &&
      !e.path
        .slice(prefix.length)
        .split("/")
        .some((s) => s.startsWith(".")),
  );
  // Nested skills are installed on their own.
  const nested = skillDirs(tree, dir)
    .filter((d) => d !== dir)
    .map((d) => `${d}/`);
  const own = files.filter((f) => !nested.some((n) => f.path.startsWith(n)));
  const rank = (f: TreeEntry) => (posix.basename(f.path) === "SKILL.md" ? 0 : ALWAYS.test(f.path) ? 1 : 2);
  const sorted = [...own].sort(
    (a, b) => rank(a) - rank(b) || a.path.split("/").length - b.path.split("/").length || (a.size ?? 0) - (b.size ?? 0),
  );
  const keep: TreeEntry[] = [];
  let bytes = 0;
  for (const f of sorted) {
    const size = f.size ?? 0;
    const ok = ALWAYS.test(f.path) ? size <= MAX_MD_BYTES : SMALL_TEXT.test(f.path) && size <= MAX_SMALL_BYTES;
    if (!ok || keep.length >= MAX_FILES || bytes + size > MAX_SKILL_BYTES) continue;
    keep.push(f);
    bytes += size;
  }
  return { keep, skipped: own.length - keep.length };
}

export interface InstalledSkill {
  name: string;
  description: string;
  files: number;
  skippedFiles: number;
  dir: string;
}

/** Install every skill found at a GitHub location (or one SKILL.md URL). */
export async function installSkills(input: string, scope: SkillScope, projectId: string): Promise<InstalledSkill[]> {
  const gh = parseGithubUrl(input);
  if (!gh) {
    if (!/^https:\/\/\S+\/SKILL\.md$/i.test(input.trim()))
      throw new Error(
        "Paste a GitHub repository or folder URL (github.com/owner/repo), owner/repo, or a direct https URL to a SKILL.md.",
      );
    const text = await (await get(input.trim(), "text/plain")).text();
    return [
      await writeSkill(scope, projectId, new Map([["SKILL.md", text]]), {
        kind: "url",
        url: input.trim(),
        installedAt: new Date().toISOString(),
        files: 1,
        skippedFiles: 0,
      }),
    ];
  }

  const api = `https://api.github.com/repos/${gh.owner}/${gh.repo}`;
  const ref = gh.ref ?? ((await (await get(api)).json()) as { default_branch: string }).default_branch;
  const commit = ((await (await get(`${api}/commits/${encodeURIComponent(ref)}`)).json()) as { sha: string }).sha;
  const tree = ((await (await get(`${api}/git/trees/${commit}?recursive=1`)).json()) as { tree: TreeEntry[] }).tree;
  const dirs = skillDirs(tree, gh.path);
  if (!dirs.length) throw new Error(`No SKILL.md found in ${gh.owner}/${gh.repo}${gh.path ? `/${gh.path}` : ""}.`);

  const installed: InstalledSkill[] = [];
  for (const dir of dirs.slice(0, 20)) {
    const { keep, skipped } = pickFiles(tree, dir);
    const files = new Map<string, string>();
    const prefix = dir ? `${dir}/` : "";
    const queue = [...keep];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const res = await get(
          `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${commit}/${f.path.split("/").map(encodeURIComponent).join("/")}`,
          "text/plain",
        );
        const text = await res.text();
        if (!text.includes("\u0000")) files.set(f.path.slice(prefix.length), text);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const url = `https://github.com/${gh.owner}/${gh.repo}${dir ? `/tree/${ref}/${dir}` : ""}`;
    installed.push(
      await writeSkill(scope, projectId, files, {
        kind: "github",
        url,
        repo: `${gh.owner}/${gh.repo}`,
        ref,
        path: dir,
        commit,
        installedAt: new Date().toISOString(),
        files: files.size,
        skippedFiles: skipped + (keep.length - files.size),
      }),
    );
  }
  return installed;
}

/** Write a skill's text files (team kit import); the same path checks as an install. */
export const installSkillFiles = (
  scope: SkillScope,
  projectId: string,
  files: Map<string, string>,
  source: SkillSource,
) => writeSkill(scope, projectId, files, source);

async function writeSkill(
  scope: SkillScope,
  projectId: string,
  files: Map<string, string>,
  source: SkillSource,
): Promise<InstalledSkill> {
  const main = files.get("SKILL.md");
  const skill = main ? parseSkill(main, scope) : null;
  if (!skill)
    throw new Error(
      `${source.url}: SKILL.md needs frontmatter with a lowercase name (letters, digits, dashes) and a description.`,
    );
  if (!NAME_RE.test(skill.name)) throw new Error(`Invalid skill name "${skill.name}".`);
  const root = skillsRoot(scope, projectId);
  const dir = join(root, skill.name);
  await rm(dir, { recursive: true, force: true }); // reinstall = replace
  for (const [path, text] of files) {
    const target = resolve(dir, path);
    if (!target.startsWith(dir + sep)) continue; // never write outside the skill folder
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text, { mode: 0o600 });
  }
  await writeFile(join(dir, SOURCE_FILE), JSON.stringify(source, null, 2) + "\n", { mode: 0o600 });
  return {
    name: skill.name,
    description: skill.description,
    files: source.files,
    skippedFiles: source.skippedFiles,
    dir,
  };
}

export async function readSource(dir: string): Promise<SkillSource | undefined> {
  try {
    return JSON.parse(await readFile(join(dir, SOURCE_FILE), "utf8")) as SkillSource;
  } catch {
    return undefined;
  }
}

/** Remove an installed (user or project) skill. Built-in skills cannot be removed, only disabled. */
export async function removeSkill(scope: SkillScope, projectId: string, name: string) {
  if (!NAME_RE.test(name)) throw new Error("Invalid skill name");
  const root = skillsRoot(scope, projectId);
  const dir = join(root, name);
  if (relative(root, dir) !== name) throw new Error("Invalid skill name");
  await rm(dir, { recursive: true, force: true });
}
