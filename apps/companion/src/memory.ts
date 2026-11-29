import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { MemoryScope } from "@9design/shared";
import { HOME, writePrivate } from "./config";
import { projectDir } from "./sessions";

/**
 * Long-term memory as plain Markdown bullet lists, editable by hand:
 *   ~/.9design/MEMORY.md                       (user: preferences across projects)
 *   ~/.9design/projects/<id>/MEMORY.md         (project: decisions for one file)
 */

const MAX_ITEM_CHARS = 500;
const MAX_ITEMS = 100;

export function memoryPath(scope: MemoryScope, projectId: string): string {
  return scope === "user" ? join(HOME, "MEMORY.md") : join(projectDir(projectId), "MEMORY.md");
}

export async function readMemory(scope: MemoryScope, projectId: string): Promise<string[]> {
  try {
    const text = await readFile(memoryPath(scope, projectId), "utf8");
    return text
      .split("\n")
      .filter((l) => l.startsWith("- "))
      .map((l) => l.slice(2).trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function addMemory(scope: MemoryScope, projectId: string, text: string): Promise<string> {
  const item = `${text.replace(/\s+/g, " ").trim().slice(0, MAX_ITEM_CHARS)} (${new Date().toISOString().slice(0, 10)})`;
  const items = await readMemory(scope, projectId);
  // Keep the newest entries when the list grows too long.
  await writeMemory(scope, projectId, [...items, item].slice(-MAX_ITEMS));
  return item;
}

export async function deleteMemory(scope: MemoryScope, projectId: string, index: number): Promise<void> {
  const items = await readMemory(scope, projectId);
  if (index < 0 || index >= items.length) throw new Error("Memory item not found");
  items.splice(index, 1);
  await writeMemory(scope, projectId, items);
}

/** Replace the whole list (team kit import). */
export const replaceMemory = (scope: MemoryScope, projectId: string, items: string[]) =>
  writeMemory(scope, projectId, items.slice(-MAX_ITEMS));

async function writeMemory(scope: MemoryScope, projectId: string, items: string[]) {
  const title = scope === "user" ? "About me" : "About this project";
  await writePrivate(
    memoryPath(scope, projectId),
    `# 9design memory: ${title}\n\n${items.map((i) => `- ${i}`).join("\n")}\n`,
  );
}
