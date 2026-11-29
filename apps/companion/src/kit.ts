import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDesignSystem, type DesignSystemState } from "@9design/shared";
import { readOptional, writePrivate } from "./config";
import { loadDesignSystem, saveDesignSystem } from "./design/system";
import { readMemory, replaceMemory } from "./memory";
import { projectDir } from "./sessions";
import { installSkillFiles } from "./skill-install";
import { loadSkills, skillFiles } from "./skills";

/**
 * The team kit: what a project needs to design consistently (design system,
 * brief, project memory, project skills), stored in the Figma file itself
 * (shared plugin data on the document). A teammate who opens the file with
 * 9design gets it, without sharing anything else. Personal settings (keys,
 * user instructions and memory) are never in it.
 */

export const KIT_LIMIT = 95_000;
const SKILL_BUDGET = 50_000;

export interface Kit {
  version: 1;
  updatedAt: string;
  designSystem?: DesignSystemState;
  brief?: string;
  memory?: string[];
  skills?: { name: string; files: Record<string, string> }[];
}

export async function buildKit(projectId: string): Promise<{ kit: Kit; skipped: string[] }> {
  const skipped: string[] = [];
  const ds = await loadDesignSystem(projectId);
  const brief = (await readOptional(join(projectDir(projectId), "PROJECT.md")))?.trim();
  const memory = await readMemory("project", projectId);
  const skills: Kit["skills"] = [];
  let budget = SKILL_BUDGET;
  for (const s of (await loadSkills(projectId, { includeDisabled: true })).filter((s) => s.source === "project")) {
    const files: Record<string, string> = { "SKILL.md": await readFile(join(s.dir, "SKILL.md"), "utf8") };
    for (const f of await skillFiles(s)) {
      if (f.bytes > 20_000) continue;
      files[f.path] = await readFile(join(s.dir, f.path), "utf8");
    }
    const size = Object.values(files).reduce((a, t) => a + t.length, 0);
    if (size > budget) {
      skipped.push(`skill ${s.name} (too large for the file)`);
      continue;
    }
    budget -= size;
    skills.push({ name: s.name, files });
  }
  const kit: Kit = {
    version: 1,
    updatedAt: new Date().toISOString(),
    ...(ds ? { designSystem: ds } : {}),
    ...(brief ? { brief: brief.slice(0, 20_000) } : {}),
    ...(memory.length ? { memory } : {}),
    ...(skills.length ? { skills } : {}),
  };
  return { kit, skipped };
}

/** Content hash without the timestamp (to skip writes that change nothing). */
export function kitHash(kit: Kit): string {
  const { updatedAt: _t, ...rest } = kit;
  return createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 16);
}

export function parseKit(text: string | undefined): Kit | null {
  if (!text) return null;
  try {
    const k = JSON.parse(text) as Kit;
    if (k?.version !== 1) return null;
    if (k.designSystem && !parseDesignSystem(k.designSystem.system)) delete k.designSystem;
    return k;
  } catch {
    return null;
  }
}

/** Write the file's kit into the local project: `missingOnly` fills gaps, otherwise the file wins. */
export async function importKit(projectId: string, kit: Kit, missingOnly: boolean): Promise<string[]> {
  const imported: string[] = [];
  if (kit.designSystem && (!missingOnly || !(await loadDesignSystem(projectId)))) {
    await saveDesignSystem(projectId, kit.designSystem);
    imported.push("design system");
  }
  const briefPath = join(projectDir(projectId), "PROJECT.md");
  if (kit.brief && (!missingOnly || !(await readOptional(briefPath))?.trim())) {
    await writePrivate(briefPath, kit.brief.trim() + "\n");
    imported.push("brief");
  }
  if (kit.memory?.length) {
    const local = await readMemory("project", projectId);
    const merged = missingOnly ? [...local, ...kit.memory.filter((m) => !local.includes(m))] : kit.memory;
    if (merged.length !== local.length || !missingOnly) {
      await replaceMemory("project", projectId, merged);
      imported.push(`${kit.memory.length} memory item(s)`);
    }
  }
  const local = new Set(
    (await loadSkills(projectId, { includeDisabled: true })).filter((s) => s.source === "project").map((s) => s.name),
  );
  for (const s of kit.skills ?? []) {
    if (missingOnly && local.has(s.name)) continue;
    try {
      await installSkillFiles("project", projectId, new Map(Object.entries(s.files)), {
        kind: "url",
        url: "figma-file-kit",
        installedAt: new Date().toISOString(),
        files: Object.keys(s.files).length,
        skippedFiles: 0,
      });
      imported.push(`skill ${s.name}`);
    } catch {
      // a malformed skill in the file is skipped
    }
  }
  return imported;
}
