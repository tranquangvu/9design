import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { SkillSummary } from "@9design/shared";
import { HOME, writePrivate } from "./config";
import { projectDir } from "./sessions";

/**
 * Skills: Markdown guides the model loads on demand with load_skill.
 * Same shape as Claude Code skills: <root>/<name>/SKILL.md with frontmatter
 * `name` and `description`, plus any reference files next to it. Later roots
 * override earlier ones by name:
 *   builtin (apps/companion/skills) → ~/.9design/skills → projects/<id>/skills
 * A project can switch skills off (projects/<id>/skills.json).
 */

export interface Skill extends SkillSummary {
  body: string;
  dir: string;
}

export const BUILTIN_SKILLS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../skills");
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_DESCRIPTION = 700;
const MAX_FILE_CHARS = 100_000;

export async function loadSkills(projectId: string, opts: { includeDisabled?: boolean } = {}): Promise<Skill[]> {
  const roots: [string, Skill["source"]][] = [
    [BUILTIN_SKILLS_DIR, "builtin"],
    [join(HOME, "skills"), "user"],
    [join(projectDir(projectId), "skills"), "project"],
  ];
  // Every turn lists the skills: read the roots at once. Later roots still override earlier ones.
  const [disabledList, ...found] = await Promise.all([
    disabledSkills(projectId),
    ...roots.map(([root, source]) => readRoot(root, source)),
  ]);
  const disabled = new Set(disabledList);
  const byName = new Map<string, Skill>();
  for (const skills of found) {
    for (const skill of skills) byName.set(skill.name, { ...skill, enabled: !disabled.has(skill.name) });
  }
  return [...byName.values()]
    .filter((s) => opts.includeDisabled || s.enabled)
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function readRoot(root: string, source: Skill["source"]): Promise<Skill[]> {
  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    return [];
  }
  // Folders are read in parallel; the result keeps the directory order.
  const skills = await Promise.all(
    entries.map(async (entry): Promise<Skill | null> => {
      const dir = join(root, entry);
      try {
        const skill = parseSkill(await readFile(join(dir, "SKILL.md"), "utf8"), source);
        if (!skill) return null;
        const origin = await readOrigin(dir);
        return { ...skill, dir, ...(origin ? { origin } : {}) };
      } catch {
        return null; // not a skill folder
      }
    }),
  );
  return skills.filter((s): s is Skill => s !== null);
}

async function readOrigin(dir: string): Promise<SkillSummary["origin"] | undefined> {
  try {
    const s = JSON.parse(await readFile(join(dir, ".source.json"), "utf8")) as {
      url?: string;
      repo?: string;
      installedAt?: string;
    };
    return s.url
      ? { url: s.url, ...(s.repo ? { repo: s.repo } : {}), ...(s.installedAt ? { installedAt: s.installedAt } : {}) }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * SKILL.md frontmatter: top-level `key: value` pairs, including YAML block
 * scalars (`description: >-` followed by indented lines). Nested maps (such as
 * Claude Code `hooks:`) are ignored: 9design never runs anything from a skill.
 */
export function parseFrontmatter(yaml: string): Record<string, string> {
  const meta: Record<string, string> = {};
  const lines = yaml.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(lines[i]!);
    if (!kv) continue;
    const key = kv[1]!.toLowerCase();
    const value = kv[2]!.trim();
    const block = /^([>|])[-+]?$/.exec(value);
    if (block) {
      const parts: string[] = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]!) || lines[i + 1]!.trim() === ""))
        parts.push(lines[++i]!.trim());
      meta[key] = block[1] === ">" ? parts.join(" ").replace(/\s+/g, " ").trim() : parts.join("\n").trim();
    } else if (value) {
      meta[key] = value.replace(/^["']|["']$/g, "");
    }
  }
  return meta;
}

export function parseSkill(text: string, source: Skill["source"]): Omit<Skill, "dir"> | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^\uFEFF/, ""));
  if (!m) return null;
  const meta = parseFrontmatter(m[1]!);
  const name = meta.name;
  if (!name || !NAME_RE.test(name) || !meta.description) return null;
  return { name, description: meta.description.slice(0, MAX_DESCRIPTION), source, enabled: true, body: m[2]!.trim() };
}

