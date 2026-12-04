import { readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { writePrivate } from "./config";
import { projectDir } from "./sessions";

/**
 * Examples: designs of a project the user kept as the measure of how it should
 * look, stored as the HTML + Tailwind that would draw them again
 * (`projects/<id>/examples/<name>.md`, editable by hand).
 *
 * They are few-shot samples of the project's own design language. The system
 * prompt lists their names and notes; `load_example` hands one over in full,
 * the same way skills work — a kept design is usually a few thousand tokens,
 * far too much to carry on every turn.
 */

export interface ExampleSummary {
  name: string;
  title: string;
  note: string;
}

export interface Example extends ExampleSummary {
  html: string;
}

const MAX_EXAMPLES = 20;
const MAX_HTML_CHARS = 60_000;
const MAX_NOTE_CHARS = 300;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

const examplesDir = (projectId: string) => join(projectDir(projectId), "examples");

/** A name as a file name: kebab-case, no path of its own. */
export function exampleName(raw: string): string {
  const name = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (!NAME_RE.test(name)) throw new Error(`"${raw}" is not a usable example name (letters, digits and dashes).`);
  return name;
}

/** The file of an example: a title, an optional note, then the HTML in a fenced block. */
function format(example: Omit<Example, "name">): string {
  const note = example.note ? `${example.note}\n\n` : "";
  return `# ${example.title}\n\n${note}\`\`\`html\n${example.html}\n\`\`\`\n`;
}

function parse(name: string, text: string): Example | null {
  const fence = /```html\r?\n([\s\S]*?)```/.exec(text);
  if (!fence) return null;
  const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? name;
  const note = text
    .slice(0, fence.index)
    .replace(/^#\s+.+$/m, "")
    .trim()
    .slice(0, MAX_NOTE_CHARS);
  return { name, title, note, html: fence[1]!.trim() };
}

export async function listExamples(projectId: string): Promise<ExampleSummary[]> {
  const files = await readdir(examplesDir(projectId)).catch(() => [] as string[]);
  const found = await Promise.all(
    files
      .filter((f) => f.endsWith(".md") && NAME_RE.test(f.slice(0, -3)))
      .sort()
      .slice(0, MAX_EXAMPLES)
      .map(async (file) => {
        const name = file.slice(0, -3);
        const text = await readFile(join(examplesDir(projectId), file), "utf8").catch(() => "");
        const parsed = text && parse(name, text);
        return parsed ? { name, title: parsed.title, note: parsed.note } : null;
      }),
  );
  return found.filter((e): e is ExampleSummary => e !== null);
}

export async function readExample(projectId: string, rawName: string): Promise<Example> {
  const name = exampleName(rawName);
  const text = await readFile(join(examplesDir(projectId), `${name}.md`), "utf8").catch(() => null);
  const parsed = text && parse(name, text);
  if (!parsed) throw new Error(`This project has no example "${name}".`);
  return parsed;
}

/** Save (or replace) an example. The oldest is dropped once the project has too many. */
export async function saveExample(
  projectId: string,
  example: { name: string; title?: string; note?: string; html: string },
): Promise<ExampleSummary> {
  const name = exampleName(example.name);
  const html = example.html.trim();
  if (!html) throw new Error("An example needs the HTML of a design.");
  const existing = await listExamples(projectId);
  if (existing.length >= MAX_EXAMPLES && !existing.some((e) => e.name === name)) {
    await deleteExample(projectId, existing[0]!.name);
  }
  const saved = {
    title: (example.title ?? name).trim().slice(0, 80),
    note: (example.note ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_CHARS),
    html: html.length > MAX_HTML_CHARS ? `${html.slice(0, MAX_HTML_CHARS)}\n<!-- truncated -->` : html,
  };
  await writePrivate(join(examplesDir(projectId), `${name}.md`), format(saved));
  return { name, title: saved.title, note: saved.note };
}

export async function deleteExample(projectId: string, rawName: string): Promise<boolean> {
  const name = exampleName(rawName);
  return unlink(join(examplesDir(projectId), `${name}.md`)).then(
    () => true,
    () => false,
  );
}

/** The system prompt's list: names and notes only (the HTML loads on demand). */
export function examplesPrompt(examples: ExampleSummary[]): string | null {
  if (!examples.length) return null;
  const list = examples.map((e) => `- ${e.name}: ${e.title}${e.note ? ` — ${e.note}` : ""}`).join("\n");
  return `# Examples of this project's designs
Designs the user kept as the measure of how this product should look, as the HTML that draws them. Before designing something of the same kind, call load_example and follow its structure, spacing, type scale and components instead of inventing your own. They outrank your own taste and any skill's defaults; they do not outrank what the user asks for in this conversation.
${list}`;
}
