import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SkillSummary } from "@9design/shared";
import { HOME } from "./config";
import { projectDir } from "./sessions";

/**
 * Skills: Markdown guides the model loads on demand with load_skill.
 * Same shape as Claude Code skills: <root>/<name>/SKILL.md with frontmatter
 * `name` and `description`. Later roots override earlier ones by name:
 *   builtin (apps/companion/skills) → ~/.9design/skills → projects/<id>/skills
 */

export interface Skill extends SkillSummary {
  body: string;
}

export const BUILTIN_SKILLS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../skills");
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export async function loadSkills(projectId: string): Promise<Skill[]> {
  const roots: [string, Skill["source"]][] = [
    [BUILTIN_SKILLS_DIR, "builtin"],
    [join(HOME, "skills"), "user"],
    [join(projectDir(projectId), "skills"), "project"],
  ];
  const byName = new Map<string, Skill>();
  for (const [root, source] of roots) {
    for (const skill of await readRoot(root, source)) byName.set(skill.name, skill);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function readRoot(root: string, source: Skill["source"]): Promise<Skill[]> {
  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    return [];
  }
  const out: Skill[] = [];
  for (const entry of entries) {
    try {
      const skill = parseSkill(await readFile(join(root, entry, "SKILL.md"), "utf8"), source);
      if (skill) out.push(skill);
    } catch {
      // not a skill folder
    }
  }
  return out;
}

export function parseSkill(text: string, source: Skill["source"]): Skill | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]!.toLowerCase()] = kv[2]!.trim().replace(/^["']|["']$/g, "");
  }
  const name = meta.name;
  if (!name || !NAME_RE.test(name) || !meta.description) return null;
  return { name, description: meta.description.slice(0, 300), source, body: m[2]!.trim() };
}

/** Index for the system prompt: names + descriptions only (bodies load on demand). */
export function skillsIndex(skills: Skill[]): string | undefined {
  if (!skills.length) return undefined;
  return [
    "# Skills",
    "Specialized design guides. When the request matches one, call load_skill with its name BEFORE designing, then follow it.",
    ...skills.map((s) => `- ${s.name}: ${s.description}`),
  ].join("\n");
}