/** Index for the system prompt: names + descriptions only (bodies load on demand). */
export function skillsIndex(skills: Skill[]): string | undefined {
  const enabled = skills.filter((s) => s.enabled);
  if (!enabled.length) return undefined;
  // The look and the kind of screen are separate guides, so a new design usually needs two.
  const pair = enabled.some((s) => s.name === "visual-design")
    ? " A new design usually takes two: visual-design for the look and the guide for its kind of screen."
    : "";
  return [
    "# Skills",
    `Specialized design guides. When the request matches one or more, call load_skill for each BEFORE designing, then follow them.${pair} The user can also invoke one with /<name>.`,
    ...enabled.map((s) => `- ${s.name}: ${s.description}`),
  ].join("\n");
}

// ---------- per-project switches ----------

const switchesFile = (projectId: string) => join(projectDir(projectId), "skills.json");

export async function disabledSkills(projectId: string): Promise<string[]> {
  try {
    const raw = JSON.parse(await readFile(switchesFile(projectId), "utf8")) as { disabled?: unknown };
    return Array.isArray(raw.disabled)
      ? raw.disabled.filter((n): n is string => typeof n === "string" && NAME_RE.test(n))
      : [];
  } catch {
    return [];
  }
}

export async function setSkillEnabled(projectId: string, name: string, enabled: boolean) {
  if (!NAME_RE.test(name)) throw new Error("Invalid skill name");
  const disabled = new Set(await disabledSkills(projectId));
  if (enabled) disabled.delete(name);
  else disabled.add(name);
  await writePrivate(switchesFile(projectId), JSON.stringify({ disabled: [...disabled].sort() }, null, 2) + "\n");
}

// ---------- skill files ----------

const TEXT_FILE = /\.(md|mdx|markdown|txt|json|ya?ml|css|html?|m?js|cjs|ts|tsx|jsx|svg|csv|toml|xml)$/i;

/** Text files of a skill besides SKILL.md, with sizes (for load_skill's file list). */
export async function skillFiles(skill: Skill): Promise<{ path: string; bytes: number }[]> {
  const out: { path: string; bytes: number }[] = [];
  const walk = async (dir: string) => {
    let entries: string[];
    try {
      entries = await readdir(dir);
    } catch {
      return;
    }
    for (const entry of entries.sort()) {
      if (entry.startsWith(".")) continue;
      const full = join(dir, entry);
      const info = await stat(full);
      if (info.isDirectory()) await walk(full);
      else if (TEXT_FILE.test(entry) && full !== join(skill.dir, "SKILL.md"))
        out.push({ path: relative(skill.dir, full).split(sep).join("/"), bytes: info.size });
      if (out.length >= 300) return;
    }
  };
  await walk(skill.dir);
  // Guides first (Markdown), then data and code, shallow before deep.
  const rank = (p: string) => (/\.(md|mdx|markdown|txt)$/i.test(p) ? 0 : 1);
  return out.sort(
    (a, b) =>
      rank(a.path) - rank(b.path) ||
      a.path.split("/").length - b.path.split("/").length ||
      a.path.localeCompare(b.path),
  );
}

/** One text file of a skill; paths cannot leave the skill folder. */
export async function readSkillFile(skill: Skill, path: string): Promise<string> {
  const target = resolve(skill.dir, path);
  if (!target.startsWith(skill.dir + sep) || !TEXT_FILE.test(target))
    throw new Error(`"${path}" is not a text file of the ${skill.name} skill.`);
  let text: string;
  try {
    text = await readFile(target, "utf8");
  } catch {
    throw new Error(`The ${skill.name} skill has no file "${path}". Check the file list from load_skill.`);
  }
  return text.length > MAX_FILE_CHARS
    ? `${text.slice(0, MAX_FILE_CHARS)}\n\n[truncated: ${text.length} characters in total]`
    : text;
}

/** What load_skill and /<skill> give the model: the guide, its files, and how it applies here. */
export async function skillBriefing(skill: Skill): Promise<string> {
  const files = await skillFiles(skill);
  const list = files.length
    ? `\n\n## Files in this skill\nRead any of them with read_skill_file (skill "${skill.name}", path as listed):\n${files
        .slice(0, 120)
        .map((f) => `- ${f.path} (${Math.max(1, Math.round(f.bytes / 1024))} KB)`)
        .join("\n")}${files.length > 120 ? `\n- … ${files.length - 120} more` : ""}`
    : "";
  return `# Skill: ${skill.name}

How to apply it in 9design: you design on a Figma canvas with render_html (HTML + Tailwind) and update, not in a code project. Follow the skill's design direction, rules and references. You cannot run its scripts, browser checks or commands: apply their intent by checking your screenshot instead. Responsive sizes are separate frames (1440, 768, 390). Motion and hover states cannot be shown, so design the resting state well.

${skill.body}${list}`;
}
