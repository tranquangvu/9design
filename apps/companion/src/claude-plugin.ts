import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { HOME } from "./config";
import { BUILTIN_SKILLS_DIR, parseSkill } from "./skills";
import { VERSION } from "./version";

/**
 * 9design's design skills as a Claude Code plugin (`9design plugin`).
 *
 * The skills are already in Claude Code's format, so packaging them is a copy
 * plus the two manifests Claude Code reads: a marketplace that lists one plugin
 * and the plugin itself (`docs.claude.com/en/docs/claude-code/plugins-reference`).
 *
 *   <out>/.claude-plugin/marketplace.json
 *   <out>/plugins/9design/.claude-plugin/plugin.json
 *   <out>/plugins/9design/skills/<name>/SKILL.md (+ references/)
 *
 * Only the built-in skills go in, and only their Markdown. A plugin is config
 * Claude Code acts on, so nothing that could run comes along: no `hooks:` key
 * (stripped, in case a built-in ever gains one), no scripts, no installers, and
 * no pairing token — the canvas tools come from the companion's MCP server,
 * which the user registers themselves with `9design claude-code`.
 */

export const PLUGIN_NAME = "9design";
export const PLUGIN_DIR = join(HOME, "claude-plugin");

export interface PluginBuild {
  /** The marketplace root: what `/plugin marketplace add` takes. */
  dir: string;
  pluginDir: string;
  skills: string[];
  files: number;
}

/** Skill material is Markdown. Anything else a skill folder holds is left behind. */
const COPY_EXT = new Set([".md"]);

export async function buildClaudePlugin(outDir: string = PLUGIN_DIR): Promise<PluginBuild> {
  const pluginDir = join(outDir, "plugins", PLUGIN_NAME);
  const skillsOut = join(pluginDir, "skills");
  // A rebuild is a fresh copy: a skill that was renamed or removed must not linger.
  await rm(skillsOut, { recursive: true, force: true });

  const skills: string[] = [];
  let files = 0;
  for (const entry of (await readdir(BUILTIN_SKILLS_DIR)).sort()) {
    const dir = join(BUILTIN_SKILLS_DIR, entry);
    const text = await readFile(join(dir, "SKILL.md"), "utf8").catch(() => null);
    const skill = text && parseSkill(text, "builtin");
    if (!text || !skill) continue;
    files += await copySkill(dir, join(skillsOut, skill.name), text);
    skills.push(skill.name);
  }
  if (!skills.length) throw new Error(`No skills found in ${BUILTIN_SKILLS_DIR}.`);

  await write(join(pluginDir, ".claude-plugin", "plugin.json"), `${JSON.stringify(pluginManifest(), null, 2)}\n`);
  await write(join(outDir, ".claude-plugin", "marketplace.json"), `${JSON.stringify(marketplace(), null, 2)}\n`);
  await write(join(pluginDir, "README.md"), readme(skills));
  return { dir: outDir, pluginDir, skills, files };
}

/** One skill folder: SKILL.md (without a hooks key) and the Markdown next to it. */
async function copySkill(from: string, to: string, skillMd: string): Promise<number> {
  await write(join(to, "SKILL.md"), withoutHooks(skillMd));
  let files = 1;
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir)) {
      const path = join(dir, entry);
      const info = await stat(path);
      if (info.isDirectory()) {
        await walk(path);
        continue;
      }
      const rel = relative(from, path);
      if (rel === "SKILL.md" || !COPY_EXT.has(entry.slice(entry.lastIndexOf(".")).toLowerCase())) continue;
      await write(join(to, ...rel.split(sep)), await readFile(path, "utf8"));
      files++;
    }
  };
  await walk(from);
  return files;
}

/**
 * Drops a top-level `hooks:` key and its indented block from the frontmatter.
 * 9design never runs anything from a skill, and a plugin must not make Claude
 * Code do it either.
 */
export function withoutHooks(md: string): string {
  const m = /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(md.replace(/^\uFEFF/, ""));
  if (!m) return md;
  const kept: string[] = [];
  let inHooks = false;
  for (const line of m[2]!.split(/\r?\n/)) {
    if (/^hooks\s*:/i.test(line)) {
      inHooks = true;
      continue;
    }
    // The block under the key: indented lines, and blank lines between them.
    if (inHooks && (/^\s+\S/.test(line) || line.trim() === "")) continue;
    inHooks = false;
    kept.push(line);
  }
  return m[1]! + kept.join("\n") + m[3]! + md.slice(m[0].length);
}

function pluginManifest() {
  return {
    name: PLUGIN_NAME,
    description: "9design's design skills: art direction, screen guides and the design process, as Claude Code skills.",
    version: VERSION,
    author: { name: "9design" },
    homepage: "https://github.com/tranquangvu/9design",
    keywords: ["design", "figma", "ui", "ux"],
  };
}

function marketplace() {
  return {
    name: PLUGIN_NAME,
    owner: { name: "9design" },
    description: "The design skills of 9design, the Figma design agent.",
    plugins: [
      {
        name: PLUGIN_NAME,
        source: `./plugins/${PLUGIN_NAME}`,
        description: "Design skills from 9design, the Figma design agent.",
      },
    ],
  };
}

function readme(skills: string[]): string {
  return `# 9design skills for Claude Code

The design skills of [9design](https://github.com/tranquangvu/9design), packaged as a Claude Code plugin.
Written by \`9design plugin\` from the companion's built-in skills (version ${VERSION}); rebuild it after an update.

## Install

\`\`\`bash
/plugin marketplace add ${PLUGIN_DIR}
/plugin install ${PLUGIN_NAME}@${PLUGIN_NAME}
\`\`\`

Claude Code then loads a skill by itself when a request matches it, and \`/${PLUGIN_NAME}:<skill>\` invokes one on purpose.

## Skills

${skills.map((s) => `- \`${s}\``).join("\n")}

## Designing in Figma from here

The skills are guidance only — they draw nothing by themselves. To design in your open Figma file from a Claude Code
terminal, register the companion's MCP server (it must be running, and the plugin open in Figma):

\`\`\`bash
9design claude-code
\`\`\`

That prints the \`claude mcp add\` command with your own pairing token. The token is not part of this plugin, so the
folder holds no credentials and is safe to share or commit.

The skills mention 9design's own tools (\`render_html\`, \`load_skill\`, \`browse_reference\`, …); through the MCP server
they are \`mcp__9design__*\`. Without it, read them as design guidance and build with whatever tools you have.
`;
}

const write = async (path: string, text: string) => {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
};
